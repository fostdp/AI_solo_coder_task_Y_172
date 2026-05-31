class StratumDeformationFramework {
  constructor() {
    this.soilParameters = {
      sand: {
        name: '砂土',
        cohesion: 5,
        frictionAngle: 35,
        unitWeight: 18,
        elasticModulus: 30,
        poissonRatio: 0.3,
        permeability: 0.001,
        permeabilityRecoveryRate: 0.02,
        maxDisturbanceMultiplier: 3.0,
        shearModulus: 11.5
      },
      clay: {
        name: '黏土',
        cohesion: 25,
        frictionAngle: 20,
        unitWeight: 17,
        elasticModulus: 15,
        poissonRatio: 0.4,
        permeability: 0.00001,
        permeabilityRecoveryRate: 0.005,
        maxDisturbanceMultiplier: 5.0,
        shearModulus: 5.4
      },
      silt: {
        name: '粉土',
        cohesion: 15,
        frictionAngle: 28,
        unitWeight: 17.5,
        elasticModulus: 20,
        poissonRatio: 0.35,
        permeability: 0.0001,
        permeabilityRecoveryRate: 0.01,
        maxDisturbanceMultiplier: 4.0,
        shearModulus: 7.4
      },
      rock: {
        name: '岩石',
        cohesion: 100,
        frictionAngle: 40,
        unitWeight: 25,
        elasticModulus: 100,
        poissonRatio: 0.2,
        permeability: 0.000001,
        permeabilityRecoveryRate: 0.001,
        maxDisturbanceMultiplier: 8.0,
        shearModulus: 41.7
      }
    };

    this.shieldMachine = {
      diameter: 6.28,
      length: 10,
      shieldTailGap: 0.15,
      maxThrust: 30000,
      maxTorque: 5000,
      installedPower: 2000,
      groutingPressureRatio: 1.2
    };

    this.state = {
      distance: 0,
      time: 0,
      shieldPosition: 0,
      gridSize: 100,
      gridExtent: 60,
      stratumState: [],
      settlement: [],
      gapState: {
        dynamicGap: 0.15,
        effectiveGap: 0.15,
        filledVolume: 0,
        unfilledVolume: 0
      },
      disturbanceZone: [],
      maxSettlement: 0,
      waterInflowRate: 0,
      groutingVolume: 0
    };
  }

  init() {
    this.initializeStratumGrid();
    this.initializeDisturbanceZone();
  }

  initializeStratumGrid() {
    const points = this.state.gridSize;
    this.state.stratumState = [];
    this.state.settlement = [];
    
    for (let i = 0; i <= points; i++) {
      const x = -this.state.gridExtent / 2 + (this.state.gridExtent * i / points);
      this.state.stratumState.push({
        x: x,
        totalStress: 0,
        effectiveStress: 0,
        porePressure: 0,
        permeability: 0,
        disturbanceDegree: 0,
        plasticStrain: 0,
        displacement: 0
      });
      this.state.settlement.push({ x: x, settlement: 0 });
    }
  }

  initializeDisturbanceZone() {
    this.state.disturbanceZone = [];
    const D = this.shieldMachine.diameter;
    const R = D / 2;
    
    for (let i = 0; i <= this.state.gridSize; i++) {
      const x = -this.state.gridExtent / 2 + (this.state.gridExtent * i / this.state.gridSize);
      this.state.disturbanceZone.push({
        x: x,
        shearDisturbance: 0,
        stressRelief: 0,
        permeabilityMultiplier: 1.0,
        elapsedTime: 0
      });
    }
  }

  calculateInitialStress(tunnelDepth, soilType, groundwaterLevel) {
    const soil = this.soilParameters[soilType];
    const gamma = soil.unitWeight;
    const gammaSat = gamma + 4;
    const gammaWater = 10;
    const k0 = 1 - Math.sin(soil.frictionAngle * Math.PI / 180);

    for (let i = 0; i < this.state.stratumState.length; i++) {
      const cell = this.state.stratumState[i];
      const depth = tunnelDepth;
      
      let sigmaV = 0;
      if (depth <= groundwaterLevel) {
        sigmaV = gamma * depth;
      } else {
        sigmaV = gamma * groundwaterLevel + (gammaSat - gammaWater) * (depth - groundwaterLevel);
      }
      
      const u = Math.max(0, (depth - groundwaterLevel) * gammaWater);
      
      cell.totalStress = k0 * sigmaV;
      cell.porePressure = u;
      cell.effectiveStress = cell.totalStress - u;
      cell.permeability = soil.permeability;
    }
  }

  updateDynamicGap(shieldPosition, groutingFillRate, groutingPressure, soilType, tunnelDepth) {
    const soil = this.soilParameters[soilType];
    const D = this.shieldMachine.diameter;
    const R = D / 2;
    const tailGap = this.shieldMachine.shieldTailGap;

    const tailGapArea = Math.PI * Math.pow(R + tailGap, 2) - Math.PI * R * R;

    const pressures = this.calculateEarthPressureAtRest(tunnelDepth, soilType, 0);
    const soilPressure = pressures.horizontalPressure;
    const effectiveGroutingPressure = groutingPressure - soilPressure;
    
    const gapConvergence = Math.max(0, -effectiveGroutingPressure / (soil.elasticModulus * 1000)) * tailGap;
    
    const filledRatio = Math.min(1.0, groutingFillRate / 100);
    const filledArea = tailGapArea * filledRatio;
    const unfilledArea = tailGapArea - filledArea;

    const effectiveGapArea = unfilledArea * (1 + gapConvergence / tailGap * 0.5);
    const effectiveGap = Math.sqrt((Math.PI * R * R + effectiveGapArea) / Math.PI) - R;

    const volumeLossGap = effectiveGapArea / (Math.PI * R * R);

    this.state.gapState = {
      dynamicGap: tailGap + gapConvergence,
      effectiveGap: effectiveGap,
      tailGapArea: tailGapArea,
      filledArea: filledArea,
      unfilledArea: unfilledArea,
      effectiveGapArea: effectiveGapArea,
      volumeLossGap: volumeLossGap,
      gapConvergence: gapConvergence,
      filledRatio: filledRatio
    };

    return this.state.gapState;
  }

  updateDisturbanceZone(shieldPosition, advanceRate, soilType, deltaTime) {
    const soil = this.soilParameters[soilType];
    const D = this.shieldMachine.diameter;
    const R = D / 2;
    const disturbanceRadius = R * 2.5;
    const shearZoneRadius = R * 1.2;

    for (let i = 0; i < this.state.disturbanceZone.length; i++) {
      const zone = this.state.disturbanceZone[i];
      const dx = zone.x - shieldPosition;
      const radialDistance = Math.abs(dx);

      if (radialDistance < disturbanceRadius) {
        const shieldPassed = dx < -R;
        
        let shearDisturbance = 0;
        if (radialDistance < shearZoneRadius) {
          shearDisturbance = 1 - radialDistance / shearZoneRadius;
        }

        let stressRelief = 0;
        if (radialDistance < disturbanceRadius) {
          stressRelief = Math.exp(-radialDistance / (R * 0.8));
        }

        const totalDisturbance = Math.min(1.0, shearDisturbance * 0.6 + stressRelief * 0.4);
        
        if (shieldPassed) {
          zone.elapsedTime += deltaTime;
          const recoveryFactor = Math.exp(-soil.permeabilityRecoveryRate * zone.elapsedTime / 60);
          zone.shearDisturbance = shearDisturbance * recoveryFactor;
          zone.stressRelief = stressRelief * recoveryFactor * 0.7;
        } else {
          zone.shearDisturbance = Math.max(zone.shearDisturbance, shearDisturbance);
          zone.stressRelief = Math.max(zone.stressRelief, stressRelief);
          zone.elapsedTime = 0;
        }

        const maxMultiplier = soil.maxDisturbanceMultiplier;
        const currentDisturbance = Math.min(1.0, zone.shearDisturbance * 0.5 + zone.stressRelief * 0.5);
        zone.permeabilityMultiplier = 1 + (maxMultiplier - 1) * currentDisturbance;

        this.state.stratumState[i].disturbanceDegree = currentDisturbance;
        this.state.stratumState[i].permeability = soil.permeability * zone.permeabilityMultiplier;
      } else {
        zone.shearDisturbance *= 0.95;
        zone.stressRelief *= 0.95;
        zone.permeabilityMultiplier = 1.0 + (zone.permeabilityMultiplier - 1.0) * 0.9;
        zone.elapsedTime += deltaTime;
        
        this.state.stratumState[i].disturbanceDegree *= 0.95;
        this.state.stratumState[i].permeability = soil.permeability * zone.permeabilityMultiplier;
      }
    }
  }

  calculateEarthPressureAtRest(depth, soilType, groundwaterLevel) {
    const soil = this.soilParameters[soilType];
    const gamma = soil.unitWeight;
    const gammaSat = gamma + 4;
    const gammaWater = 10;

    let sigmaV = 0;
    if (depth <= groundwaterLevel) {
      sigmaV = gamma * depth;
    } else {
      sigmaV = gamma * groundwaterLevel + (gammaSat - gammaWater) * (depth - groundwaterLevel);
    }

    const k0 = 1 - Math.sin(soil.frictionAngle * Math.PI / 180);
    const u = Math.max(0, (depth - groundwaterLevel) * gammaWater);

    return {
      verticalPressure: sigmaV,
      horizontalPressure: k0 * sigmaV,
      porePressure: u,
      effectiveStress: k0 * sigmaV - u
    };
  }

  calculateFacePressureBalance(facePressure, tunnelDepth, soilType, groundwaterLevel) {
    const pressures = this.calculateEarthPressureAtRest(tunnelDepth, soilType, groundwaterLevel);
    const soil = this.soilParameters[soilType];

    const activePressure = pressures.horizontalPressure *
      Math.pow(Math.tan((45 - soil.frictionAngle / 2) * Math.PI / 180), 2) -
      2 * soil.cohesion * Math.tan((45 - soil.frictionAngle / 2) * Math.PI / 180);

    const passivePressure = pressures.horizontalPressure *
      Math.pow(Math.tan((45 + soil.frictionAngle / 2) * Math.PI / 180), 2) +
      2 * soil.cohesion * Math.tan((45 + soil.frictionAngle / 2) * Math.PI / 180);

    const minPressure = Math.max(activePressure, pressures.porePressure * 0.8);
    const maxPressure = passivePressure * 0.8;
    const optimalPressure = (minPressure + maxPressure) / 2;

    const pressureDifference = facePressure - optimalPressure;
    const pressureRatio = pressureDifference / Math.max(1, optimalPressure);

    const balanceStatus = facePressure < minPressure ? 'underbalanced' :
                         facePressure > maxPressure ? 'overbalanced' : 'balanced';

    const balanceCoefficient = balanceStatus === 'balanced' ? 1.0 :
                              balanceStatus === 'underbalanced' ? Math.max(0, facePressure / minPressure) :
                              Math.max(0, maxPressure / facePressure);

    const faceVolumeLoss = Math.max(0, -pressureRatio) * 0.03 + 
                           Math.max(0, pressureRatio) * 0.005;

    return {
      minPressure: Math.max(0, minPressure),
      maxPressure: maxPressure,
      optimalPressure: optimalPressure,
      pressureDifference: pressureDifference,
      pressureRatio: pressureRatio,
      balanceStatus: balanceStatus,
      balanceCoefficient: balanceCoefficient,
      faceVolumeLoss: faceVolumeLoss,
      porePressure: pressures.porePressure
    };
  }

  calculateSeepageCoupled(shieldPosition, tunnelDepth, soilType, facePressure, groundwaterLevel) {
    const soil = this.soilParameters[soilType];
    const D = this.shieldMachine.diameter;
    const R = D / 2;
    const gammaWater = 10;

    const pressures = this.calculateEarthPressureAtRest(tunnelDepth, soilType, groundwaterLevel);
    const pressureHead = pressures.porePressure / gammaWater;
    const overburdenHead = tunnelDepth;
    const faceHead = facePressure / gammaWater;

    const seepageResults = [];
    let totalInflow = 0;

    for (let i = 0; i < this.state.stratumState.length; i++) {
      const cell = this.state.stratumState[i];
      const dx = cell.x - shieldPosition;
      const radialDistance = Math.abs(dx);

      const permeability = cell.permeability;
      const hydraulicGradient = Math.max(0, (pressureHead + overburdenHead - faceHead) / (R * 2));
      
      const gradientDecay = Math.exp(-radialDistance / (R * 3));
      const localGradient = hydraulicGradient * gradientDecay;
      
      let velocity = 0;
      if (faceHead < pressureHead + overburdenHead) {
        velocity = permeability * localGradient * 3600;
      }

      const cellArea = (this.state.gridExtent / this.state.gridSize) * D * 0.3;
      const cellInflow = velocity * cellArea / 3600;
      totalInflow += cellInflow;

      if (seepageResults[i]) {
        seepageResults[i] = { x: cell.x, velocity: velocity, gradient: localGradient };
      } else {
        seepageResults.push({ x: cell.x, velocity: velocity, gradient: localGradient });
      }

      const effectiveStressChange = -localGradient * gammaWater * 0.1;
      cell.effectiveStress = Math.max(0, cell.effectiveStress + effectiveStressChange);
    }

    const criticalGradient = (soil.unitWeight - gammaWater) / gammaWater;
    const maxGradient = Math.max(...seepageResults.map(s => s.gradient));
    const isPipingRisk = maxGradient > criticalGradient * 0.8;
    const avgHydraulicGradient = seepageResults.reduce((sum, s) => sum + s.gradient, 0) / Math.max(1, seepageResults.length);

    return {
      waterInflowRate: Math.max(0, totalInflow * 3600),
      hydraulicGradient: avgHydraulicGradient,
      maxGradient: maxGradient,
      criticalGradient: criticalGradient,
      isPipingRisk: isPipingRisk,
      seepageField: seepageResults
    };
  }

  calculateUnifiedSettlement(shieldPosition, tunnelDepth, soilType, facePressure,
                              advanceRate, groundwaterLevel, groutingFillRate, groutingPressure) {
    const soil = this.soilParameters[soilType];
    const D = this.shieldMachine.diameter;
    const R = D / 2;

    const pressureBalance = this.calculateFacePressureBalance(
      facePressure, tunnelDepth, soilType, groundwaterLevel
    );

    const gapState = this.updateDynamicGap(
      shieldPosition, groutingFillRate, groutingPressure, soilType, tunnelDepth
    );

    const totalVolumeLoss = 0.01 + pressureBalance.faceVolumeLoss + gapState.volumeLossGap;
    const finalVolumeLoss = Math.max(0.001, totalVolumeLoss);

    const i = tunnelDepth * 0.4 + R * 0.7;
    const maxSettlement = (finalVolumeLoss * Math.PI * R * R) / (Math.sqrt(2 * Math.PI) * i);

    const timeFactor = Math.max(1, this.state.time);
    const settlementTimeFactor = Math.min(1.0, 1 - Math.exp(-timeFactor * 0.1) + 0.5);

    const groutingCompensation = Math.min(1.0, groutingFillRate / 100) * 0.6;
    const settlementMultiplier = 1 - groutingCompensation;

    for (let j = 0; j < this.state.settlement.length; j++) {
      const cell = this.state.stratumState[j];
      const dx = cell.x - shieldPosition;
      const distance = Math.abs(dx);

      let gaussianSettlement = maxSettlement * Math.exp(-(dx * dx) / (2 * i * i));
      gaussianSettlement *= settlementMultiplier;

      let faceEffect = 0;
      if (distance < 3 * D) {
        faceEffect = pressureBalance.pressureDifference * 0.01 *
          (1 - distance / (3 * D)) * Math.exp(-distance * distance / (D * D));
        faceEffect *= (1 - groutingCompensation * 0.4);
      }

      const disturbanceEffect = cell.disturbanceDegree * maxSettlement * 0.1;

      const totalSettlement = (gaussianSettlement + faceEffect + disturbanceEffect) * settlementTimeFactor;
      
      this.state.settlement[j].settlement = totalSettlement;
      cell.displacement = totalSettlement * 0.3 * Math.exp(-Math.abs(dx) / (2 * i));
    }

    this.state.maxSettlement = Math.abs(maxSettlement * settlementTimeFactor * settlementMultiplier);
    this.state.groutingVolume = gapState.filledArea * advanceRate / 1000;

    return {
      maxSettlement: this.state.maxSettlement,
      volumeLoss: finalVolumeLoss,
      gapState: gapState,
      pressureBalance: pressureBalance,
      settlementMultiplier: settlementMultiplier
    };
  }

  calculatePressureDistribution(shieldPosition, tunnelDepth, soilType, facePressure, groundwaterLevel) {
    const D = this.shieldMachine.diameter;
    const R = D / 2;
    const basePressures = this.calculateEarthPressureAtRest(tunnelDepth, soilType, groundwaterLevel);

    const results = [];

    for (let i = 0; i < this.state.stratumState.length; i++) {
      const cell = this.state.stratumState[i];
      const distance = Math.abs(cell.x - shieldPosition);

      let pressure = 0;
      if (distance < 0.5) {
        pressure = facePressure;
      } else if (distance < 3 * D) {
        const effectFactor = Math.exp(-distance / (1.5 * D));
        pressure = basePressures.horizontalPressure + (facePressure - basePressures.horizontalPressure) * effectFactor;
      } else {
        pressure = basePressures.horizontalPressure;
      }

      cell.totalStress = pressure;
      results.push({ x: cell.x, pressure: pressure });
    }

    return results;
  }

  calculateThrustAndTorque(advanceRate, facePressure, soilType, tunnelDepth) {
    const soil = this.soilParameters[soilType];
    const D = this.shieldMachine.diameter;
    const R = D / 2;
    const A = Math.PI * R * R;

    const faceThrust = facePressure * A;
    const frictionCoefficient = 0.15;
    const perimeterFriction = Math.PI * D * this.shieldMachine.length * soil.cohesion * 0.5;
    const totalThrust = faceThrust * 1.2 + perimeterFriction * 0.3;

    const torque = totalThrust * R * 0.1;
    const cutterSpeed = 1.2;
    const power = (torque * cutterSpeed * 2 * Math.PI) / 60;

    return {
      thrust: Math.min(totalThrust, this.shieldMachine.maxThrust),
      torque: Math.min(torque, this.shieldMachine.maxTorque),
      power: Math.min(power, this.shieldMachine.installedPower)
    };
  }

  calculateEfficiency(advanceRate, balanceCoefficient, facePressure,
                      tunnelDepth, soilType, groundwaterLevel, groutingFillRate) {
    const pressures = this.calculateFacePressureBalance(
      0, tunnelDepth, soilType, groundwaterLevel
    );

    const advanceEfficiency = Math.min(1, advanceRate / 5) * 100;
    const balanceEfficiency = balanceCoefficient * 100;
    
    let pressureEfficiency = 100 - Math.abs(facePressure - pressures.optimalPressure) /
                                Math.max(1, pressures.optimalPressure) * 100;
    pressureEfficiency = Math.max(0, Math.min(100, pressureEfficiency));

    const groutingEfficiency = Math.min(100, groutingFillRate);

    const efficiency = advanceEfficiency * 0.3 +
                       balanceEfficiency * 0.25 +
                       pressureEfficiency * 0.25 +
                       groutingEfficiency * 0.2;

    return Math.round(efficiency);
  }

  update(parameters, deltaTime) {
    const {
      advanceRate,
      earthPressure,
      soilType,
      tunnelDepth,
      groundwaterLevel,
      cutterSpeed,
      groutingFillRate,
      groutingPressure
    } = parameters;

    const fillRate = groutingFillRate !== undefined ? groutingFillRate : 80;
    const gPressure = groutingPressure !== undefined ? groutingPressure : earthPressure * 1.2;

    this.state.time += deltaTime;
    this.state.distance += (advanceRate / 1000) * (deltaTime / 60);
    this.state.shieldPosition = this.state.distance;

    this.calculateInitialStress(tunnelDepth, soilType, groundwaterLevel);

    this.updateDisturbanceZone(
      this.state.shieldPosition,
      advanceRate,
      soilType,
      deltaTime
    );

    const settlementResult = this.calculateUnifiedSettlement(
      this.state.shieldPosition,
      tunnelDepth,
      soilType,
      earthPressure,
      advanceRate,
      groundwaterLevel,
      fillRate,
      gPressure
    );

    const seepageResult = this.calculateSeepageCoupled(
      this.state.shieldPosition,
      tunnelDepth,
      soilType,
      earthPressure,
      groundwaterLevel
    );

    this.state.waterInflowRate = seepageResult.waterInflowRate;

    this.calculatePressureDistribution(
      this.state.shieldPosition,
      tunnelDepth,
      soilType,
      earthPressure,
      groundwaterLevel
    );

    const forces = this.calculateThrustAndTorque(
      advanceRate,
      earthPressure,
      soilType,
      tunnelDepth
    );

    const efficiency = this.calculateEfficiency(
      advanceRate,
      settlementResult.pressureBalance.balanceCoefficient,
      earthPressure,
      tunnelDepth,
      soilType,
      groundwaterLevel,
      fillRate
    );

    return {
      ...forces,
      balanceCoefficient: settlementResult.pressureBalance.balanceCoefficient,
      balanceStatus: settlementResult.pressureBalance.balanceStatus,
      efficiency: efficiency,
      maxSettlement: settlementResult.maxSettlement,
      distance: this.state.distance,
      waterInflowRate: this.state.waterInflowRate,
      hydraulicGradient: seepageResult.hydraulicGradient,
      maxGradient: seepageResult.maxGradient,
      criticalGradient: seepageResult.criticalGradient,
      isPipingRisk: seepageResult.isPipingRisk,
      groutingVolume: this.state.groutingVolume,
      gapState: settlementResult.gapState,
      volumeLoss: settlementResult.volumeLoss,
      settlementMultiplier: settlementResult.settlementMultiplier
    };
  }

  reset() {
    this.state.distance = 0;
    this.state.time = 0;
    this.state.shieldPosition = 0;
    this.state.maxSettlement = 0;
    this.state.waterInflowRate = 0;
    this.state.groutingVolume = 0;
    this.state.gapState = {
      dynamicGap: 0.15,
      effectiveGap: 0.15,
      filledVolume: 0,
      unfilledVolume: 0
    };
    this.initializeStratumGrid();
    this.initializeDisturbanceZone();
  }

  getSettlementData() {
    return this.state.settlement.map(s => ({
      x: s.x,
      settlement: s.settlement
    }));
  }

  getPressureData() {
    return this.state.stratumState.map(s => ({
      x: s.x,
      pressure: s.totalStress
    }));
  }

  getDisturbanceData() {
    return this.state.disturbanceZone.map(z => ({
      x: z.x,
      disturbance: Math.min(1, z.shearDisturbance + z.stressRelief),
      permeabilityMultiplier: z.permeabilityMultiplier
    }));
  }

  getGapState() {
    return { ...this.state.gapState };
  }
}

const TunnelSimulation = new StratumDeformationFramework();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = TunnelSimulation;
}

if (typeof window !== 'undefined') {
  window.TunnelSimulation = TunnelSimulation;
  window.StratumDeformationFramework = StratumDeformationFramework;
}
