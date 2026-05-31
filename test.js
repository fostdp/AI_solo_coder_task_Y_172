const TunnelSimulation = require('./public/simulation.js');
const http = require('http');

let assertions = [];
let failures = [];

function assert(name, condition, expected, actual, detail) {
  detail = detail || '';
  const passed = condition;
  assertions.push({ name: name, passed: passed, expected: expected, actual: actual, detail: detail });
  if (!passed) {
    failures.push({ name: name, expected: expected, actual: actual, detail: detail });
  }
  return passed;
}

function httpGet(path) {
  return new Promise(function(resolve) {
    http.get('http://localhost:3000' + path, function(res) {
      let data = '';
      res.on('data', function(chunk) { data += chunk; });
      res.on('end', function() {
        try {
          resolve({ status: res.statusCode, json: JSON.parse(data) });
        } catch (e) {
          resolve({ status: res.statusCode, raw: data.substring(0, 500) });
        }
      });
    }).on('error', function(err) {
      resolve({ error: err.message });
    });
  });
}

function httpPost(path, bodyObj) {
  return new Promise(function(resolve) {
    const postData = JSON.stringify(bodyObj);
    const req = http.request({
      hostname: 'localhost',
      port: 3000,
      path: path,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(postData)
      }
    }, function(res) {
      let data = '';
      res.on('data', function(chunk) { data += chunk; });
      res.on('end', function() {
        try {
          resolve({ status: res.statusCode, json: JSON.parse(data) });
        } catch (e) {
          resolve({ status: res.statusCode, raw: data.substring(0, 200) });
        }
      });
    });
    req.on('error', function(err) { resolve({ error: err.message }); });
    req.write(postData);
    req.end();
  });
}

function testGroutingSettlement() {
  console.log('\n========== 测试1: 注浆率变化对最大沉降的影响 ==========\n');

  TunnelSimulation.init();

  const baseParams = {
    advanceRate: 2.0,
    earthPressure: 200,
    soilType: 'clay',
    tunnelDepth: 15,
    groundwaterLevel: 5,
    cutterSpeed: 1.2,
    groutingFillRate: 80
  };

  const results = [];
  const groutingRates = [80, 90, 100, 110, 120, 130, 140, 150];

  for (let i = 0; i < groutingRates.length; i++) {
    const rate = groutingRates[i];
    TunnelSimulation.reset();
    const params = Object.assign({}, baseParams, { groutingFillRate: rate });

    const deltaTime = 60;
    TunnelSimulation.update(params, deltaTime);

    const maxSettlement = Math.abs(TunnelSimulation.state.maxSettlement);
    results.push({ rate: rate, maxSettlement: maxSettlement });

    console.log('注浆率=' + rate + '% -> 最大沉降=' + maxSettlement.toFixed(6) + 'mm');
  }

  const settlement80 = results[0].maxSettlement;
  const settlement100 = results[2].maxSettlement;
  const settlement150 = results[results.length - 1].maxSettlement;

  const decreasingUpTo100 = results[0].maxSettlement > results[1].maxSettlement &&
                            results[1].maxSettlement > results[2].maxSettlement;

  assert(
    '注浆率80%-100%: 最大沉降应递减(80->90->100)',
    decreasingUpTo100,
    '单调递减',
    '80%=' + settlement80.toFixed(6) + ', 90%=' + results[1].maxSettlement.toFixed(6) + ', 100%=' + settlement100.toFixed(6),
    '注浆率增加->间隙减少->沉降减小'
  );

  const reductionPercent = ((settlement80 - settlement100) / settlement80) * 100;
  assert(
    '注浆率80%->100%: 沉降减少量应>20%',
    reductionPercent > 20,
    '减少>20%',
    reductionPercent.toFixed(2) + '%',
    '80%->100%注浆应显著减少沉降'
  );

  assert(
    '注浆率100%: 沉降应接近0但不为0(仍有地层损失)',
    settlement100 > 0.001 && settlement100 < 0.1,
    '0.001 ~ 0.1mm',
    settlement100.toFixed(6) + 'mm',
    '100%注浆仍有掌子面地层损失导致微小沉降'
  );

  const allAfter100 = results.slice(2);
  let stableAfter110 = true;
  for (let i = 1; i < allAfter100.length; i++) {
    if (Math.abs(allAfter100[i].maxSettlement - allAfter100[1].maxSettlement) / allAfter100[1].maxSettlement >= 0.01) {
      stableAfter110 = false;
      break;
    }
  }
  assert(
    '注浆率110%-150%: 沉降应基本稳定(间隙已填满)',
    stableAfter110,
    '沉降基本不变',
    '110%后沉降变化<1%',
    '110%注浆已完全填满间隙，超量注浆不影响沉降'
  );

  let anyAbove150 = true;
  for (let i = 0; i < allAfter100.length; i++) {
    if (allAfter100[i].maxSettlement > settlement100 * 1.01) {
      anyAbove150 = false;
      break;
    }
  }
  assert(
    '注浆率100%-150%: 沉降不应增加',
    anyAbove150,
    '沉降<=100%时的沉降',
    '最大=' + allAfter100[allAfter100.length-1].maxSettlement.toFixed(6) + ' <= ' + settlement100.toFixed(6),
    '超量注浆不应导致沉降增大'
  );
}

function testAdvanceRateSettlement() {
  console.log('\n========== 测试2: 推进速度对沉降的影响 ==========\n');

  TunnelSimulation.init();

  const baseParams = {
    advanceRate: 20,
    earthPressure: 200,
    soilType: 'clay',
    tunnelDepth: 15,
    groundwaterLevel: 5,
    cutterSpeed: 1.2,
    groutingFillRate: 80
  };

  const advanceRates = [20, 30, 40, 50, 60];
  const results = [];

  for (let i = 0; i < advanceRates.length; i++) {
    const rate = advanceRates[i];
    TunnelSimulation.reset();
    const params = Object.assign({}, baseParams, { advanceRate: rate });

    const deltaTime = 60;
    TunnelSimulation.update(params, deltaTime);

    const maxSettlement = Math.abs(TunnelSimulation.state.maxSettlement);
    const distance = TunnelSimulation.state.distance;

    results.push({ rate: rate, maxSettlement: maxSettlement, distance: distance });

    console.log('推进速度=' + rate + 'mm/min -> 推进距离=' + distance.toFixed(4) + 'm, 最大沉降=' + maxSettlement.toFixed(6) + 'mm');
  }

  const settlement20 = results[0].maxSettlement;
  const settlement60 = results[results.length - 1].maxSettlement;

  let settlementsStable = true;
  for (let i = 0; i < results.length; i++) {
    if (Math.abs(results[i].maxSettlement - settlement20) / settlement20 >= 0.01) {
      settlementsStable = false;
      break;
    }
  }

  assert(
    '推进速度20-60mm/min: 单位时间沉降量应基本稳定',
    settlementsStable,
    '沉降变化<1%',
    '20=' + settlement20.toFixed(6) + ', 60=' + settlement60.toFixed(6),
    '沉降由土压和地层参数决定，与推进速度无直接关系'
  );

  const distancesIncreasing = results[results.length - 1].distance > results[0].distance;
  assert(
    '推进速度: 相同时间内推进距离应随速度增加',
    distancesIncreasing,
    '距离递增',
    '20mm/min->' + results[0].distance.toFixed(4) + 'm, 60mm/min->' + results[results.length - 1].distance.toFixed(4) + 'm',
    '推进距离=速度*时间'
  );

  const distanceRatio = results[results.length - 1].distance / results[0].distance;
  const expectedRatio = 60 / 20;
  assert(
    '推进速度: 距离比应约等于速度比(3:1)',
    Math.abs(distanceRatio - expectedRatio) < 0.1,
    '约等于' + expectedRatio,
    distanceRatio.toFixed(2),
    '距离应与速度成正比'
  );

  const settlementPerMeter20 = settlement20 / results[0].distance;
  const settlementPerMeter60 = settlement60 / results[results.length - 1].distance;
  const spmDecreasing = settlementPerMeter60 < settlementPerMeter20;

  assert(
    '推进速度: 单位距离沉降应递减(快进少沉)',
    spmDecreasing,
    '递减',
    '20mm/min: ' + settlementPerMeter20.toFixed(4) + 'mm/m, 60mm/min: ' + settlementPerMeter60.toFixed(4) + 'mm/m',
    '相同时间沉降相同但距离更长，单位距离沉降减少'
  );

  TunnelSimulation.reset();
  const paramsSlow = Object.assign({}, baseParams, { advanceRate: 20 });
  TunnelSimulation.update(paramsSlow, 180);
  const settlementSlow = Math.abs(TunnelSimulation.state.maxSettlement);
  const distanceSlow = TunnelSimulation.state.distance;

  TunnelSimulation.reset();
  const paramsFast = Object.assign({}, baseParams, { advanceRate: 60 });
  TunnelSimulation.update(paramsFast, 60);
  const settlementFast = Math.abs(TunnelSimulation.state.maxSettlement);
  const distanceFast = TunnelSimulation.state.distance;

  console.log('\n相同距离(约' + distanceSlow.toFixed(2) + 'm)对比:');
  console.log('  慢速(20mm/min, 180s): 沉降=' + settlementSlow.toFixed(6) + 'mm');
  console.log('  快速(60mm/min, 60s): 沉降=' + settlementFast.toFixed(6) + 'mm');

  const diffPercent = Math.abs(settlementSlow - settlementFast) / Math.max(settlementSlow, settlementFast);
  assert(
    '相同距离: 快速沉降应接近(时间效应主导)',
    diffPercent < 0.1,
    '差异<10%',
    '慢速=' + settlementSlow.toFixed(6) + ', 快速=' + settlementFast.toFixed(6) + ', 差异=' + (diffPercent * 100).toFixed(2) + '%',
    '沉降主要由距离决定，时间效应影响较小'
  );
}

async function testBackendMaxSettlement() {
  console.log('\n========== 测试3: 后端最大沉降数据存储 ==========\n');

  const testCases = [
    {
      path: '/api/parameters/latest',
      description: 'GET /api/parameters/latest',
      checks: function(json) {
        return [
          {
            name: '后端: 最新参数应包含max_settlement字段',
            condition: json.max_settlement !== undefined,
            expected: '包含max_settlement',
            actual: json.max_settlement !== undefined ? '值=' + json.max_settlement : '缺失字段',
            detail: ''
          },
          {
            name: '后端: 最新参数应包含water_inflow_rate字段',
            condition: json.water_inflow_rate !== undefined,
            expected: '包含water_inflow_rate',
            actual: json.water_inflow_rate !== undefined ? '值=' + json.water_inflow_rate : '缺失字段',
            detail: ''
          },
          {
            name: '后端: 最新参数应包含grouting_fill_rate字段',
            condition: json.grouting_fill_rate !== undefined,
            expected: '包含grouting_fill_rate',
            actual: json.grouting_fill_rate !== undefined ? '值=' + json.grouting_fill_rate : '缺失字段',
            detail: ''
          },
          {
            name: '后端: max_settlement应为数值类型',
            condition: typeof json.max_settlement === 'number',
            expected: 'number类型',
            actual: typeof json.max_settlement,
            detail: '可直接用于安全监测计算'
          }
        ];
      }
    },
    {
      path: '/api/parameters/max-settlement',
      description: 'GET /api/parameters/max-settlement',
      checks: function(json) {
        return [
          {
            name: '后端: max-settlement应返回statistics对象',
            condition: json.statistics !== undefined,
            expected: '包含statistics',
            actual: json.statistics ? '存在' : '缺失',
            detail: ''
          },
          {
            name: '后端: statistics应包含max_settlement_abs字段',
            condition: json.statistics && json.statistics.max_settlement_abs !== undefined,
            expected: '包含max_settlement_abs',
            actual: json.statistics && json.statistics.max_settlement_abs !== undefined ?
              '值=' + json.statistics.max_settlement_abs : '缺失',
            detail: '最大沉降绝对值，可直接提取'
          },
          {
            name: '后端: statistics应包含record_count字段',
            condition: json.statistics && json.statistics.record_count !== undefined,
            expected: '包含record_count',
            actual: json.statistics && json.statistics.record_count !== undefined ?
              '值=' + json.statistics.record_count : '缺失',
            detail: ''
          },
          {
            name: '后端: 应返回top_records数组',
            condition: Array.isArray(json.top_records),
            expected: 'top_records为数组',
            actual: Array.isArray(json.top_records) ?
              '长度=' + json.top_records.length : '非数组',
            detail: ''
          },
          {
            name: '后端: top_records记录应包含max_settlement字段',
            condition: json.top_records && json.top_records.length > 0 ?
              json.top_records.every(function(r) { return r.max_settlement !== undefined; }) : true,
            expected: '每条记录包含max_settlement',
            actual: json.top_records && json.top_records.length > 0 ?
              (json.top_records.every(function(r) { return r.max_settlement !== undefined; }) ? '全部包含' : '部分缺失') : '无记录',
            detail: '定量数据可用于趋势分析'
          }
        ];
      }
    },
    {
      path: '/api/snapshots/latest',
      description: 'GET /api/snapshots/latest',
      checks: function(json) {
        return [
          {
            name: '后端: 快照应包含snapshots数组',
            condition: Array.isArray(json.snapshots),
            expected: 'snapshots为数组',
            actual: Array.isArray(json.snapshots) ?
              '长度=' + json.snapshots.length : '非数组',
            detail: ''
          },
          {
            name: '后端: 快照应包含max_settlement字段',
            condition: json.max_settlement !== undefined,
            expected: '包含max_settlement',
            actual: json.max_settlement !== undefined ?
              '值=' + json.max_settlement : '缺失',
            detail: '后端自动计算最大沉降'
          },
          {
            name: '后端: 快照应包含snapshot_count字段',
            condition: json.snapshot_count !== undefined,
            expected: '包含snapshot_count',
            actual: json.snapshot_count !== undefined ?
              '值=' + json.snapshot_count : '缺失',
            detail: ''
          },
          {
            name: '后端: 快照数据应包含定量settlement值',
            condition: json.snapshots && json.snapshots.length > 0 ?
              json.snapshots.every(function(s) { return typeof s.settlement === 'number'; }) : true,
            expected: '每条快照settlement为数字',
            actual: json.snapshots && json.snapshots.length > 0 ?
              (json.snapshots.every(function(s) { return typeof s.settlement === 'number'; }) ? '全部为数值' : '存在非数值') : '无快照',
            detail: '非图像存储，可提取最大沉降定量数据'
          },
          {
            name: '后端: 快照数据应包含position_x字段',
            condition: json.snapshots && json.snapshots.length > 0 ?
              json.snapshots.every(function(s) { return typeof s.position_x === 'number'; }) : true,
            expected: '每条快照position_x为数字',
            actual: json.snapshots && json.snapshots.length > 0 ?
              (json.snapshots.every(function(s) { return typeof s.position_x === 'number'; }) ? '全部为数值' : '存在非数值') : '无快照',
            detail: '位置坐标可绘制沉降槽曲线'
          }
        ];
      }
    }
  ];

  for (let i = 0; i < testCases.length; i++) {
    const testCase = testCases[i];
    console.log('\n' + testCase.description + ':');

    const response = await httpGet(testCase.path);

    if (response.error) {
      console.log('  请求失败: ' + response.error);
      const emptyResults = testCase.checks({});
      for (let j = 0; j < emptyResults.length; j++) {
        const c = emptyResults[j];
        assertions.push({ name: c.name, passed: false, expected: c.expected, actual: '连接失败: ' + response.error, detail: c.detail });
        failures.push({ name: c.name, expected: c.expected, actual: '连接失败: ' + response.error, detail: c.detail });
      }
      continue;
    }

    if (response.raw) {
      console.log('  响应: ' + response.raw.substring(0, 200));
      const emptyResults = testCase.checks({});
      for (let j = 0; j < emptyResults.length; j++) {
        const c = emptyResults[j];
        assertions.push({ name: c.name, passed: false, expected: c.expected, actual: 'HTTP ' + response.status, detail: c.detail });
        failures.push({ name: c.name, expected: c.expected, actual: 'HTTP ' + response.status, detail: c.detail });
      }
      continue;
    }

    console.log('  响应数据已接收');

    const results = testCase.checks(response.json);
    for (let j = 0; j < results.length; j++) {
      const r = results[j];
      assertions.push({ name: r.name, passed: r.condition, expected: r.expected, actual: r.actual, detail: r.detail });
      if (!r.condition) {
        failures.push({ name: r.name, expected: r.expected, actual: r.actual, detail: r.detail });
      }
    }
  }

  console.log('\n--- 测试POST API写入功能 ---');

  const postResult = await httpPost('/api/parameters', {
    advance_rate: 25,
    earth_pressure: 210,
    torque: 2000,
    thrust: 10000,
    cutter_speed: 1.8,
    max_settlement: 18.75,
    water_inflow_rate: 0.12,
    grouting_fill_rate: 75
  });

  if (postResult.json && postResult.json.id) {
    console.log('\nPOST /api/parameters 写入成功, ID=' + postResult.json.id);

    const snapshots = [];
    for (let i = 0; i <= 10; i++) {
      snapshots.push({
        position_x: -15 + i * 3,
        settlement: -5 * Math.exp(-Math.pow((i - 5) * (i - 5) / 10)),
        soil_displacement: Math.random() * 2,
        pressure_distribution: 180 + Math.random() * 40
      });
    }

    const snapResult = await httpPost('/api/snapshots', {
      parameter_id: postResult.json.id,
      snapshots: snapshots
    });

    console.log('POST /api/snapshots: ' + JSON.stringify(snapResult.json || snapResult.raw || snapResult.error, null, 2));

    const snapMax = snapResult.json ? snapResult.json.max_settlement : undefined;
    let calcMax = 0;
    for (let i = 0; i < snapshots.length; i++) {
      if (Math.abs(snapshots[i].settlement) > calcMax) {
        calcMax = Math.abs(snapshots[i].settlement);
      }
    }

    assert(
      '后端: POST快照后自动计算最大沉降',
      snapMax !== undefined && Math.abs(Math.abs(snapMax) - calcMax) < 0.1,
      '约等于' + calcMax.toFixed(4) + 'mm',
      snapMax !== undefined ? snapMax + 'mm' : '缺失',
      '计算值=' + calcMax.toFixed(4) + 'mm'
    );

    const verifyResult = await httpGet('/api/parameters/max-settlement');
    if (verifyResult.json && verifyResult.json.statistics) {
      const maxAbs = verifyResult.json.statistics.max_settlement_abs;
      assert(
        '后端: 写入后max-settlement统计应更新',
        maxAbs >= calcMax - 0.1,
        '大于等于' + calcMax.toFixed(4) + 'mm',
        maxAbs + 'mm',
        '最大沉降已记录到数据库'
      );
    }
  } else {
    console.log('POST失败: ' + JSON.stringify(postResult));
    assert(
      '后端: POST参数API应成功返回ID',
      false,
      '返回包含id的JSON',
      postResult.raw || postResult.error || '未知错误',
      '无法写入测试数据'
    );
  }
}

async function runAllTests() {
  console.log('======================================================');
  console.log('      地铁隧道盾构模拟 - 自动化测试套件');
  console.log('======================================================');

  testGroutingSettlement();
  testAdvanceRateSettlement();
  await testBackendMaxSettlement();

  console.log('\n======================================================');
  console.log('                    测试结果汇总');
  console.log('======================================================\n');

  const passed = assertions.filter(function(a) { return a.passed; }).length;
  const total = assertions.length;

  console.log('总计: ' + total + ' 项断言, 通过: ' + passed + ', 失败: ' + (total - passed) + '\n');

  if (failures.length > 0) {
    console.log('------------------------------------------------------');
    console.log('| 失败用例明细:');
    console.log('------------------------------------------------------\n');

    for (let i = 0; i < failures.length; i++) {
      const f = failures[i];
      console.log((i + 1) + '. ' + f.name);
      console.log('   期望: ' + f.expected);
      console.log('   实际: ' + f.actual);
      if (f.detail) console.log('   详情: ' + f.detail);
      console.log('');
    }
  }

  console.log('------------------------------------------------------');
  console.log('| 全部断言明细:');
  console.log('------------------------------------------------------\n');

  for (let i = 0; i < assertions.length; i++) {
    const a = assertions[i];
    const status = a.passed ? '[PASS]' : '[FAIL]';
    console.log((i + 1) + '. ' + status + ' ' + a.name);
    console.log('   期望: ' + a.expected);
    console.log('   实际: ' + a.actual);
    if (a.detail) console.log('   详情: ' + a.detail);
    console.log('');
  }

  process.exit(failures.length > 0 ? 1 : 0);
}

runAllTests().catch(function(err) {
  console.error('测试执行异常:', err);
  process.exit(1);
});
