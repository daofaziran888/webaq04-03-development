// @ts-nocheck
/**
 * 跨模块数据流 — 关键链路断言测试
 *
 * 覆盖光缆巡检领域服务的：
 * 1. 领域校验（18个 producer 必填字段、状态流转）
 * 2. 跨模块数据流（11条 consumer/transformer 链路）
 * 3. 阈值与边界值行为
 */

import { describe, expect, it } from 'vitest'

// Helper: create a mock EntryRow
function makeRow(overrides: Record<string, string | number | boolean> = {}) {
  return {
    id: 1,
    status: '已确认',
    pending: false,
    abnormal: false,
    ...overrides as Record<string, string | number | boolean>,
  }
}

// ============================================================
// Domain validation tests (18 modules)
// ============================================================

describe('领域服务校验 — 18个模块', () => {
  it('segment — 区段编号/起点/终点不能为空', async () => {
    const mod = await import('@/domain/segment')
    expect(mod.validate({})).toContain('区段编号')
    expect(mod.validate({})).toContain('起点位置')
    expect(mod.validate({})).toContain('终点位置')
    expect(mod.validate({ '区段编号': 'SEGM-01', '起点位置': 'A', '终点位置': 'B' })).toEqual([])
  })

  it('pole — 杆塔编号/类型/坐标不能为空', async () => {
    const mod = await import('@/domain/pole')
    expect(mod.validate({})).toContain('杆塔编号')
    expect(mod.validate({})).toContain('杆塔类型')
    expect(mod.validate({})).toContain('经纬坐标')
    expect(mod.validate({ '杆塔编号': 'P-1', '杆塔类型': '角钢塔', '经纬坐标': '114.2E,30.5N' })).toEqual([])
  })

  it('ot — 区段编号/波长/衰减值不能为空', async () => {
    const mod = await import('@/domain/ot')
    expect(mod.validate({})).toContain('区段编号')
    expect(mod.validate({})).toContain('测试波长')
    expect(mod.validate({})).toContain('衰减值')
    expect(mod.validate({ '区段编号': 'S1', '测试波长': '1550nm', '衰减值': '0.3' })).toEqual([])
  })

  it('splice — 接头编号/位置/熔接损耗不能为空', async () => {
    const mod = await import('@/domain/splice')
    expect(mod.validate({})).toContain('接头编号')
    expect(mod.validate({})).toContain('接头位置')
    expect(mod.validate({})).toContain('熔接损耗')
    expect(mod.validate({ '接头编号': 'SPLI-001', '接头位置': 'K10+100', '熔接损耗': '0.2' })).toEqual([])
  })

  it('route — 原路径/新路径/变更原因不能为空', async () => {
    const mod = await import('@/domain/route')
    expect(mod.validate({})).toContain('原路径')
    expect(mod.validate({})).toContain('新路径')
    expect(mod.validate({})).toContain('变更原因')
    expect(mod.validate({ '原路径': 'K0-K10', '新路径': 'K0-K12', '变更原因': '规划改造' })).toEqual([])
  })

  it('fault — 区段编号/断点距离/发现时间不能为空', async () => {
    const mod = await import('@/domain/fault')
    expect(mod.validate({})).toContain('区段编号')
    expect(mod.validate({})).toContain('断点距离')
    expect(mod.validate({})).toContain('发现时间')
    expect(mod.validate({ '区段编号': 'S1', '断点距离': '12km', '发现时间': '2026-09-01' })).toEqual([])
  })

  it('recover — 故障编号/抢修方案/恢复时间不能为空', async () => {
    const mod = await import('@/domain/recover')
    expect(mod.validate({})).toContain('故障编号')
    expect(mod.validate({})).toContain('抢修方案')
    expect(mod.validate({})).toContain('恢复时间')
    expect(mod.validate({ '故障编号': 'F1', '抢修方案': '熔接', '恢复时间': '2026-09-05' })).toEqual([])
  })

  it('margin — 区段编号/备缆长度/盘留位置不能为空', async () => {
    const mod = await import('@/domain/margin')
    expect(mod.validate({})).toContain('区段编号')
    expect(mod.validate({})).toContain('备缆长度')
    expect(mod.validate({})).toContain('盘留位置')
    expect(mod.validate({ '区段编号': 'S1', '备缆长度': '80m', '盘留位置': 'K12+300' })).toEqual([])
  })

  it('device — 仪器编号/型号/校准日期不能为空', async () => {
    const mod = await import('@/domain/device')
    expect(mod.validate({})).toContain('仪器编号')
    expect(mod.validate({})).toContain('仪器型号')
    expect(mod.validate({})).toContain('校准日期')
    expect(mod.validate({ '仪器编号': 'D1', '仪器型号': 'OTDR-5000', '校准日期': '2026-06-01' })).toEqual([])
  })

  it('photo — 照片编号/拍摄对象/杆塔编号不能为空', async () => {
    const mod = await import('@/domain/photo')
    expect(mod.validate({})).toContain('照片编号')
    expect(mod.validate({})).toContain('拍摄对象')
    expect(mod.validate({})).toContain('杆塔编号')
    expect(mod.validate({ '照片编号': 'P1', '拍摄对象': '杆塔基础', '杆塔编号': 'POLE-1' })).toEqual([])
  })

  it('colony — 区段编号/鸟粪等级/防护措施不能为空', async () => {
    const mod = await import('@/domain/colony')
    expect(mod.validate({})).toContain('区段编号')
    expect(mod.validate({})).toContain('鸟粪等级')
    expect(mod.validate({})).toContain('防护措施')
    expect(mod.validate({ '区段编号': 'S1', '鸟粪等级': '3', '防护措施': '驱鸟器' })).toEqual([])
  })

  it('posted — 标桩编号/类型/位置不能为空', async () => {
    const mod = await import('@/domain/posted')
    expect(mod.validate({})).toContain('标桩编号')
    expect(mod.validate({})).toContain('标桩类型')
    expect(mod.validate({})).toContain('位置描述')
    expect(mod.validate({ '标桩编号': 'P1', '标桩类型': '警示桩', '位置描述': 'K5+500' })).toEqual([])
  })

  it('contract — 合同号/范围/服务商不能为空', async () => {
    const mod = await import('@/domain/contract')
    expect(mod.validate({})).toContain('合同文档号')
    expect(mod.validate({})).toContain('巡线范围')
    expect(mod.validate({})).toContain('服务商名')
    expect(mod.validate({ '合同文档号': 'C1', '巡线范围': 'K0-K50', '服务商名': 'A公司' })).toEqual([])
  })

  it('plan — 区段编号/计划日期/巡线人员不能为空', async () => {
    const mod = await import('@/domain/plan')
    expect(mod.validate({})).toContain('区段编号')
    expect(mod.validate({})).toContain('计划日期')
    expect(mod.validate({})).toContain('巡线人员')
    expect(mod.validate({ '区段编号': 'S1', '计划日期': '2026-12-10', '巡线人员': '李四' })).toEqual([])
  })

  it('report — 巡线日期/区段编号/发现问题不能为空', async () => {
    const mod = await import('@/domain/report')
    expect(mod.validate({})).toContain('巡线日期')
    expect(mod.validate({})).toContain('区段编号')
    expect(mod.validate({})).toContain('发现问题')
    expect(mod.validate({ '巡线日期': '2026-12-10', '区段编号': 'S1', '发现问题': '无' })).toEqual([])
  })

  it('archive — 档案编号/归档日期/档案类型不能为空', async () => {
    const mod = await import('@/domain/archive')
    expect(mod.validate({})).toContain('档案编号')
    expect(mod.validate({})).toContain('归档日期')
    expect(mod.validate({})).toContain('档案类型')
    expect(mod.validate({ '档案编号': 'A1', '归档日期': '2026-12-10', '档案类型': '巡线报告' })).toEqual([])
  })

  it('stats — 统计月份/里程/故障次数不能为空', async () => {
    const mod = await import('@/domain/stats')
    expect(mod.validate({})).toContain('统计月份')
    expect(mod.validate({})).toContain('巡线里程')
    expect(mod.validate({})).toContain('故障次数')
    expect(mod.validate({ '统计月份': '2026-12', '巡线里程': '120', '故障次数': '3' })).toEqual([])
  })

  it('handover — 交出人员/接手人员/交接区段不能为空', async () => {
    const mod = await import('@/domain/handover')
    expect(mod.validate({})).toContain('交出人员')
    expect(mod.validate({})).toContain('接手人员')
    expect(mod.validate({})).toContain('交接区段')
    expect(mod.validate({ '交出人员': '张', '接手人员': '李', '交接区段': 'S1' })).toEqual([])
  })
})

// ============================================================
// Cross-module data flow tests
// ============================================================

describe('跨模块数据流 — 11条消费者/转换器链路', () => {
  // 1. 杆塔归属区段
  describe('区段 → 杆塔归属 (linkPolesToSegments)', () => {
    it('前缀匹配时 sameNumberFragment 为 true', async () => {
      const { linkPolesToSegments } = await import('@/domain/cross-module')
      const segments = [makeRow({ 区段编号: 'SEGM-0001' })]
      const poles = [makeRow({ 杆塔编号: 'SEGM-POLE-A' })]
      const links = linkPolesToSegments(segments, poles)
      expect(links).toHaveLength(1)
      expect(links[0].sameNumberFragment).toBe(true)
      expect(links[0].segmentId).toBe('SEGM-0001')
    })

    it('无关联前缀时返回所有交叉乘积', async () => {
      const { linkPolesToSegments } = await import('@/domain/cross-module')
      const segments = [makeRow({ 区段编号: 'SEGM-0001' }), makeRow({ 区段编号: 'SEGM-0002' })]
      const poles = [makeRow({ 杆塔编号: 'POLE-0001' })]
      const links = linkPolesToSegments(segments, poles)
      expect(links).toHaveLength(2)
    })
  })

  // 2. 衰减异常触发故障
  describe('光时域测试 → 故障定位 (scanOTForFaults)', () => {
    it('衰减值 > 0.35 触发故障', async () => {
      const { scanOTForFaults } = await import('@/domain/cross-module')
      const rows = [makeRow({ 区段编号: 'SEGM-01', '衰减值': '0.40' })]
      const results = scanOTForFaults(rows)
      expect(results[0].triggered).toBe(true)
      expect(results[0].faultReason).toContain('超过阈值')
    })

    it('衰减值 = 0.35 不触发（严格大于）', async () => {
      const { scanOTForFaults } = await import('@/domain/cross-module')
      const rows = [makeRow({ 区段编号: 'SEGM-01', '衰减值': '0.35' })]
      const results = scanOTForFaults(rows)
      expect(results[0].triggered).toBe(false)
    })

    it('衰减值 < 0.35 不触发', async () => {
      const { scanOTForFaults } = await import('@/domain/cross-module')
      const rows = [makeRow({ 区段编号: 'SEGM-01', '衰减值': '0.25' })]
      const results = scanOTForFaults(rows)
      expect(results[0].triggered).toBe(false)
    })

    it('非数字衰减值解析为 0 不触发', async () => {
      const { scanOTForFaults } = await import('@/domain/cross-module')
      const rows = [makeRow({ 区段编号: 'SEGM-01', '衰减值': 'abc' })]
      const results = scanOTForFaults(rows)
      expect(results[0].triggered).toBe(false)
      expect(results[0].attenuation).toBe(0)
    })
  })

  // 3. 故障-抢修链
  describe('故障 → 抢修 (chainFaultToRecover)', () => {
    it('已确认抢修清除故障', async () => {
      const { chainFaultToRecover } = await import('@/domain/cross-module')
      const faults = [makeRow({ 区段编号: 'F-1' })]
      const recovers = [makeRow({ 故障编号: 'F-1', '抢修方案': '熔接修复', status: '已确认' })]
      const results = chainFaultToRecover(faults, recovers)
      expect(results[0].recoverExists).toBe(true)
      expect(results[0].faultCleared).toBe(true)
    })

    it('草稿状态抢修不算清除', async () => {
      const { chainFaultToRecover } = await import('@/domain/cross-module')
      const faults = [makeRow({ 区段编号: 'F-1' })]
      const recovers = [makeRow({ 故障编号: 'F-1', '抢修方案': '熔接修复', status: '草稿' })]
      const results = chainFaultToRecover(faults, recovers)
      expect(results[0].recoverExists).toBe(true)
      expect(results[0].faultCleared).toBe(false)
    })

    it('无抢修记录时 exist=false, cleared=false', async () => {
      const { chainFaultToRecover } = await import('@/domain/cross-module')
      const faults = [makeRow({ 区段编号: 'F-1' })]
      const results = chainFaultToRecover(faults, [])
      expect(results[0].recoverExists).toBe(false)
      expect(results[0].faultCleared).toBe(false)
    })
  })

  // 4. 接头熔接损耗
  describe('接头 → 区段衰减 (aggregateSpliceLossBySegment)', () => {
    it('SPLI编号映射SEGM编号', async () => {
      const { aggregateSpliceLossBySegment } = await import('@/domain/cross-module')
      const rows = [makeRow({ '接头编号': 'SPLI-0001', '熔接损耗': '0.25' })]
      const results = aggregateSpliceLossBySegment(rows)
      expect(results[0].segmentId).toBe('SEGM-0001')
    })

    it('非数字熔接损耗解析为 0', async () => {
      const { aggregateSpliceLossBySegment } = await import('@/domain/cross-module')
      const rows = [makeRow({ '接头编号': 'SPLI-0002', '熔接损耗': 'abc' })]
      const results = aggregateSpliceLossBySegment(rows)
      expect(results[0].spliceLoss).toBe(0)
    })
  })

  // 5. 路径变更影响评估
  describe('路径变更 → 区段/杆塔 (assessRouteImpact)', () => {
    it('变更原因含 抢修 → high', async () => {
      const { assessRouteImpact } = await import('@/domain/cross-module')
      const routes = [makeRow({ '原路径': 'K0-K10', '新路径': 'K0-K12', '变更原因': '抢修紧急变更' })]
      const results = assessRouteImpact(routes, [], [])
      expect(results[0].impactLevel).toBe('high')
    })

    it('变更原因含 规划 → medium', async () => {
      const { assessRouteImpact } = await import('@/domain/cross-module')
      const routes = [makeRow({ '原路径': 'K0-K10', '新路径': 'K0-K12', '变更原因': '规划改造' })]
      const results = assessRouteImpact(routes, [], [])
      expect(results[0].impactLevel).toBe('medium')
    })

    it('其他原因 → low', async () => {
      const { assessRouteImpact } = await import('@/domain/cross-module')
      const routes = [makeRow({ '原路径': 'K0-K10', '新路径': 'K0-K12', '变更原因': '日常调整' })]
      const results = assessRouteImpact(routes, [], [])
      expect(results[0].impactLevel).toBe('low')
    })
  })

  // 6. 余量-路径规划
  describe('余量 → 路径规划 (evaluateMarginForRouting)', () => {
    it('备缆长度 >= 50m 支持变更', async () => {
      const { evaluateMarginForRouting } = await import('@/domain/cross-module')
      const rows = [makeRow({ '区段编号': 'S1', '备缆长度': '80' })]
      const results = evaluateMarginForRouting(rows)
      expect(results[0].canSupportReroute).toBe(true)
    })

    it('备缆长度 < 50m 不支持变更', async () => {
      const { evaluateMarginForRouting } = await import('@/domain/cross-module')
      const rows = [makeRow({ '区段编号': 'S1', '备缆长度': '30' })]
      const results = evaluateMarginForRouting(rows)
      expect(results[0].canSupportReroute).toBe(false)
    })

    it('备缆长度 = 50m 支持变更', async () => {
      const { evaluateMarginForRouting } = await import('@/domain/cross-module')
      const rows = [makeRow({ '区段编号': 'S1', '备缆长度': '50' })]
      const results = evaluateMarginForRouting(rows)
      expect(results[0].canSupportReroute).toBe(true)
    })
  })

  // 7. 巡线计划-报告
  describe('巡线安排 → 报告 (syncPlanToReport)', () => {
    it('区段+日期完全匹配时 hasReport=true', async () => {
      const { syncPlanToReport } = await import('@/domain/cross-module')
      const plans = [makeRow({ '区段编号': 'S1', '计划日期': '2026-12-10' })]
      const reports = [makeRow({ '区段编号': 'S1', '巡线日期': '2026-12-10', '发现问题': '无' })]
      const results = syncPlanToReport(plans, reports)
      expect(results[0].hasReport).toBe(true)
    })

    it('无匹配报告时 hasReport=false', async () => {
      const { syncPlanToReport } = await import('@/domain/cross-module')
      const plans = [makeRow({ '区段编号': 'S1', '计划日期': '2026-12-10' })]
      const results = syncPlanToReport(plans, [])
      expect(results[0].hasReport).toBe(false)
    })
  })

  // 8. 报告问题触发
  describe('巡线报告 → 故障/接头触发 (analyzeReportTriggers)', () => {
    it('发现问题含 断缆 → triggersFault=true', async () => {
      const { analyzeReportTriggers } = await import('@/domain/cross-module')
      const rows = [makeRow({ '发现问题': '发现光缆断缆' })]
      const results = analyzeReportTriggers(rows)
      expect(results[0].triggersFault).toBe(true)
    })

    it('发现问题含 接头 → triggersSpliceReview=true', async () => {
      const { analyzeReportTriggers } = await import('@/domain/cross-module')
      const rows = [makeRow({ '发现问题': '接头盒松动' })]
      const results = analyzeReportTriggers(rows)
      expect(results[0].triggersSpliceReview).toBe(true)
    })

    it('同时含 断缆 和 接头 → 两个都触发', async () => {
      const { analyzeReportTriggers } = await import('@/domain/cross-module')
      const rows = [makeRow({ '发现问题': '断缆且接头损坏' })]
      const results = analyzeReportTriggers(rows)
      expect(results[0].triggersFault).toBe(true)
      expect(results[0].triggersSpliceReview).toBe(true)
    })

    it('普通问题不触发任何项', async () => {
      const { analyzeReportTriggers } = await import('@/domain/cross-module')
      const rows = [makeRow({ '发现问题': '光缆外皮轻微磨损' })]
      const results = analyzeReportTriggers(rows)
      expect(results[0].triggersFault).toBe(false)
      expect(results[0].triggersSpliceReview).toBe(false)
    })
  })

  // 9. 鸟害-路径建议
  describe('鸟害 → 路径建议 (suggestRouteFromColony)', () => {
    it('鸟粪等级 >= 3 且防护不足 → suggestReroute=true', async () => {
      const { suggestRouteFromColony } = await import('@/domain/cross-module')
      const rows = [makeRow({ '鸟粪等级': '4', '防护措施': '普通驱鸟器' })]
      const results = suggestRouteFromColony(rows)
      expect(results[0].suggestReroute).toBe(true)
    })

    it('鸟粪等级 >= 3 但含全封闭防护 → suggestReroute=false', async () => {
      const { suggestRouteFromColony } = await import('@/domain/cross-module')
      const rows = [makeRow({ '鸟粪等级': '4', '防护措施': '全封闭防护罩' })]
      const results = suggestRouteFromColony(rows)
      expect(results[0].suggestReroute).toBe(false)
    })

    it('鸟粪等级 < 3 → suggestReroute=false', async () => {
      const { suggestRouteFromColony } = await import('@/domain/cross-module')
      const rows = [makeRow({ '鸟粪等级': '2', '防护措施': '无' })]
      const results = suggestRouteFromColony(rows)
      expect(results[0].suggestReroute).toBe(false)
    })
  })

  // 10. 仪器校准
  describe('仪器 → 校准检测 (checkDeviceCalibration)', () => {
    it('校准日期超过365天 → expired=true', async () => {
      const { checkDeviceCalibration } = await import('@/domain/cross-module')
      const rows = [makeRow({ '仪器编号': 'DEVI-01', '校准日期': '2024-06-01' })]
      const results = checkDeviceCalibration(rows)
      expect(results[0].expired).toBe(true)
      expect(results[0].affectOT).toBe(true)
    })

    it('校准日期近 → expired=false', async () => {
      const { checkDeviceCalibration } = await import('@/domain/cross-module')
      // use a future/near date
      const rows = [makeRow({ '仪器编号': 'DEVI-01', '校准日期': '2026-11-01' })]
      const results = checkDeviceCalibration(rows)
      expect(results[0].expired).toBe(false)
    })

    it('无效日期解析 → daysSinceCalibration=0', async () => {
      const { checkDeviceCalibration } = await import('@/domain/cross-module')
      const rows = [makeRow({ '仪器编号': 'DEVI-01', '校准日期': 'invalid-date' })]
      const results = checkDeviceCalibration(rows)
      expect(results[0].daysSinceCalibration).toBe(0)
      expect(results[0].expired).toBe(false)
    })
  })

  // 11. 标识标记关联
  describe('标识标记 → 杆塔/区段 (linkPostedToPoleAndSegment)', () => {
    it('位置描述包含杆塔编号 → linkedPoles 非空', async () => {
      const { linkPostedToPoleAndSegment } = await import('@/domain/cross-module')
      const posted = [makeRow({ '标桩编号': 'P-01', '位置描述': 'POLE-0001附近' })]
      const poles = [makeRow({ '杆塔编号': 'POLE-0001' })]
      const results = linkPostedToPoleAndSegment(posted, poles, [])
      expect(results[0].linkedPoles).toContain('POLE-0001')
    })

    it('位置描述不包含任何编号 → 关联为空', async () => {
      const { linkPostedToPoleAndSegment } = await import('@/domain/cross-module')
      const posted = [makeRow({ '标桩编号': 'P-01', '位置描述': '某处' })]
      const results = linkPostedToPoleAndSegment(posted, [], [])
      expect(results[0].linkedPoles).toHaveLength(0)
      expect(results[0].linkedSegments).toHaveLength(0)
    })
  })
})

// ============================================================
// Action target tests
// ============================================================

describe('状态流转 — actionTarget', () => {
  it('segment 登记区段 → 已确认', async () => {
    const mod = await import('@/domain/segment')
    expect(mod.actionTarget('登记区段')).toBe('已确认')
  })

  it('segment 提交确认 → 待确认', async () => {
    const mod = await import('@/domain/segment')
    expect(mod.actionTarget('提交确认')).toBe('待确认')
  })

  it('segment 撤回记录 → 已撤回', async () => {
    const mod = await import('@/domain/segment')
    expect(mod.actionTarget('撤回记录')).toBe('已撤回')
  })

  it('未定义动作返回 undefined', async () => {
    const mod = await import('@/domain/segment')
    expect(mod.actionTarget('不存在动作')).toBeUndefined()
  })
})

// ============================================================
// buildCrossModuleDashboard integration test
// ============================================================

describe('全量聚合 — buildCrossModuleDashboard', () => {
  it('返回的 dashboard 包含所有链路字段', async () => {
    const { buildCrossModuleDashboard } = await import('@/domain/cross-module')
    const dashboard = buildCrossModuleDashboard()
    expect(dashboard).toHaveProperty('poleSegmentLinks')
    expect(dashboard).toHaveProperty('otFaultTriggers')
    expect(dashboard).toHaveProperty('faultRecoverChains')
    expect(dashboard).toHaveProperty('spliceAttenuationLinks')
    expect(dashboard).toHaveProperty('routeImpacts')
    expect(dashboard).toHaveProperty('marginRouteAdvices')
    expect(dashboard).toHaveProperty('planReportLinks')
    expect(dashboard).toHaveProperty('reportTriggers')
    expect(dashboard).toHaveProperty('colonyRouteSuggestions')
    expect(dashboard).toHaveProperty('deviceCalibrationChecks')
    expect(dashboard).toHaveProperty('postedPoleSegmentLinks')
  })

  it('seed 数据存在时有实际链路数据', async () => {
    const { buildCrossModuleDashboard } = await import('@/domain/cross-module')
    const dashboard = buildCrossModuleDashboard()
    // With seed data, we should have some data
    expect(dashboard.poleSegmentLinks.length).toBeGreaterThan(0)
    expect(dashboard.otFaultTriggers.length).toBeGreaterThan(0)
  })
})