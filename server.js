const express = require('express');
const cors = require('cors');
const path = require('path');
const sqlite3 = require('sqlite3').verbose();
const Redis = require('ioredis');
const fetch = require('node-fetch');

const app = express();
const PORT = process.env.PORT || 3000;

const dbPath = path.join(__dirname, 'tunnel.db');
const db = new sqlite3.Database(dbPath);

const REDIS_URL = process.env.REDIS_URL || 'redis://127.0.0.1:6379';
const WECHAT_WEBHOOK = process.env.WECHAT_WEBHOOK || '';
const SETTLEMENT_WARN_THRESHOLD = parseFloat(process.env.SETTLEMENT_WARN || '20');
const SETTLEMENT_CRIT_THRESHOLD = parseFloat(process.env.SETTLEMENT_CRIT || '50');
const ALERT_COOLDOWN_MS = 60 * 1000;

let redis = null;
let redisAvailable = false;

function initRedis() {
  try {
    const client = new Redis(REDIS_URL, {
      lazyConnect: true,
      maxRetriesPerRequest: 1,
      connectTimeout: 2000
    });
    client.on('error', (err) => {
      redisAvailable = false;
    });
    client.on('ready', () => {
      redisAvailable = true;
    });
    client.connect().catch(() => {
      redisAvailable = false;
      console.warn('[Redis] 连接失败，降级为内存缓存');
    });
    redis = client;
  } catch (e) {
    redisAvailable = false;
    console.warn('[Redis] 初始化失败，降级为内存缓存');
  }
}

const memoryCache = new Map();
const CACHE_TTL_MS = 30 * 1000;

async function cacheSet(key, value, ttlMs) {
  const payload = JSON.stringify({ v: value, t: Date.now() });
  if (redisAvailable && redis) {
    try {
      if (ttlMs) {
        await redis.set(key, payload, 'PX', ttlMs);
      } else {
        await redis.set(key, payload);
      }
      return;
    } catch (e) {
      redisAvailable = false;
    }
  }
  memoryCache.set(key, { v: value, t: Date.now(), ttl: ttlMs });
}

async function cacheGet(key) {
  if (redisAvailable && redis) {
    try {
      const raw = await redis.get(key);
      if (!raw) return null;
      return JSON.parse(raw).v;
    } catch (e) {
      redisAvailable = false;
    }
  }
  const entry = memoryCache.get(key);
  if (!entry) return null;
  if (entry.ttl && Date.now() - entry.t > entry.ttl) {
    memoryCache.delete(key);
    return null;
  }
  return entry.v;
}

async function cacheDel(key) {
  if (redisAvailable && redis) {
    try { await redis.del(key); return; } catch (e) { redisAvailable = false; }
  }
  memoryCache.delete(key);
}

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

function initDatabase() {
  return new Promise((resolve, reject) => {
    db.serialize(() => {
      db.run(`
        CREATE TABLE IF NOT EXISTS parameters (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
          advance_rate REAL NOT NULL,
          earth_pressure REAL NOT NULL,
          torque REAL,
          thrust REAL,
          cutter_speed REAL,
          max_settlement REAL DEFAULT 0,
          water_inflow_rate REAL DEFAULT 0,
          grouting_fill_rate REAL DEFAULT 80
        )
      `);

      db.run(`
        CREATE TABLE IF NOT EXISTS settlement_snapshots (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
          parameter_id INTEGER,
          position_x REAL NOT NULL,
          settlement REAL NOT NULL,
          soil_displacement REAL,
          pressure_distribution REAL,
          FOREIGN KEY (parameter_id) REFERENCES parameters(id)
        )
      `);

      db.run(`
        CREATE TABLE IF NOT EXISTS alert_rules (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL,
          metric TEXT NOT NULL,
          warning_threshold REAL NOT NULL,
          critical_threshold REAL NOT NULL,
          enabled INTEGER DEFAULT 1,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )
      `, (err) => { if (err) return reject(err); });

      db.run(`
        CREATE TABLE IF NOT EXISTS alert_events (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          level TEXT NOT NULL,
          metric TEXT NOT NULL,
          value REAL NOT NULL,
          threshold REAL NOT NULL,
          message TEXT,
          parameter_id INTEGER,
          acknowledged INTEGER DEFAULT 0,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )
      `, (err) => { if (err) return reject(err); });

      db.run(`
        CREATE TABLE IF NOT EXISTS notification_logs (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          channel TEXT NOT NULL,
          level TEXT NOT NULL,
          message TEXT NOT NULL,
          status TEXT NOT NULL,
          response TEXT,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )
      `, (err) => { if (err) return reject(err); });

      seedAlertRules();
      resolve();
    });
  });
}

function seedAlertRules() {
  db.get('SELECT COUNT(*) as cnt FROM alert_rules', (err, row) => {
    if (err || (row && row.cnt > 0)) return;
    db.run(`
      INSERT INTO alert_rules (name, metric, warning_threshold, critical_threshold)
      VALUES 
        ('沉降超限告警', 'max_settlement', ?, ?),
        ('涌水告警', 'water_inflow_rate', 5.0, 15.0),
        ('土压失衡告警', 'earth_pressure_deviation', 30, 60)
    `, [SETTLEMENT_WARN_THRESHOLD, SETTLEMENT_CRIT_THRESHOLD]);
  });
}

function ensureColumns() {
  return new Promise((resolve) => {
    const cols = ['max_settlement', 'water_inflow_rate', 'grouting_fill_rate'];
    let remaining = cols.length;
    cols.forEach(c => {
      db.run(`ALTER TABLE parameters ADD COLUMN ${c} REAL DEFAULT 0`, () => {
        remaining--;
        if (remaining === 0) resolve();
      });
    });
  });
}

async function sendWechatNotification(level, title, content) {
  if (!WECHAT_WEBHOOK) {
    logNotification('wechat', level, content, 'skipped', '未配置WECHAT_WEBHOOK');
    return { success: false, skipped: true };
  }
  const now = new Date().toISOString();
  const md = `**[${level.toUpperCase()}] ${title}**\n` +
    `> 时间: ${now}\n` +
    `> 内容: ${content}`;
  try {
    const resp = await fetch(WECHAT_WEBHOOK, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ msgtype: 'markdown', markdown: { content: md } })
    });
    const body = await resp.text();
    const ok = resp.status === 200;
    logNotification('wechat', level, content, ok ? 'success' : 'failed', body);
    return { success: ok, status: resp.status, body };
  } catch (e) {
    logNotification('wechat', level, content, 'error', String(e.message || e));
    return { success: false, error: String(e.message || e) };
  }
}

function logNotification(channel, level, message, status, response) {
  db.run(
    `INSERT INTO notification_logs (channel, level, message, status, response) VALUES (?, ?, ?, ?, ?)`,
    [channel, level, message, status, response || '']
  );
}

const alertCooldowns = new Map();

function shouldThrottle(key) {
  const last = alertCooldowns.get(key);
  if (last && Date.now() - last < ALERT_COOLDOWN_MS) return true;
  alertCooldowns.set(key, Date.now());
  return false;
}

function recordAlertEvent(level, metric, value, threshold, message, parameterId) {
  return new Promise((resolve) => {
    db.run(
      `INSERT INTO alert_events (level, metric, value, threshold, message, parameter_id)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [level, metric, value, threshold, message, parameterId || null],
      function () { resolve(this.lastID); }
    );
  });
}

async function checkSettlementAlert(settlement, parameterId, extra) {
  const abs = Math.abs(settlement);
  const critKey = `settlement:critical`;
  const warnKey = `settlement:warning`;

  if (abs >= SETTLEMENT_CRIT_THRESHOLD) {
    if (!shouldThrottle(critKey)) {
      const msg = `最大沉降 ${settlement.toFixed(2)}mm 超过临界阈值 ${SETTLEMENT_CRIT_THRESHOLD}mm`;
      await recordAlertEvent('critical', 'max_settlement', settlement, SETTLEMENT_CRIT_THRESHOLD, msg, parameterId);
      await sendWechatNotification('critical', '沉降临界告警', msg);
    }
    return { level: 'critical', value: settlement, threshold: SETTLEMENT_CRIT_THRESHOLD };
  }
  if (abs >= SETTLEMENT_WARN_THRESHOLD) {
    if (!shouldThrottle(warnKey)) {
      const msg = `最大沉降 ${settlement.toFixed(2)}mm 超过预警阈值 ${SETTLEMENT_WARN_THRESHOLD}mm`;
      await recordAlertEvent('warning', 'max_settlement', settlement, SETTLEMENT_WARN_THRESHOLD, msg, parameterId);
      await sendWechatNotification('warning', '沉降预警', msg);
    }
    return { level: 'warning', value: settlement, threshold: SETTLEMENT_WARN_THRESHOLD };
  }
  return { level: 'ok', value: settlement };
}

async function checkWaterInflowAlert(inflow, parameterId) {
  if (inflow >= 15) {
    if (!shouldThrottle('inflow:critical')) {
      const msg = `涌水量 ${inflow.toFixed(2)} L/h 超过临界阈值 15 L/h`;
      await recordAlertEvent('critical', 'water_inflow_rate', inflow, 15, msg, parameterId);
      await sendWechatNotification('critical', '涌水临界告警', msg);
    }
    return { level: 'critical', value: inflow };
  }
  if (inflow >= 5) {
    if (!shouldThrottle('inflow:warning')) {
      const msg = `涌水量 ${inflow.toFixed(2)} L/h 超过预警阈值 5 L/h`;
      await recordAlertEvent('warning', 'water_inflow_rate', inflow, 5, msg, parameterId);
      await sendWechatNotification('warning', '涌水预警', msg);
    }
    return { level: 'warning', value: inflow };
  }
  return { level: 'ok', value: inflow };
}

app.get('/api/health', (req, res) => {
  res.json({
    ok: true,
    redis: redisAvailable,
    wechatWebhook: !!WECHAT_WEBHOOK,
    warnThreshold: SETTLEMENT_WARN_THRESHOLD,
    critThreshold: SETTLEMENT_CRIT_THRESHOLD
  });
});

app.post('/api/parameters', async (req, res) => {
  const {
    advance_rate,
    earth_pressure,
    torque,
    thrust,
    cutter_speed,
    max_settlement,
    water_inflow_rate,
    grouting_fill_rate
  } = req.body;

  if (advance_rate === undefined || earth_pressure === undefined) {
    return res.status(400).json({ error: '推进速度和土压是必填参数' });
  }

  const stmt = `
    INSERT INTO parameters (advance_rate, earth_pressure, torque, thrust, cutter_speed, max_settlement, water_inflow_rate, grouting_fill_rate)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `;

  db.run(stmt, [
    advance_rate,
    earth_pressure,
    torque || 0,
    thrust || 0,
    cutter_speed || 0,
    max_settlement || 0,
    water_inflow_rate || 0,
    grouting_fill_rate || 80
  ], async function (err) {
    if (err) {
      return res.status(500).json({ error: '保存参数失败', details: err.message });
    }
    const paramId = this.lastID;

    const [alertResult, inflowResult] = await Promise.all([
      checkSettlementAlert(max_settlement || 0, paramId),
      checkWaterInflowAlert(water_inflow_rate || 0, paramId)
    ]);

    await cacheSet('latest:parameters', {
      id: paramId, advance_rate, earth_pressure, torque, thrust, cutter_speed,
      max_settlement, water_inflow_rate, grouting_fill_rate,
      timestamp: new Date().toISOString()
    }, 60 * 1000);

    res.json({
      id: paramId,
      message: '参数已保存',
      alerts: { settlement: alertResult, waterInflow: inflowResult },
      parameters: {
        advance_rate, earth_pressure, torque, thrust, cutter_speed,
        max_settlement, water_inflow_rate, grouting_fill_rate
      }
    });
  });
});

app.get('/api/parameters', (req, res) => {
  const limit = parseInt(req.query.limit) || 100;
  db.all('SELECT * FROM parameters ORDER BY timestamp DESC LIMIT ?', [limit], (err, rows) => {
    if (err) return res.status(500).json({ error: '查询失败' });
    res.json(rows);
  });
});

app.get('/api/parameters/latest', async (req, res) => {
  const cached = await cacheGet('latest:parameters');
  if (cached) {
    return res.json(cached);
  }
  db.get('SELECT * FROM parameters ORDER BY timestamp DESC LIMIT 1', (err, row) => {
    if (err) return res.status(500).json({ error: '查询失败' });
    const result = row || {
      advance_rate: 2.0, earth_pressure: 200, torque: 1500, thrust: 8000,
      cutter_speed: 1.2, max_settlement: 0, water_inflow_rate: 0, grouting_fill_rate: 80
    };
    cacheSet('latest:parameters', result, 60 * 1000).catch(() => {});
    res.json(result);
  });
});

app.get('/api/parameters/max-settlement', async (req, res) => {
  const cached = await cacheGet('stats:max-settlement');
  if (cached) return res.json(cached);

  db.get(`
    SELECT
      MAX(ABS(max_settlement)) as max_settlement_abs,
      COUNT(*) as record_count,
      AVG(max_settlement) as avg_settlement,
      MIN(max_settlement) as min_settlement
    FROM parameters
    WHERE max_settlement IS NOT NULL AND max_settlement != 0
  `, (err, row) => {
    if (err) return res.status(500).json({ error: '查询失败' });

    db.all(`
      SELECT p.id, p.timestamp, p.max_settlement, p.advance_rate, p.earth_pressure,
             p.water_inflow_rate, p.grouting_fill_rate
      FROM parameters p
      WHERE p.max_settlement IS NOT NULL AND p.max_settlement != 0
      ORDER BY ABS(p.max_settlement) DESC
      LIMIT 10
    `, (err2, topRows) => {
      const result = {
        statistics: row || { max_settlement_abs: 0, record_count: 0, avg_settlement: 0, min_settlement: 0 },
        top_records: topRows || []
      };
      cacheSet('stats:max-settlement', result, 30 * 1000).catch(() => {});
      res.json(result);
    });
  });
});

app.post('/api/snapshots', async (req, res) => {
  const { parameter_id, snapshots } = req.body;

  if (!snapshots || !Array.isArray(snapshots)) {
    return res.status(400).json({ error: '沉降快照数据格式无效' });
  }

  const insertStmt = `
    INSERT INTO settlement_snapshots (parameter_id, position_x, settlement, soil_displacement, pressure_distribution)
    VALUES (?, ?, ?, ?, ?)
  `;

  let maxSettlement = 0;
  let minSettlement = 0;
  snapshots.forEach(s => {
    if (Math.abs(s.settlement) > Math.abs(maxSettlement)) maxSettlement = s.settlement;
    if (s.settlement < minSettlement) minSettlement = s.settlement;
  });

  if (parameter_id) {
    db.run('UPDATE parameters SET max_settlement = ? WHERE id = ?',
      [maxSettlement, parameter_id]);
  }

  const alertResult = await checkSettlementAlert(maxSettlement, parameter_id);

  let completed = 0;
  let hasError = false;

  snapshots.forEach((snap) => {
    db.run(insertStmt, [
      parameter_id || null,
      snap.position_x,
      snap.settlement,
      snap.soil_displacement || 0,
      snap.pressure_distribution || 0
    ], function (err) {
      if (err && !hasError) {
        hasError = true;
        return res.status(500).json({ error: '保存快照失败' });
      }
      completed++;
      if (completed === snapshots.length && !hasError) {
        cacheSet(`snapshot:${parameter_id || 'latest'}`, {
          max_settlement: maxSettlement,
          count: snapshots.length,
          timestamp: new Date().toISOString()
        }, 60 * 1000).catch(() => {});

        res.json({
          message: `已保存 ${snapshots.length} 个沉降快照`,
          max_settlement: maxSettlement,
          alert: alertResult
        });
      }
    });
  });
});

app.get('/api/snapshots', (req, res) => {
  const limit = parseInt(req.query.limit) || 500;
  db.all('SELECT * FROM settlement_snapshots ORDER BY timestamp DESC LIMIT ?', [limit], (err, rows) => {
    if (err) return res.status(500).json({ error: '查询失败' });
    res.json(rows);
  });
});

app.get('/api/snapshots/latest', async (req, res) => {
  const cached = await cacheGet('snapshot:latest-full');
  if (cached) return res.json(cached);

  db.all(`
    SELECT * FROM settlement_snapshots
    WHERE timestamp = (SELECT MAX(timestamp) FROM settlement_snapshots)
    ORDER BY position_x ASC
  `, (err, rows) => {
    if (err) return res.status(500).json({ error: '查询失败' });

    let maxSettlement = 0;
    rows.forEach(r => {
      if (Math.abs(r.settlement) > Math.abs(maxSettlement)) maxSettlement = r.settlement;
    });

    const result = {
      snapshots: rows,
      max_settlement: maxSettlement,
      snapshot_count: rows.length
    };
    cacheSet('snapshot:latest-full', result, 15 * 1000).catch(() => {});
    res.json(result);
  });
});

app.get('/api/snapshots/max-settlement', (req, res) => {
  db.get(`
    SELECT
      s.parameter_id,
      MAX(ABS(s.settlement)) as max_settlement,
      COUNT(DISTINCT s.parameter_id) as session_count,
      COUNT(*) as total_points
    FROM settlement_snapshots s
    GROUP BY s.parameter_id
    ORDER BY max_settlement DESC
    LIMIT 1
  `, (err, row) => {
    if (err) return res.status(500).json({ error: '查询失败' });
    res.json(row || { max_settlement: 0, session_count: 0, total_points: 0 });
  });
});

app.get('/api/realtime/settlement', async (req, res) => {
  const cached = await cacheGet('realtime:settlement');
  if (cached) return res.json(cached);

  db.get(`
    SELECT p.id, p.max_settlement, p.water_inflow_rate, p.advance_rate, p.earth_pressure,
           p.grouting_fill_rate, p.timestamp
    FROM parameters p ORDER BY p.timestamp DESC LIMIT 1
  `, (err, param) => {
    if (err) return res.status(500).json({ error: '查询失败' });
    if (!param) return res.json({ hasData: false });

    db.all(`
      SELECT position_x, settlement, soil_displacement, pressure_distribution
      FROM settlement_snapshots
      WHERE parameter_id = ?
      ORDER BY position_x ASC
    `, [param.id], (err2, rows) => {
      const result = {
        hasData: true,
        parameter: param,
        profile: rows || [],
        profile_length: rows ? rows.length : 0,
        retrieved_at: new Date().toISOString(),
        cached: false
      };
      cacheSet('realtime:settlement', result, 5 * 1000).catch(() => {});
      res.json(result);
    });
  });
});

app.get('/api/alerts/rules', (req, res) => {
  db.all('SELECT * FROM alert_rules ORDER BY id ASC', (err, rows) => {
    if (err) return res.status(500).json({ error: '查询失败' });
    res.json(rows);
  });
});

app.put('/api/alerts/rules/:id', (req, res) => {
  const { warning_threshold, critical_threshold, enabled } = req.body;
  const id = req.params.id;
  db.run(
    `UPDATE alert_rules SET warning_threshold = ?, critical_threshold = ?, enabled = ? WHERE id = ?`,
    [warning_threshold, critical_threshold, enabled !== undefined ? (enabled ? 1 : 0) : 1, id],
    function (err) {
      if (err) return res.status(500).json({ error: '更新失败' });
      if (this.changes === 0) return res.status(404).json({ error: '规则不存在' });
      if (id === '1' && warning_threshold !== undefined) {
        process.env.SETTLEMENT_WARN = String(warning_threshold);
      }
      res.json({ id, message: '已更新' });
    }
  );
});

app.get('/api/alerts/events', (req, res) => {
  const limit = parseInt(req.query.limit) || 50;
  const level = req.query.level;
  let sql = 'SELECT * FROM alert_events';
  const params = [];
  if (level) {
    sql += ' WHERE level = ?';
    params.push(level);
  }
  sql += ' ORDER BY created_at DESC LIMIT ?';
  params.push(limit);
  db.all(sql, params, (err, rows) => {
    if (err) return res.status(500).json({ error: '查询失败' });
    res.json(rows);
  });
});

app.post('/api/alerts/test-wechat', async (req, res) => {
  const { message, level } = req.body || {};
  const result = await sendWechatNotification(
    level || 'info',
    '测试通知',
    message || '这是一条来自盾构模拟系统的测试消息'
  );
  res.json(result);
});

app.delete('/api/parameters/:id', (req, res) => {
  const id = req.params.id;
  db.run('DELETE FROM settlement_snapshots WHERE parameter_id = ?', [id], (err) => {
    if (err) return res.status(500).json({ error: '删除关联数据失败' });
    db.run('DELETE FROM parameters WHERE id = ?', [id], function (err) {
      if (err) return res.status(500).json({ error: '删除记录失败' });
      cacheDel('latest:parameters').catch(() => {});
      cacheDel('stats:max-settlement').catch(() => {});
      if (this.changes > 0) {
        res.json({ message: '记录已删除' });
      } else {
        res.status(404).json({ error: '记录不存在' });
      }
    });
  });
});

app.delete('/api/clear', (req, res) => {
  db.serialize(() => {
    db.run('DELETE FROM settlement_snapshots', (err) => { if (err) return res.status(500).json({ error: '清空失败' }); });
    db.run('DELETE FROM parameters', (err) => {
      if (err) return res.status(500).json({ error: '清空失败' });
      cacheDel('latest:parameters').catch(() => {});
      cacheDel('stats:max-settlement').catch(() => {});
      cacheDel('realtime:settlement').catch(() => {});
      res.json({ message: '所有数据已清空' });
    });
  });
});

initRedis();
initDatabase()
  .then(() => ensureColumns())
  .then(() => {
    app.listen(PORT, () => {
      console.log(`地铁隧道盾构推进模拟服务器已启动`);
      console.log(`访问地址: http://localhost:${PORT}`);
      console.log(`Redis: ${redisAvailable ? '已连接' : '降级内存缓存'}`);
      console.log(`微信推送: ${WECHAT_WEBHOOK ? '已配置' : '未配置（可通过WECHAT_WEBHOOK环境变量配置）'}`);
      console.log(`沉降告警阈值: 预警=${SETTLEMENT_WARN_THRESHOLD}mm, 临界=${SETTLEMENT_CRIT_THRESHOLD}mm`);
    });
  })
  .catch((err) => {
    console.error('数据库初始化失败:', err);
    process.exit(1);
  });
