class TunnelApp {
  constructor() {
    this.canvas = null;
    this.ctx = null;
    this.settlementCanvas = null;
    this.settlementCtx = null;
    this.pressureCanvas = null;
    this.pressureCtx = null;
    
    this.animationId = null;
    this.lastTime = 0;
    this.saveInterval = null;
    
    this.parameters = {
      advanceRate: 2.0,
      earthPressure: 200,
      cutterSpeed: 1.2,
      screwConveyor: 8.0,
      soilType: 'clay',
      groundwaterLevel: 5,
      tunnelDepth: 15,
      groutingFillRate: 80,
      groutingPressure: 300
    };
    
    this.currentResults = null;
    this.isRunning = false;
    
    this.init();
  }

  init() {
    TunnelSimulation.init();
    this.initCanvas();
    this.bindEvents();
    this.loadLatestData();
    this.render();
  }

  initCanvas() {
    this.canvas = document.getElementById('main-canvas');
    this.ctx = this.canvas.getContext('2d');
    
    this.settlementCanvas = document.getElementById('settlement-canvas');
    this.settlementCtx = this.settlementCanvas.getContext('2d');
    
    this.pressureCanvas = document.getElementById('pressure-canvas');
    this.pressureCtx = this.pressureCanvas.getContext('2d');
    
    this.resizeCanvases();
    window.addEventListener('resize', () => this.resizeCanvases());
  }

  resizeCanvases() {
    const dpr = window.devicePixelRatio || 1;
    
    [this.canvas, this.settlementCanvas, this.pressureCanvas].forEach(canvas => {
      const rect = canvas.getBoundingClientRect();
      canvas.width = rect.width * dpr;
      canvas.height = rect.height * dpr;
      const ctx = canvas.getContext('2d');
      ctx.scale(dpr, dpr);
    });
  }

  bindEvents() {
    document.getElementById('advance-rate').addEventListener('input', (e) => {
      this.parameters.advanceRate = parseFloat(e.target.value);
      document.getElementById('advance-rate-value').textContent = e.target.value;
    });

    document.getElementById('earth-pressure').addEventListener('input', (e) => {
      this.parameters.earthPressure = parseFloat(e.target.value);
      document.getElementById('earth-pressure-value').textContent = e.target.value;
    });

    document.getElementById('cutter-speed').addEventListener('input', (e) => {
      this.parameters.cutterSpeed = parseFloat(e.target.value);
      document.getElementById('cutter-speed-value').textContent = e.target.value;
    });

    document.getElementById('screw-conveyor').addEventListener('input', (e) => {
      this.parameters.screwConveyor = parseFloat(e.target.value);
      document.getElementById('screw-conveyor-value').textContent = e.target.value;
    });

    document.getElementById('grouting-fill-rate').addEventListener('input', (e) => {
      this.parameters.groutingFillRate = parseFloat(e.target.value);
      document.getElementById('grouting-fill-rate-value').textContent = e.target.value;
    });

    document.getElementById('grouting-pressure').addEventListener('input', (e) => {
      this.parameters.groutingPressure = parseFloat(e.target.value);
      document.getElementById('grouting-pressure-value').textContent = e.target.value;
    });

    document.getElementById('soil-type').addEventListener('change', (e) => {
      this.parameters.soilType = e.target.value;
    });

    document.getElementById('groundwater-level').addEventListener('change', (e) => {
      this.parameters.groundwaterLevel = parseFloat(e.target.value);
    });

    document.getElementById('tunnel-depth').addEventListener('change', (e) => {
      this.parameters.tunnelDepth = parseFloat(e.target.value);
    });

    document.getElementById('start-btn').addEventListener('click', () => this.startSimulation());
    document.getElementById('pause-btn').addEventListener('click', () => this.pauseSimulation());
    document.getElementById('reset-btn').addEventListener('click', () => this.resetSimulation());
    document.getElementById('save-btn').addEventListener('click', () => this.saveSnapshot());
    document.getElementById('load-btn').addEventListener('click', () => this.loadHistory());
    document.getElementById('clear-data').addEventListener('click', () => this.clearData());
  }

  startSimulation() {
    if (this.isRunning) return;
    
    this.isRunning = true;
    document.getElementById('start-btn').disabled = true;
    document.getElementById('pause-btn').disabled = false;
    
    this.lastTime = performance.now();
    this.animate();
    
    this.saveInterval = setInterval(() => {
      if (this.currentResults) {
        this.saveParameters();
      }
    }, 5000);
  }

  pauseSimulation() {
    this.isRunning = false;
    document.getElementById('start-btn').disabled = false;
    document.getElementById('pause-btn').disabled = true;
    
    if (this.animationId) {
      cancelAnimationFrame(this.animationId);
      this.animationId = null;
    }
    
    if (this.saveInterval) {
      clearInterval(this.saveInterval);
      this.saveInterval = null;
    }
  }

  resetSimulation() {
    this.pauseSimulation();
    TunnelSimulation.reset();
    this.currentResults = null;
    this.updateDisplay();
    this.render();
  }

  animate(currentTime) {
    if (!this.isRunning) return;
    
    if (!currentTime) currentTime = performance.now();
    const deltaTime = (currentTime - this.lastTime) / 1000;
    this.lastTime = currentTime;
    
    this.currentResults = TunnelSimulation.update(this.parameters, deltaTime * 60);
    this.updateDisplay();
    this.render();
    
    this.animationId = requestAnimationFrame((t) => this.animate(t));
  }

  updateDisplay() {
    if (!this.currentResults) return;
    
    const { 
      thrust, torque, efficiency, maxSettlement, balanceCoefficient, distance,
      waterInflowRate, hydraulicGradient, isPipingRisk, gapState, volumeLoss, settlementMultiplier
    } = this.currentResults;
    
    document.getElementById('thrust-value').textContent = Math.round(thrust);
    document.getElementById('torque-value').textContent = Math.round(torque);
    document.getElementById('distance-value').textContent = distance.toFixed(2);
    
    const settlementEl = document.getElementById('max-settlement-value');
    const settlementParent = settlementEl.parentElement;
    const absSettlement = Math.abs(maxSettlement);
    settlementEl.textContent = absSettlement.toFixed(2);
    
    if (absSettlement > 50) {
      settlementParent.className = 'data-value danger';
    } else if (absSettlement > 30) {
      settlementParent.className = 'data-value warning';
    } else {
      settlementParent.className = 'data-value';
    }
    
    document.getElementById('balance-coefficient').textContent = balanceCoefficient.toFixed(2);
    document.getElementById('efficiency-value').textContent = efficiency;
    
    const waterInflowEl = document.getElementById('water-inflow-value');
    const waterInflowContainer = document.getElementById('water-inflow-container');
    const inflowLiters = waterInflowRate * 1000;
    waterInflowEl.textContent = inflowLiters.toFixed(1);
    
    if (inflowLiters > 100) {
      waterInflowContainer.className = 'data-value danger';
    } else if (inflowLiters > 30) {
      waterInflowContainer.className = 'data-value warning';
    } else {
      waterInflowContainer.className = 'data-value';
    }
    
    document.getElementById('hydraulic-gradient-value').textContent = hydraulicGradient.toFixed(3);
    
    const seepageStatusEl = document.getElementById('seepage-status-text');
    const seepageContainer = seepageStatusEl.parentElement;
    
    if (isPipingRisk) {
      seepageStatusEl.textContent = '⚠ 管涌风险';
      seepageContainer.className = 'data-value danger';
    } else if (inflowLiters > 30) {
      seepageStatusEl.textContent = '渗流偏高';
      seepageContainer.className = 'data-value warning';
    } else {
      seepageStatusEl.textContent = '正常';
      seepageContainer.className = 'data-value';
    }
    
    const minutes = Math.floor(TunnelSimulation.state.time / 60);
    const seconds = Math.floor(TunnelSimulation.state.time % 60);
    document.getElementById('simulation-time').textContent = 
      `模拟时间: ${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
    
    if (gapState) {
      document.getElementById('effective-gap-value').textContent = (gapState.effectiveGap * 1000).toFixed(2);
      document.getElementById('fill-ratio-value').textContent = Math.round(gapState.filledRatio * 100);
      document.getElementById('volume-loss-value').textContent = (volumeLoss * 100).toFixed(2);
    }
    
    if (settlementMultiplier !== undefined) {
      document.getElementById('settlement-multiplier-value').textContent = settlementMultiplier.toFixed(2);
    }
  }

  render() {
    this.renderMainCanvas();
    this.renderSettlementCanvas();
    this.renderPressureCanvas();
  }

  renderMainCanvas() {
    const ctx = this.ctx;
    const canvas = this.canvas;
    const rect = canvas.getBoundingClientRect();
    const width = rect.width;
    const height = rect.height;
    
    ctx.clearRect(0, 0, width, height);
    
    const tunnelDepth = this.parameters.tunnelDepth;
    const shieldDiameter = TunnelSimulation.shieldMachine.diameter;
    const scale = Math.min(width / 60, (height - 50) / (tunnelDepth + 20));
    
    const groundY = 50;
    const tunnelCenterY = groundY + tunnelDepth * scale;
    const shieldY = tunnelCenterY;
    
    const xOffset = width * 0.3;
    
    const soilColors = {
      sand: '#D4A574',
      clay: '#8B7355',
      silt: '#B5A88A',
      rock: '#696969'
    };
    
    ctx.fillStyle = soilColors[this.parameters.soilType];
    ctx.fillRect(0, groundY, width, height - groundY);
    
    ctx.fillStyle = 'rgba(100, 181, 246, 0.3)';
    const waterY = groundY + this.parameters.groundwaterLevel * scale;
    ctx.fillRect(0, waterY, width, height - waterY);
    
    ctx.strokeStyle = '#64B5F6';
    ctx.lineWidth = 2;
    ctx.setLineDash([10, 5]);
    ctx.beginPath();
    ctx.moveTo(0, waterY);
    ctx.lineTo(width, waterY);
    ctx.stroke();
    ctx.setLineDash([]);
    
    ctx.fillStyle = '#2d2d2d';
    ctx.fillRect(0, groundY - 20, width, 20);
    
    ctx.fillStyle = '#4CAF50';
    for (let x = 0; x < width; x += 15) {
      const h = 10 + Math.random() * 10;
      ctx.beginPath();
      ctx.moveTo(x, groundY - 10);
      ctx.lineTo(x + 7, groundY - 10 - h);
      ctx.lineTo(x + 14, groundY - 10);
      ctx.fill();
    }
    
    const segmentsBehind = 10;
    for (let i = 1; i <= segmentsBehind; i++) {
      const segmentX = xOffset - i * shieldDiameter * scale * 0.9;
      if (segmentX > -100) {
        this.drawTunnelSegment(ctx, segmentX, shieldY, shieldDiameter * scale, i);
      }
    }
    
    const shieldX = xOffset + TunnelSimulation.state.shieldPosition * scale;
    
    this.drawGroutingZone(ctx, shieldX - shieldDiameter * scale * 0.75, shieldY, shieldDiameter * scale);
    
    this.drawShieldMachine(ctx, shieldX, shieldY, shieldDiameter * scale);
    
    this.drawSeepageArrows(ctx, shieldX, shieldY, shieldDiameter * scale);
    
    this.drawSettlementCurve(ctx, groundY, scale, width);
    
    this.drawPressureIndicators(ctx, shieldX, shieldY, shieldDiameter * scale);
    
    ctx.fillStyle = '#e0e0e0';
    ctx.font = '12px Microsoft YaHei';
    
    ctx.fillText('地表', 10, groundY - 25);
    
    ctx.fillStyle = '#64B5F6';
    ctx.fillText(`地下水位: ${this.parameters.groundwaterLevel}m`, 10, waterY + 20);
    
    ctx.fillStyle = '#90CAF9';
    ctx.fillText(`隧道埋深: ${tunnelDepth}m`, width - 100, tunnelCenterY);
    
    ctx.fillStyle = '#4CAF50';
    ctx.fillText(`盾构机`, shieldX + 20, shieldY - shieldDiameter * scale / 2 - 10);
    
    ctx.fillStyle = '#FF5722';
    ctx.fillText(`掌子面`, shieldX + shieldDiameter * scale / 2 + 20, shieldY - 20);
    
    ctx.fillStyle = '#9C27B0';
    ctx.fillText(`注浆填充率: ${this.parameters.groutingFillRate}%`, 10, groundY + 30);
    
    const inflow = this.currentResults?.waterInflowRate || 0;
    if (inflow > 0.001) {
      ctx.fillStyle = inflow > 0.1 ? '#f44336' : '#FF9800';
      ctx.fillText(`涌水: ${(inflow * 1000).toFixed(1)} L/h`, 10, groundY + 50);
    }
  }

  drawTunnelSegment(ctx, x, y, diameter, index) {
    const radius = diameter / 2;
    
    ctx.fillStyle = '#8B4513';
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
    
    ctx.strokeStyle = '#654321';
    ctx.lineWidth = 2;
    for (let i = 0; i < 6; i++) {
      const angle = (i / 6) * Math.PI * 2 - Math.PI / 2;
      ctx.beginPath();
      ctx.moveTo(x + Math.cos(angle) * radius * 0.7, y + Math.sin(angle) * radius * 0.7);
      ctx.lineTo(x + Math.cos(angle) * radius * 0.9, y + Math.sin(angle) * radius * 0.9);
      ctx.stroke();
    }
    
    ctx.fillStyle = 'rgba(255, 255, 255, 0.1)';
    ctx.beginPath();
    ctx.arc(x, y, radius * 0.7, 0, Math.PI * 2);
    ctx.fill();
  }

  drawGroutingZone(ctx, x, y, diameter) {
    const radius = diameter / 2;
    const fillRate = this.parameters.groutingFillRate / 100;
    
    if (fillRate <= 0) return;
    
    const groutThickness = 0.15 * diameter * fillRate;
    const groutRadius = radius + groutThickness;
    
    ctx.fillStyle = `rgba(156, 39, 176, ${0.15 + fillRate * 0.25})`;
    ctx.beginPath();
    ctx.arc(x, y, groutRadius, 0, Math.PI * 2);
    ctx.fill();
    
    ctx.strokeStyle = `rgba(156, 39, 176, ${0.4 + fillRate * 0.4})`;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(x, y, groutRadius, 0, Math.PI * 2);
    ctx.stroke();
    
    ctx.strokeStyle = `rgba(156, 39, 176, ${0.3 + fillRate * 0.3})`;
    ctx.lineWidth = 0.5;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.arc(x, y, groutRadius + groutThickness * 0.5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    
    if (fillRate > 0.5) {
      const particleCount = Math.floor(fillRate * 6);
      for (let i = 0; i < particleCount; i++) {
        const angle = (i / particleCount) * Math.PI * 2 + Math.random() * 0.5;
        const px = x + Math.cos(angle) * (radius + groutThickness * 0.5);
        const py = y + Math.sin(angle) * (radius + groutThickness * 0.5);
        
        ctx.fillStyle = `rgba(156, 39, 176, ${0.5 + Math.random() * 0.3})`;
        ctx.beginPath();
        ctx.arc(px, py, 1.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  drawSeepageArrows(ctx, shieldX, shieldY, diameter) {
    if (!this.currentResults) return;
    
    const { waterInflowRate, isPipingRisk } = this.currentResults;
    if (waterInflowRate <= 0.001) return;
    
    const radius = diameter / 2;
    const arrowCount = isPipingRisk ? 6 : 4;
    const arrowLength = Math.min(40, waterInflowRate * 200 + 15);
    
    for (let i = 0; i < arrowCount; i++) {
      const angle = ((i - arrowCount / 2) / arrowCount) * Math.PI + Math.PI;
      const startX = shieldX + diameter / 2 + Math.cos(angle) * 10;
      const startY = shieldY + Math.sin(angle) * (radius * 0.6);
      const endX = startX + Math.cos(angle) * arrowLength;
      const endY = startY + Math.sin(angle) * arrowLength;
      
      const color = isPipingRisk ? '#f44336' : '#2196F3';
      ctx.strokeStyle = color;
      ctx.fillStyle = color;
      ctx.lineWidth = 2;
      
      ctx.beginPath();
      ctx.moveTo(startX, startY);
      ctx.lineTo(endX, endY);
      ctx.stroke();
      
      const headLen = 6;
      ctx.beginPath();
      ctx.moveTo(endX, endY);
      ctx.lineTo(endX - headLen * Math.cos(angle - Math.PI / 6), 
                endY - headLen * Math.sin(angle - Math.PI / 6));
      ctx.lineTo(endX - headLen * Math.cos(angle + Math.PI / 6), 
                endY - headLen * Math.sin(angle + Math.PI / 6));
      ctx.closePath();
      ctx.fill();
    }
    
    const inflowText = `涌水 ${(waterInflowRate * 1000).toFixed(1)} L/h`;
    ctx.fillStyle = isPipingRisk ? '#f44336' : '#2196F3';
    ctx.font = 'bold 11px Microsoft YaHei';
    ctx.fillText(inflowText, shieldX + diameter / 2 + 30, shieldY + radius + 20);
  }

  drawShieldMachine(ctx, x, y, diameter) {
    const radius = diameter / 2;
    const length = diameter * 1.5;
    
    ctx.fillStyle = '#37474F';
    ctx.fillRect(x - length / 2, y - radius, length, diameter);
    
    ctx.fillStyle = '#546E7A';
    ctx.beginPath();
    ctx.arc(x + length / 2, y, radius, 0, Math.PI * 2);
    ctx.fill();
    
    ctx.strokeStyle = '#78909C';
    ctx.lineWidth = 3;
    const teethCount = 16;
    const rotation = (TunnelSimulation.state.time * this.parameters.cutterSpeed * 6) % (Math.PI * 2);
    
    for (let i = 0; i < teethCount; i++) {
      const angle = (i / teethCount) * Math.PI * 2 + rotation;
      const innerR = radius * 0.6;
      const outerR = radius * 0.95;
      
      ctx.beginPath();
      ctx.moveTo(x + length / 2 + Math.cos(angle) * innerR, y + Math.sin(angle) * innerR);
      ctx.lineTo(x + length / 2 + Math.cos(angle) * outerR, y + Math.sin(angle) * outerR);
      ctx.stroke();
    }
    
    ctx.fillStyle = '#FFC107';
    ctx.beginPath();
    ctx.arc(x + length / 2, y, radius * 0.15, 0, Math.PI * 2);
    ctx.fill();
    
    ctx.fillStyle = '#4CAF50';
    for (let i = 0; i < 3; i++) {
      const segmentX = x - length / 2 + 20 + i * 30;
      ctx.fillRect(segmentX, y - radius + 10, 20, diameter - 20);
    }
    
    if (this.parameters.advanceRate > 0) {
      const particleCount = 5;
      for (let i = 0; i < particleCount; i++) {
        const offset = (TunnelSimulation.state.time * 50 + i * 30) % (length / 2);
        const py = y + (Math.random() - 0.5) * radius * 0.8;
        
        ctx.fillStyle = `rgba(139, 69, 19, ${0.5 - offset / length})`;
        ctx.beginPath();
        ctx.arc(x + length / 2 + offset, py, 3 + Math.random() * 3, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    
    ctx.fillStyle = '#90CAF9';
    ctx.font = 'bold 11px Microsoft YaHei';
    ctx.fillText('盾壳', x - 20, y - radius - 5);
    ctx.fillText('刀盘', x + length / 2 + 10, y - radius - 5);
  }

  drawSettlementCurve(ctx, groundY, scale, width) {
    if (!TunnelSimulation.state.settlement.length) return;
    
    const settlement = TunnelSimulation.state.settlement;
    
    ctx.save();
    ctx.strokeStyle = '#FF5722';
    ctx.lineWidth = 2;
    ctx.setLineDash([5, 5]);
    ctx.beginPath();
    
    const xOffset = width * 0.3;
    const startX = xOffset - 30 * scale;
    
    for (let i = 0; i < settlement.length; i++) {
      const x = startX + settlement[i].x * scale;
      const y = groundY - 5 + Math.max(-50, Math.min(50, settlement[i].settlement * scale));
      
      if (i === 0) {
        ctx.moveTo(x, y);
      } else {
        ctx.lineTo(x, y);
      }
    }
    
    ctx.stroke();
    ctx.setLineDash([]);
    
    ctx.fillStyle = 'rgba(255, 87, 34, 0.1)';
    ctx.beginPath();
    const firstX = startX + settlement[0].x * scale;
    ctx.moveTo(firstX, groundY - 5);
    for (let i = 0; i < settlement.length; i++) {
      const x = startX + settlement[i].x * scale;
      const y = groundY - 5 + Math.max(-50, Math.min(50, settlement[i].settlement * scale));
      ctx.lineTo(x, y);
    }
    const lastX = startX + settlement[settlement.length - 1].x * scale;
    ctx.lineTo(lastX, groundY - 5);
    ctx.closePath();
    ctx.fill();
    
    ctx.restore();
  }

  drawPressureIndicators(ctx, shieldX, shieldY, radius) {
    const facePressure = this.parameters.earthPressure;
    const tunnelDepth = this.parameters.tunnelDepth;
    const soilType = this.parameters.soilType;
    const groundwaterLevel = this.parameters.groundwaterLevel;
    
    const pressures = TunnelSimulation.calculateFacePressureBalance(
      facePressure, tunnelDepth, soilType, groundwaterLevel
    );
    
    const pressureRatio = facePressure / Math.max(1, pressures.optimalPressure);
    
    ctx.save();
    
    const indicatorLength = 60;
    const arrowCount = 8;
    
    for (let i = 0; i < arrowCount; i++) {
      const angle = ((i - arrowCount / 2) / arrowCount) * Math.PI;
      const startX = shieldX + radius / 2 + Math.cos(angle) * 10;
      const startY = shieldY + Math.sin(angle) * (radius * 0.8);
      const endX = startX + Math.cos(angle) * indicatorLength * pressureRatio;
      const endY = startY + Math.sin(angle) * indicatorLength * pressureRatio;
      
      if (pressureRatio > 0.8 && pressureRatio < 1.2) {
        ctx.strokeStyle = '#4CAF50';
        ctx.fillStyle = '#4CAF50';
      } else if (pressureRatio >= 1.2) {
        ctx.strokeStyle = '#f44336';
        ctx.fillStyle = '#f44336';
      } else {
        ctx.strokeStyle = '#FF9800';
        ctx.fillStyle = '#FF9800';
      }
      
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(startX, startY);
      ctx.lineTo(endX, endY);
      ctx.stroke();
      
      const headLen = 8;
      ctx.beginPath();
      ctx.moveTo(endX, endY);
      ctx.lineTo(endX - headLen * Math.cos(angle - Math.PI / 6), 
                endY - headLen * Math.sin(angle - Math.PI / 6));
      ctx.lineTo(endX - headLen * Math.cos(angle + Math.PI / 6), 
                endY - headLen * Math.sin(angle + Math.PI / 6));
      ctx.closePath();
      ctx.fill();
    }
    
    ctx.restore();
  }

  renderSettlementCanvas() {
    const ctx = this.settlementCtx;
    const canvas = this.settlementCanvas;
    const rect = canvas.getBoundingClientRect();
    const width = rect.width;
    const height = rect.height;
    
    ctx.clearRect(0, 0, width, height);
    
    const padding = { left: 60, right: 30, top: 30, bottom: 40 };
    const chartWidth = width - padding.left - padding.right;
    const chartHeight = height - padding.top - padding.bottom;
    
    ctx.strokeStyle = '#37474F';
    ctx.lineWidth = 1;
    ctx.strokeRect(padding.left, padding.top, chartWidth, chartHeight);
    
    ctx.fillStyle = '#90a4ae';
    ctx.font = '11px Microsoft YaHei';
    ctx.fillText('沉降 (mm)', 10, 20);
    ctx.fillText('距离 (m)', width - 60, height - 10);
    
    ctx.strokeStyle = '#263238';
    ctx.lineWidth = 0.5;
    for (let i = 0; i <= 5; i++) {
      const y = padding.top + (chartHeight / 5) * i;
      ctx.beginPath();
      ctx.moveTo(padding.left, y);
      ctx.lineTo(padding.left + chartWidth, y);
      ctx.stroke();
      
      const value = (50 - i * 20).toFixed(0);
      ctx.fillStyle = '#90a4ae';
      ctx.fillText(value, padding.left - 35, y + 4);
    }
    
    for (let i = 0; i <= 6; i++) {
      const x = padding.left + (chartWidth / 6) * i;
      const value = (-30 + i * 12).toFixed(0);
      ctx.fillStyle = '#90a4ae';
      ctx.fillText(value, x - 10, height - 15);
    }
    
    const settlement = TunnelSimulation.state.settlement;
    if (settlement.length === 0) return;
    
    const xScale = chartWidth / 60;
    const yScale = chartHeight / 100;
    
    ctx.strokeStyle = '#FF5722';
    ctx.lineWidth = 2;
    ctx.beginPath();
    
    for (let i = 0; i < settlement.length; i++) {
      const x = padding.left + (settlement[i].x + 30) * xScale;
      const y = padding.top + chartHeight / 2 - settlement[i].settlement * yScale;
      
      if (i === 0) {
        ctx.moveTo(x, y);
      } else {
        ctx.lineTo(x, y);
      }
    }
    ctx.stroke();
    
    ctx.fillStyle = 'rgba(255, 87, 34, 0.2)';
    ctx.beginPath();
    const firstX = padding.left + (settlement[0].x + 30) * xScale;
    ctx.moveTo(firstX, padding.top + chartHeight / 2);
    for (let i = 0; i < settlement.length; i++) {
      const x = padding.left + (settlement[i].x + 30) * xScale;
      const y = padding.top + chartHeight / 2 - settlement[i].settlement * yScale;
      ctx.lineTo(x, y);
    }
    const lastX = padding.left + (settlement[settlement.length - 1].x + 30) * xScale;
    ctx.lineTo(lastX, padding.top + chartHeight / 2);
    ctx.closePath();
    ctx.fill();
    
    const shieldPos = TunnelSimulation.state.shieldPosition;
    const shieldX = padding.left + (shieldPos + 30) * xScale;
    
    ctx.strokeStyle = '#4CAF50';
    ctx.lineWidth = 2;
    ctx.setLineDash([5, 5]);
    ctx.beginPath();
    ctx.moveTo(shieldX, padding.top);
    ctx.lineTo(shieldX, padding.top + chartHeight);
    ctx.stroke();
    ctx.setLineDash([]);
    
    ctx.fillStyle = '#4CAF50';
    ctx.fillText('盾构位置', shieldX - 30, 20);
    
    const maxSettlement = Math.max(...settlement.map(s => Math.abs(s.settlement)));
    const maxIndex = settlement.findIndex(s => Math.abs(s.settlement) === maxSettlement);
    if (maxIndex >= 0) {
      const maxX = padding.left + (settlement[maxIndex].x + 30) * xScale;
      const maxY = padding.top + chartHeight / 2 - settlement[maxIndex].settlement * yScale;
      
      ctx.fillStyle = maxSettlement > 30 ? '#f44336' : '#FF5722';
      ctx.beginPath();
      ctx.arc(maxX, maxY, 5, 0, Math.PI * 2);
      ctx.fill();
      
      ctx.fillText(`最大: ${maxSettlement.toFixed(2)}mm`, maxX + 10, maxY - 5);
    }
  }

  renderPressureCanvas() {
    const ctx = this.pressureCtx;
    const canvas = this.pressureCanvas;
    const rect = canvas.getBoundingClientRect();
    const width = rect.width;
    const height = rect.height;
    
    ctx.clearRect(0, 0, width, height);
    
    const padding = { left: 60, right: 30, top: 20, bottom: 30 };
    const chartWidth = width - padding.left - padding.right;
    const chartHeight = height - padding.top - padding.bottom;
    
    ctx.strokeStyle = '#37474F';
    ctx.lineWidth = 1;
    ctx.strokeRect(padding.left, padding.top, chartWidth, chartHeight);
    
    ctx.fillStyle = '#90a4ae';
    ctx.font = '11px Microsoft YaHei';
    ctx.fillText('土压 (kPa)', 10, 15);
    ctx.fillText('距离 (m)', width - 60, height - 10);
    
    const pressures = TunnelSimulation.getPressureData();
    if (pressures.length === 0) return;
    
    const maxPressure = Math.max(...pressures.map(p => p.pressure), 100);
    const xScale = chartWidth / 60;
    const yScale = chartHeight / maxPressure;
    
    ctx.strokeStyle = '#263238';
    ctx.lineWidth = 0.5;
    for (let i = 0; i <= 5; i++) {
      const y = padding.top + (chartHeight / 5) * i;
      ctx.beginPath();
      ctx.moveTo(padding.left, y);
      ctx.lineTo(padding.left + chartWidth, y);
      ctx.stroke();
      
      const value = (maxPressure - i * maxPressure / 5).toFixed(0);
      ctx.fillStyle = '#90a4ae';
      ctx.fillText(value, padding.left - 35, y + 4);
    }
    
    for (let i = 0; i <= 6; i++) {
      const x = padding.left + (chartWidth / 6) * i;
      const value = (-30 + i * 12).toFixed(0);
      ctx.fillStyle = '#90a4ae';
      ctx.fillText(value, x - 10, height - 10);
    }
    
    const shieldPos = TunnelSimulation.state.shieldPosition;
    const shieldX = padding.left + (shieldPos + 30) * xScale;
    
    const facePressure = this.parameters.earthPressure;
    const barHeight = Math.min(chartHeight * 0.8, facePressure / maxPressure * chartHeight);
    
    const gradient = ctx.createLinearGradient(0, padding.top, 0, padding.top + barHeight);
    if (facePressure > 300) {
      gradient.addColorStop(0, '#f44336');
      gradient.addColorStop(1, '#B71C1C');
    } else if (facePressure > 150) {
      gradient.addColorStop(0, '#FF9800');
      gradient.addColorStop(1, '#E65100');
    } else {
      gradient.addColorStop(0, '#4CAF50');
      gradient.addColorStop(1, '#2E7D32');
    }
    
    ctx.fillStyle = gradient;
    const barWidth = 20;
    ctx.fillRect(shieldX - barWidth / 2, padding.top + chartHeight - barHeight, barWidth, barHeight);
    
    ctx.strokeStyle = '#2196F3';
    ctx.lineWidth = 2;
    ctx.beginPath();
    
    for (let i = 0; i < pressures.length; i++) {
      const x = padding.left + (pressures[i].x + 30) * xScale;
      const y = padding.top + chartHeight - pressures[i].pressure * yScale;
      
      if (i === 0) {
        ctx.moveTo(x, y);
      } else {
        ctx.lineTo(x, y);
      }
    }
    ctx.stroke();
    
    const tunnelDepth = this.parameters.tunnelDepth;
    const soilType = this.parameters.soilType;
    const groundwaterLevel = this.parameters.groundwaterLevel;
    const optimalPressure = TunnelSimulation.calculateFacePressureBalance(
      0, tunnelDepth, soilType, groundwaterLevel
    ).optimalPressure;
    
    const optimalY = padding.top + chartHeight - optimalPressure * yScale;
    ctx.strokeStyle = '#4CAF50';
    ctx.lineWidth = 1;
    ctx.setLineDash([8, 4]);
    ctx.beginPath();
    ctx.moveTo(padding.left, optimalY);
    ctx.lineTo(padding.left + chartWidth, optimalY);
    ctx.stroke();
    ctx.setLineDash([]);
    
    ctx.fillStyle = '#4CAF50';
    ctx.fillText(`最优压力: ${optimalPressure.toFixed(0)}kPa`, padding.left + 10, 15);
    ctx.fillStyle = '#2196F3';
    ctx.fillText(`当前压力: ${facePressure.toFixed(0)}kPa`, padding.left + 150, 15);
    
    if (this.currentResults?.waterInflowRate > 0.001) {
      ctx.fillStyle = this.currentResults.isPipingRisk ? '#f44336' : '#2196F3';
      ctx.fillText(`涌水: ${(this.currentResults.waterInflowRate * 1000).toFixed(1)}L/h`, padding.left + 310, 15);
    }
  }

  async saveParameters() {
    const data = {
      advance_rate: this.parameters.advanceRate,
      earth_pressure: this.parameters.earthPressure,
      torque: this.currentResults?.torque || 0,
      thrust: this.currentResults?.thrust || 0,
      cutter_speed: this.parameters.cutterSpeed,
      max_settlement: this.currentResults?.maxSettlement || 0,
      water_inflow_rate: this.currentResults?.waterInflowRate || 0,
      grouting_fill_rate: this.parameters.groutingFillRate
    };
    
    try {
      const response = await fetch('/api/parameters', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data)
      });
      
      if (response.ok) {
        const result = await response.json();
        this.saveSnapshots(result.id);
      }
    } catch (error) {
      console.error('保存参数失败:', error);
    }
  }

  async saveSnapshots(parameterId) {
    const settlement = TunnelSimulation.state.settlement;
    const stratumState = TunnelSimulation.state.stratumState;
    
    const snapshots = settlement.map((s, i) => ({
      position_x: s.x,
      settlement: s.settlement,
      soil_displacement: stratumState[i]?.displacement || 0,
      pressure_distribution: stratumState[i]?.totalStress || 0
    }));
    
    try {
      const response = await fetch('/api/snapshots', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ parameter_id: parameterId, snapshots })
      });
      
      if (response.ok) {
        const result = await response.json();
        console.log('快照已保存, 最大沉降:', result.max_settlement?.toFixed(2), 'mm');
      }
    } catch (error) {
      console.error('保存快照失败:', error);
    }
  }

  async saveSnapshot() {
    this.saveParameters();
    this.loadHistory();
  }

  async loadLatestData() {
    try {
      const response = await fetch('/api/parameters/latest');
      if (response.ok) {
        const data = await response.json();
        if (data.advance_rate) {
          this.parameters.advanceRate = data.advance_rate;
          this.parameters.earthPressure = data.earth_pressure;
          this.parameters.cutterSpeed = data.cutter_speed || 1.2;
          this.parameters.groutingFillRate = data.grouting_fill_rate || 80;
          
          document.getElementById('advance-rate').value = data.advance_rate;
          document.getElementById('advance-rate-value').textContent = data.advance_rate;
          document.getElementById('earth-pressure').value = data.earth_pressure;
          document.getElementById('earth-pressure-value').textContent = data.earth_pressure;
          document.getElementById('cutter-speed').value = data.cutter_speed || 1.2;
          document.getElementById('cutter-speed-value').textContent = data.cutter_speed || 1.2;
          document.getElementById('grouting-fill-rate').value = data.grouting_fill_rate || 80;
          document.getElementById('grouting-fill-rate-value').textContent = data.grouting_fill_rate || 80;
        }
      }
    } catch (error) {
      console.error('加载最新数据失败:', error);
    }
    
    this.loadHistory();
  }

  async loadHistory() {
    try {
      const response = await fetch('/api/parameters?limit=50');
      if (response.ok) {
        const data = await response.json();
        this.updateHistoryTable(data);
      }
    } catch (error) {
      console.error('加载历史数据失败:', error);
    }
  }

  updateHistoryTable(data) {
    const tbody = document.getElementById('history-body');
    
    if (data.length === 0) {
      tbody.innerHTML = '<tr><td colspan="7" style="text-align:center;color:#999">暂无数据</td></tr>';
      return;
    }
    
    tbody.innerHTML = data.map(item => {
      const maxSettlement = item.max_settlement ? Math.abs(item.max_settlement).toFixed(2) : '-';
      const waterInflow = item.water_inflow_rate ? (item.water_inflow_rate * 1000).toFixed(1) : '0.0';
      const groutingRate = item.grouting_fill_rate || 80;
      
      const settlementClass = item.max_settlement && Math.abs(item.max_settlement) > 30 
        ? 'style="color:#f44336;font-weight:bold"' 
        : item.max_settlement && Math.abs(item.max_settlement) > 15 
          ? 'style="color:#FF9800"' 
          : '';
      
      return `
        <tr>
          <td>${this.formatTime(item.timestamp)}</td>
          <td>${item.advance_rate.toFixed(1)} mm/min</td>
          <td>${item.earth_pressure.toFixed(0)} kPa</td>
          <td>${groutingRate}%</td>
          <td ${settlementClass}>${maxSettlement} mm</td>
          <td>${waterInflow} L/h</td>
          <td><button class="delete-btn" onclick="app.deleteRecord(${item.id})">删除</button></td>
        </tr>
      `;
    }).join('');
  }

  formatTime(timestamp) {
    const date = new Date(timestamp);
    return `${date.getMonth() + 1}/${date.getDate()} ${date.getHours()}:${date.getMinutes().toString().padStart(2, '0')}`;
  }

  async deleteRecord(id) {
    try {
      const response = await fetch(`/api/parameters/${id}`, { method: 'DELETE' });
      if (response.ok) {
        this.loadHistory();
      }
    } catch (error) {
      console.error('删除记录失败:', error);
    }
  }

  async clearData() {
    if (!confirm('确定要清空所有数据吗？')) return;
    
    try {
      const response = await fetch('/api/clear', { method: 'DELETE' });
      if (response.ok) {
        this.resetSimulation();
        this.loadHistory();
      }
    } catch (error) {
      console.error('清空数据失败:', error);
    }
  }
}

let app;
document.addEventListener('DOMContentLoaded', () => {
  app = new TunnelApp();
});
