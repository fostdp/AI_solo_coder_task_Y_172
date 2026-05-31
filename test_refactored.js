const TunnelSimulation = require('./public/simulation.js');

let assertions = [];
let failures = [];

function assert(name, condition, expected, actual, detail) {
  detail = detail || '';
  const passed = condition;
  assertions.push({ name: name, passed: passed, expected: expected, actual: actual, detail: detail });
  if (!passed) {
    failures.push({ name: name, expected: expected, actual: actual, detail: detail });
  }
  console.log((passed ? '[PASS]' : '[FAIL]') + ' ' + name);
  if (!passed) {
    console.log('  期望: ' + expected);
    console.log('  实际: ' + actual);
    if (detail) console.log('  详情: ' + detail);
  }
  return passed;
}

console.log('======================================================');
console.log('  统一地层变形框架 - 重构验证测试');
console.log('======================================================\n');

TunnelSimulation.init();

console.log('--- 测试1: 统一框架初始化状态 ---\n');
assert(
  '地层状态数组已初始化',
  TunnelSimulation.state.stratumState.length > 0,
  '长度>0',
  '长度=' + TunnelSimulation.state.stratumState.length,
  'stratumState是地层状态的核心存储'
);

assert(
  '沉降数组已初始化',
  TunnelSimulation.state.settlement.length > 0,
  '长度>0',
  '长度=' + TunnelSimulation.state.settlement.length,
  'settlement用于沉降槽计算'
);

assert(
  '扰动区数组已初始化',
  TunnelSimulation.state.disturbanceZone.length > 0,
  '长度>0',
  '长度=' + TunnelSimulation.state.disturbanceZone.length,
  'disturbanceZone跟踪扰动演化'
);

assert(
  '间隙状态已初始化',
  TunnelSimulation.state.gapState.dynamicGap > 0,
  'dynamicGap>0',
  'dynamicGap=' + TunnelSimulation.state.gapState.dynamicGap,
  '初始间隙应为盾尾间隙设计值'
);

console.log('\n--- 测试2: 动态间隙计算 ---\n');

const gapTestParams = {
  shieldPosition: 0,
  groutingFillRate: 100,
  groutingPressure: 300,
  soilType: 'clay',
  tunnelDepth: 15
};

const gapState100 = TunnelSimulation.updateDynamicGap(
  gapTestParams.shieldPosition,
  gapTestParams.groutingFillRate,
  gapTestParams.groutingPressure,
  gapTestParams.soilType,
  gapTestParams.tunnelDepth
);

assert(
  '注浆100%: 填充面积>0',
  gapState100.filledArea > 0,
  'filledArea>0',
  'filledArea=' + gapState100.filledArea.toFixed(6),
  '100%注浆应填满间隙'
);

assert(
  '注浆100%: 填充比率=1.0',
  Math.abs(gapState100.filledRatio - 1.0) < 0.001,
  'filledRatio≈1.0',
  'filledRatio=' + gapState100.filledRatio.toFixed(4),
  '100%注浆率对应filledRatio=1'
);

assert(
  '注浆100%: 有效间隙<设计间隙',
  gapState100.effectiveGap < TunnelSimulation.shieldMachine.shieldTailGap,
  'effectiveGap < 0.15',
  'effectiveGap=' + gapState100.effectiveGap.toFixed(6),
  '注浆填充后有效间隙减小'
);

const gapState50 = TunnelSimulation.updateDynamicGap(
  gapTestParams.shieldPosition,
  50,
  gapTestParams.groutingPressure,
  gapTestParams.soilType,
  gapTestParams.tunnelDepth
);

assert(
  '注浆50%比100%: 未填充面积更大',
  gapState50.unfilledArea > gapState100.unfilledArea,
  'unfilledArea(50%) > unfilledArea(100%)',
  '50%=' + gapState50.unfilledArea.toFixed(6) + ', 100%=' + gapState100.unfilledArea.toFixed(6),
  '注浆越少，未填充间隙越大'
);

assert(
  '注浆50%比100%: 间隙体积损失更大',
  gapState50.volumeLossGap > gapState100.volumeLossGap,
  'volumeLoss(50%) > volumeLoss(100%)',
  '50%=' + gapState50.volumeLossGap.toFixed(6) + ', 100%=' + gapState100.volumeLossGap.toFixed(6),
  '注浆越少，体积损失越大'
);

console.log('\n--- 测试3: 扰动区渗透性更新 ---\n');

TunnelSimulation.reset();
TunnelSimulation.updateDisturbanceZone(0, 20, 'clay', 60);

const disturbanceData = TunnelSimulation.getDisturbanceData();
const nearShield = disturbanceData.find(d => Math.abs(d.x) < 3);
const farField = disturbanceData.find(d => Math.abs(d.x - 20) < 3);

assert(
  '近盾区: 扰动度>0',
  nearShield && nearShield.disturbance > 0,
  'disturbance > 0',
  nearShield ? ('disturbance=' + nearShield.disturbance.toFixed(4)) : '未找到数据',
  '盾构附近土体被扰动'
);

assert(
  '近盾区: 渗透性乘数>1',
  nearShield && nearShield.permeabilityMultiplier > 1,
  'permeabilityMultiplier > 1',
  nearShield ? ('multiplier=' + nearShield.permeabilityMultiplier.toFixed(4)) : '未找到数据',
  '扰动导致渗透性增加'
);

assert(
  '远场: 扰动度<近盾区',
  farField && nearShield && farField.disturbance < nearShield.disturbance,
  '远场扰动 < 近盾扰动',
  '远场=' + (farField ? farField.disturbance.toFixed(4) : 'N/A') + ', 近盾=' + (nearShield ? nearShield.disturbance.toFixed(4) : 'N/A'),
  '远离盾构，扰动减小'
);

console.log('\n--- 测试4: 统一沉降计算 ---\n');

const settlementParams = {
  shieldPosition: 0,
  tunnelDepth: 15,
  soilType: 'clay',
  facePressure: 200,
  advanceRate: 20,
  groundwaterLevel: 5,
  groutingFillRate: 80,
  groutingPressure: 300
};

const result80 = TunnelSimulation.calculateUnifiedSettlement(
  settlementParams.shieldPosition,
  settlementParams.tunnelDepth,
  settlementParams.soilType,
  settlementParams.facePressure,
  settlementParams.advanceRate,
  settlementParams.groundwaterLevel,
  settlementParams.groutingFillRate,
  settlementParams.groutingPressure
);

assert(
  '注浆80%: 最大沉降>0',
  result80.maxSettlement > 0,
  'maxSettlement > 0',
  'maxSettlement=' + result80.maxSettlement.toFixed(6),
  '应有沉降产生'
);

assert(
  '注浆80%: 沉降修正系数<1',
  result80.settlementMultiplier < 1,
  'settlementMultiplier < 1',
  'multiplier=' + result80.settlementMultiplier.toFixed(4),
  '注浆补偿应减小沉降'
);

const result100 = TunnelSimulation.calculateUnifiedSettlement(
  settlementParams.shieldPosition,
  settlementParams.tunnelDepth,
  settlementParams.soilType,
  settlementParams.facePressure,
  settlementParams.advanceRate,
  settlementParams.groundwaterLevel,
  100,
  settlementParams.groutingPressure
);

assert(
  '注浆100%比80%: 沉降更小',
  result100.maxSettlement < result80.maxSettlement,
  '沉降(100%) < 沉降(80%)',
  '100%=' + result100.maxSettlement.toFixed(6) + ', 80%=' + result80.maxSettlement.toFixed(6),
  '注浆越多，沉降越小'
);

assert(
  '注浆100%比80%: 沉降修正系数更小',
  result100.settlementMultiplier < result80.settlementMultiplier,
  'multiplier(100%) < multiplier(80%)',
  '100%=' + result100.settlementMultiplier.toFixed(4) + ', 80%=' + result80.settlementMultiplier.toFixed(4),
  '注浆越多，沉降修正越强'
);

console.log('\n--- 测试5: 渗流耦合计算 ---\n');

const seepageResult = TunnelSimulation.calculateSeepageCoupled(
  0, 15, 'clay', 150, 5
);

assert(
  '低土压下: 涌水量>0',
  seepageResult.waterInflowRate > 0,
  'waterInflowRate > 0',
  'inflow=' + seepageResult.waterInflowRate.toFixed(6) + ' L/h',
  '土压不足时地下水涌入'
);

assert(
  '水力梯度>0',
  seepageResult.hydraulicGradient > 0,
  'hydraulicGradient > 0',
  'gradient=' + seepageResult.hydraulicGradient.toFixed(4),
  '存在水头差产生渗流'
);

assert(
  '渗流场数组已生成',
  seepageResult.seepageField && seepageResult.seepageField.length > 0,
  'seepageField长度>0',
  '长度=' + (seepageResult.seepageField ? seepageResult.seepageField.length : 0),
  '每个网格点有渗流数据'
);

console.log('\n--- 测试6: 完整update流程 ---\n');

TunnelSimulation.reset();

const updateParams = {
  advanceRate: 20,
  earthPressure: 200,
  soilType: 'clay',
  tunnelDepth: 15,
  groundwaterLevel: 5,
  cutterSpeed: 1.2,
  groutingFillRate: 80,
  groutingPressure: 300
};

const updateResult = TunnelSimulation.update(updateParams, 60);

assert(
  'update返回推力',
  updateResult.thrust !== undefined,
  'thrust已定义',
  'thrust=' + Math.round(updateResult.thrust),
  '盾构推力计算'
);

assert(
  'update返回扭矩',
  updateResult.torque !== undefined,
  'torque已定义',
  'torque=' + Math.round(updateResult.torque),
  '刀盘扭矩计算'
);

assert(
  'update返回最大沉降',
  updateResult.maxSettlement !== undefined,
  'maxSettlement已定义',
  'maxSettlement=' + updateResult.maxSettlement.toFixed(4),
  '沉降计算结果'
);

assert(
  'update返回间隙状态',
  updateResult.gapState !== undefined,
  'gapState已定义',
  'gapState存在',
  '动态间隙计算结果'
);

assert(
  'update返回体积损失',
  updateResult.volumeLoss !== undefined,
  'volumeLoss已定义',
  'volumeLoss=' + updateResult.volumeLoss.toFixed(4),
  '体积损失率计算'
);

assert(
  'update返回平衡状态',
  updateResult.balanceStatus !== undefined,
  'balanceStatus已定义',
  'status=' + updateResult.balanceStatus,
  '土压平衡状态判断'
);

assert(
  'update返回涌水量',
  updateResult.waterInflowRate !== undefined,
  'waterInflowRate已定义',
  'inflow=' + updateResult.waterInflowRate.toFixed(4),
  '渗流涌水量计算'
);

console.log('\n--- 测试7: 扰动区时间演化 ---\n');

TunnelSimulation.reset();
const before = TunnelSimulation.getDisturbanceData().find(d => Math.abs(d.x) < 3);

TunnelSimulation.update(updateParams, 60);
const after60s = TunnelSimulation.getDisturbanceData().find(d => Math.abs(d.x) < 3);

assert(
  '推进后扰动度增加',
  after60s && (!before || after60s.disturbance > (before ? before.disturbance : 0)),
  '扰动度增加',
  'before=' + (before ? before.disturbance.toFixed(4) : '0') + ', after=' + (after60s ? after60s.disturbance.toFixed(4) : 'N/A'),
  '盾构推进扰动土体'
);

console.log('\n--- 测试8: 数据输出接口 ---\n');

const settlementData = TunnelSimulation.getSettlementData();
const pressureData = TunnelSimulation.getPressureData();
const disturbanceData2 = TunnelSimulation.getDisturbanceData();
const gapState = TunnelSimulation.getGapState();

assert(
  'getSettlementData返回数组',
  Array.isArray(settlementData) && settlementData.length > 0,
  '数组且长度>0',
  '长度=' + settlementData.length,
  '沉降数据输出接口'
);

assert(
  'getPressureData返回数组',
  Array.isArray(pressureData) && pressureData.length > 0,
  '数组且长度>0',
  '长度=' + pressureData.length,
  '压力数据输出接口'
);

assert(
  'getDisturbanceData返回数组',
  Array.isArray(disturbanceData2) && disturbanceData2.length > 0,
  '数组且长度>0',
  '长度=' + disturbanceData2.length,
  '扰动数据输出接口'
);

assert(
  'getGapState返回对象',
  typeof gapState === 'object' && gapState !== null,
  '返回对象',
  '类型=' + typeof gapState,
  '间隙状态输出接口'
);

console.log('\n--- 测试9: 多工况对比 ---\n');

TunnelSimulation.reset();
const paramsLowGrout = Object.assign({}, updateParams, { groutingFillRate: 50 });
const resultLowGrout = TunnelSimulation.update(paramsLowGrout, 60);

TunnelSimulation.reset();
const paramsHighGrout = Object.assign({}, updateParams, { groutingFillRate: 150 });
const resultHighGrout = TunnelSimulation.update(paramsHighGrout, 60);

assert(
  '注浆50%比150%: 沉降更大',
  resultLowGrout.maxSettlement > resultHighGrout.maxSettlement,
  '沉降(50%) > 沉降(150%)',
  '50%=' + resultLowGrout.maxSettlement.toFixed(6) + ', 150%=' + resultHighGrout.maxSettlement.toFixed(6),
  '注浆填充率控制沉降效果'
);

assert(
  '注浆50%比150%: 间隙体积损失更大',
  resultLowGrout.gapState.volumeLossGap > resultHighGrout.gapState.volumeLossGap,
  '体积损失(50%) > 体积损失(150%)',
  '50%=' + resultLowGrout.gapState.volumeLossGap.toFixed(6) + ', 150%=' + resultHighGrout.gapState.volumeLossGap.toFixed(6),
  '注浆越多，间隙体积损失越小'
);

TunnelSimulation.reset();
const paramsLowPressure = Object.assign({}, updateParams, { earthPressure: 100 });
const resultLowPressure = TunnelSimulation.update(paramsLowPressure, 60);

TunnelSimulation.reset();
const paramsHighPressure = Object.assign({}, updateParams, { earthPressure: 400 });
const resultHighPressure = TunnelSimulation.update(paramsHighPressure, 60);

assert(
  '低压比高压: 涌水量更大',
  resultLowPressure.waterInflowRate > resultHighPressure.waterInflowRate,
  '涌水(100kPa) > 涌水(400kPa)',
  '100kPa=' + resultLowPressure.waterInflowRate.toFixed(4) + ', 400kPa=' + resultHighPressure.waterInflowRate.toFixed(4),
  '土压越低，涌水越严重'
);

console.log('\n======================================================');
console.log('  测试结果汇总');
console.log('======================================================\n');

const passed = assertions.filter(function(a) { return a.passed; }).length;
const total = assertions.length;

console.log('总计: ' + total + ' 项断言, 通过: ' + passed + ', 失败: ' + (total - passed) + '\n');

if (failures.length > 0) {
  console.log('失败用例:');
  for (let i = 0; i < failures.length; i++) {
    console.log((i + 1) + '. ' + failures[i].name);
  }
  console.log('');
  process.exit(1);
} else {
  console.log('所有测试通过! ✓\n');
  process.exit(0);
}
