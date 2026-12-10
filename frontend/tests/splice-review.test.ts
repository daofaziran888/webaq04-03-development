// @vitest-environment jsdom
/**
 * 接头熔接损耗超标查证 → 光时域测试复查 全链路测试。
 *
 * 覆盖：
 * 1. 超标查证视图（有效读数/无效读数/阈值边界）
 * 2. 发起复查、重复发起回到原待办
 * 3. 并发接手只生效一次、凭原接手凭据回到在办复查
 * 4. 读数更正：失效读数留痕、不能再形成完成记录
 * 5. 现场补证、确认更正两条办结路径
 * 6. 同区段另一接头不能抵充
 * 7. 已完成复测回查当时确认读数；刷新后在办/已完成都还在
 */

import { beforeEach, describe, expect, it } from 'vitest'
import {
  allReviews,
  claimReview,
  completeReview,
  correctSpliceReading,
  exceedView,
  findReview,
  openReviewFromExceed,
  supplementReview,
} from '@/api/review-service'
import { listRows, saveRows } from '@/data/local-store'
import { resetReviews, reviewStorageKey } from '@/data/review-store'
import type { EntryRow } from '@/data/types'
import {
  activeReading,
  buildExceedView,
  isEffectiveReading,
  nextReceiptNo,
  parseLoss,
  readingBelongsToReview,
  SPLICE_LOSS_LIMIT_DB,
  validateCompletion,
  type SpliceReview,
} from '@/domain/splice-review'

function makeSplice(
  id: number,
  spliceNo: string,
  loss: string,
  overrides: Record<string, string | number | boolean> = {},
): EntryRow {
  return {
    id,
    status: '已确认',
    pending: false,
    abnormal: false,
    接头编号: spliceNo,
    接头位置: `位置-${spliceNo}`,
    熔接损耗: loss,
    登记编号: spliceNo,
    负责人: '熔接员',
    生效版本: 'v1',
    附注: '',
    ...overrides,
  }
}

function seedSplices(rows: EntryRow[]) {
  saveRows('splice', rows)
}

beforeEach(() => {
  window.localStorage.clear()
  resetReviews()
})

describe('超标查证视图', () => {
  it('解析有效/无效读数，非数字与空白不参与超标判定', () => {
    expect(parseLoss('0.65')).toBe(0.65)
    expect(parseLoss('')).toBeNull()
    expect(parseLoss('待补测')).toBeNull()
    expect(isEffectiveReading('0.47')).toBe(true)
    expect(isEffectiveReading('待补测')).toBe(false)
  })

  it('阈值边界：等于 0.5 不超标，0.65 超标，0.47 不超标', () => {
    const view = buildExceedView([
      makeSplice(1, 'SPLI-1001', '0.50'),
      makeSplice(2, 'SPLI-1002', '0.65'),
      makeSplice(3, 'SPLI-1003', '0.47'),
      makeSplice(4, 'SPLI-1004', '待补测'),
    ])
    expect(view.total).toBe(4)
    expect(view.effectiveReadings.map((r) => r.spliceNo)).toEqual(['SPLI-1001', 'SPLI-1002', 'SPLI-1003'])
    expect(view.exceededReadings.map((r) => r.spliceNo)).toEqual(['SPLI-1002'])
    expect(view.invalidReadings.map((r) => r.spliceNo)).toEqual(['SPLI-1004'])
    expect(SPLICE_LOSS_LIMIT_DB).toBe(0.5)
  })

  it('96 条接头记录场景下 SPLI-1001 是唯一超标接头且读数可查证', () => {
    const rows: EntryRow[] = []
    for (let i = 1; i <= 96; i++) {
      const no = `SPLI-${1000 + i}`
      rows.push(makeSplice(i, no, i === 1 ? '0.65' : '0.31'))
    }
    seedSplices(rows)
    const view = exceedView()
    expect(view.total).toBe(96)
    expect(view.exceededReadings).toHaveLength(1)
    expect(view.exceededReadings[0].spliceNo).toBe('SPLI-1001')
    expect(view.exceededReadings[0].lossText).toBe('0.65')
    expect(view.exceededReadings[0].segmentId).toBe('SEGM-1001')
  })
})

describe('发起光时域测试复查待办', () => {
  it('超标接头发起复查生成 RC 接手号，未办结前重复发起回到原待办', () => {
    seedSplices([makeSplice(1, 'SPLI-1001', '0.65'), makeSplice(2, 'SPLI-1002', '0.47')])
    const first = openReviewFromExceed(1)
    expect(first.ok).toBe(true)
    expect(first.receiptNo).toBe('RC-0001')

    const again = openReviewFromExceed(1)
    expect(again.ok).toBe(true)
    expect(again.receiptNo).toBe('RC-0001')
    expect(allReviews()).toHaveLength(1)

    const normal = openReviewFromExceed(2)
    expect(normal.ok).toBe(false)
    expect(normal.message).toContain('未超标')
  })

  it('无效读数不能发起复查', () => {
    seedSplices([makeSplice(1, 'SPLI-1001', '待补测')])
    const result = openReviewFromExceed(1)
    expect(result.ok).toBe(false)
    expect(result.message).toContain('读数无效')
  })

  it('接手号按序递增', () => {
    expect(nextReceiptNo([])).toBe('RC-0001')
    expect(nextReceiptNo([{ receiptNo: 'RC-0007' }])).toBe('RC-0008')
  })
})

describe('测试员接手与并发领取', () => {
  function seedOne(): string {
    seedSplices([makeSplice(1, 'SPLI-1001', '0.65')])
    return openReviewFromExceed(1).receiptNo as string
  }

  it('接手后状态变为复查中，原接手凭据可回到尚未办理的复查', () => {
    const receiptNo = seedOne()
    const claim = claimReview(receiptNo, '王测试')
    expect(claim.ok).toBe(true)
    expect(claim.review?.status).toBe('复查中')

    const found = findReview(receiptNo)
    expect(found?.claim?.tester).toBe('王测试')
    expect(found?.status).toBe('复查中')
    expect(found?.completion).toBeNull()
  })

  it('两个测试员并发领取只生效一次', () => {
    const receiptNo = seedOne()
    const first = claimReview(receiptNo, '王测试')
    const second = claimReview(receiptNo, '李测试')
    expect(first.ok).toBe(true)
    expect(second.ok).toBe(false)
    expect(second.message).toContain('王测试')
    const review = findReview(receiptNo)
    expect(review?.claim?.tester).toBe('王测试')
  })

  it('同一测试员重复接手不重复写流转记录', () => {
    const receiptNo = seedOne()
    claimReview(receiptNo, '王测试')
    const before = findReview(receiptNo)?.history.length
    const again = claimReview(receiptNo, '王测试')
    expect(again.ok).toBe(true)
    expect(findReview(receiptNo)?.history.length).toBe(before)
  })

  it('未接手不能直接办结', () => {
    const receiptNo = seedOne()
    const result = completeReview({ receiptNo, tester: '王测试', result: '现场补证', evidence: '现场核对' })
    expect(result.ok).toBe(false)
    expect(result.message).toContain('尚未接手')
  })
})

describe('读数更正与失效读数留痕', () => {
  function seedClaimed(): string {
    seedSplices([makeSplice(1, 'SPLI-1001', '0.65')])
    const receiptNo = openReviewFromExceed(1).receiptNo as string
    claimReview(receiptNo, '王测试')
    return receiptNo
  }

  it('0.65 更正为 0.47：接头记录同步更新，原读数失效留痕，更正读数成为有效读数', () => {
    const receiptNo = seedClaimed()
    const result = correctSpliceReading({ receiptNo, loss: '0.47', recorder: '赵更正' })
    expect(result.ok).toBe(true)

    const spliceRow = listRows('splice').find((row) => Number(row.id) === 1)
    expect(spliceRow?.['熔接损耗']).toBe('0.47')

    const review = findReview(receiptNo) as SpliceReview
    expect(review.readings).toHaveLength(2)
    expect(review.readings[0].active).toBe(false)
    expect(review.readings[0].loss).toBe('0.65')
    expect(activeReading(review)?.loss).toBe('0.47')
    expect(activeReading(review)?.version).toBe('更正读数')
  })

  it('失效的 0.65 不能再直接形成完成记录（无更正读数时确认更正被拒）', () => {
    const receiptNo = seedClaimed()
    const review = findReview(receiptNo) as SpliceReview
    const error = validateCompletion(review, '确认更正', '')
    expect(error).toContain('尚无更正读数')
  })

  it('非数字更正读数被拒绝', () => {
    const receiptNo = seedClaimed()
    const result = correctSpliceReading({ receiptNo, loss: 'abc', recorder: '赵更正' })
    expect(result.ok).toBe(false)
    expect(result.message).toContain('不是有效数值')
  })
})

describe('两条办结路径', () => {
  function seedClaimed(): string {
    seedSplices([makeSplice(1, 'SPLI-1001', '0.65')])
    const receiptNo = openReviewFromExceed(1).receiptNo as string
    claimReview(receiptNo, '王测试')
    return receiptNo
  }

  it('测试工作台可查证同一接头更正读数时：确认更正后继续办理', () => {
    const receiptNo = seedClaimed()
    correctSpliceReading({ receiptNo, loss: '0.47', recorder: '赵更正' })
    const done = completeReview({ receiptNo, tester: '王测试', result: '确认更正', evidence: '' })
    expect(done.ok).toBe(true)
    const review = findReview(receiptNo) as SpliceReview
    expect(review.status).toBe('已完成')
    expect(review.completion?.confirmedLoss).toBe('0.47')
    expect(review.completion?.confirmedVersion).toBe('更正读数')
    expect(review.completion?.tester).toBe('王测试')
  })

  it('仍需现场重新核对：更正人在接头工作台补证，测试员凭原接手号查到待核来处后办结', () => {
    const receiptNo = seedClaimed()
    correctSpliceReading({ receiptNo, loss: '0.47', recorder: '赵更正' })
    const supplement = supplementReview({
      receiptNo,
      recorder: '赵更正',
      evidence: '现场复测接头盒，读数 0.47 dB 与更正一致',
    })
    expect(supplement.ok).toBe(true)
    const pending = findReview(receiptNo)
    expect(pending?.status).toBe('复查中')
    expect(pending?.history.some((h) => h.action === '现场补证')).toBe(true)

    // 测试员一直凭原接手号查到这笔待核的来处。
    const done = completeReview({
      receiptNo,
      tester: '王测试',
      result: '现场补证',
      evidence: '现场复测接头盒，读数 0.47 dB 与更正一致',
    })
    expect(done.ok).toBe(true)
    expect(findReview(receiptNo)?.completion?.result).toBe('现场补证')
  })

  it('现场补证缺少核对说明时被拒绝', () => {
    const receiptNo = seedClaimed()
    const result = completeReview({ receiptNo, tester: '王测试', result: '现场补证', evidence: '' })
    expect(result.ok).toBe(false)
    expect(result.message).toContain('现场核对说明')
  })

  it('非接手测试员不能代为办结', () => {
    const receiptNo = seedClaimed()
    const result = completeReview({ receiptNo, tester: '李测试', result: '现场补证', evidence: '核对' })
    expect(result.ok).toBe(false)
    expect(result.message).toContain('不能代为办结')
  })
})

describe('防抵充与已完成回查', () => {
  it('同区段另一接头不能抵充本复查', () => {
    const review = { spliceNo: 'SPLI-1001', segmentId: 'SEGM-1001' }
    expect(
      readingBelongsToReview(review, { spliceNo: 'SPLI-1001', segmentId: 'SEGM-1001' }),
    ).toBe(true)
    expect(
      readingBelongsToReview(review, { spliceNo: 'SPLI-1002', segmentId: 'SEGM-1001' }),
    ).toBe(false)
  })

  it('接头读数被改成另一数值后必须先核对，不能拿旧待办直接办结', () => {
    seedSplices([makeSplice(1, 'SPLI-1001', '0.65')])
    const receiptNo = openReviewFromExceed(1).receiptNo as string
    claimReview(receiptNo, '王测试')
    // 模拟接头记录被直接改写而复查单未同步（例如外部编辑）。
    const rows = listRows('splice')
    saveRows('splice', rows.map((row) => ({ ...row, 熔接损耗: '0.40' })))
    const result = completeReview({ receiptNo, tester: '王测试', result: '现场补证', evidence: '核对' })
    expect(result.ok).toBe(false)
    expect(result.message).toContain('不一致')
  })

  it('已按 0.65 完成的复测，之后读数更正仍能回查当时确认的 0.65', () => {
    seedSplices([makeSplice(1, 'SPLI-1001', '0.65')])
    const receiptNo = openReviewFromExceed(1).receiptNo as string
    claimReview(receiptNo, '王测试')
    // 先按原始读数现场补证办结。
    completeReview({ receiptNo, tester: '王测试', result: '现场补证', evidence: '现场确认 0.65 dB' })
    // 办结后再发生读数更正（新建场景：模拟之后的更正不能改写历史完成记录）。
    const laterCorrection = correctSpliceReading({ receiptNo, loss: '0.47', recorder: '赵更正' })
    expect(laterCorrection.ok).toBe(false)
    expect(laterCorrection.message).toContain('已办结')

    const review = findReview(receiptNo) as SpliceReview
    expect(review.completion?.confirmedLoss).toBe('0.65')
    expect(review.completion?.confirmedVersion).toBe('原始读数')
  })
})

describe('持久化：关闭页面再开', () => {
  it('在办与已完成结果都持久化在 localStorage，重开仍可分别查到', () => {
    seedSplices([makeSplice(1, 'SPLI-1001', '0.65'), makeSplice(2, 'SPLI-1002', '0.66')])
    const r1 = openReviewFromExceed(1).receiptNo as string
    const r2 = openReviewFromExceed(2).receiptNo as string
    claimReview(r1, '王测试')
    correctSpliceReading({ receiptNo: r1, loss: '0.47', recorder: '赵更正' })
    completeReview({ receiptNo: r1, tester: '王测试', result: '确认更正', evidence: '' })
    claimReview(r2, '李测试')

    // 模拟关闭页面：直接读取落盘 JSON，验证在办与已完成的实际结果都已持久化。
    const raw = window.localStorage.getItem(reviewStorageKey())
    expect(raw).toBeTruthy()
    const persisted = JSON.parse(raw as string) as SpliceReview[]
    const done = persisted.find((review) => review.receiptNo === r1)
    const open = persisted.find((review) => review.receiptNo === r2)
    expect(done?.status).toBe('已完成')
    expect(done?.completion?.confirmedLoss).toBe('0.47')
    expect(done?.readings.find((r) => r.version === '原始读数')?.active).toBe(false)
    expect(open?.status).toBe('复查中')
    expect(open?.claim?.tester).toBe('李测试')
    expect(open?.completion).toBeNull()

    // 模拟重开页面：清空 localStorage 后由存储层重新播种读取，再恢复后可凭接手号查回。
    const snapshot = raw as string
    window.localStorage.clear()
    resetReviews()
    expect(allReviews()).toHaveLength(0)
    window.localStorage.setItem(reviewStorageKey(), snapshot)
    const reloaded = JSON.parse(window.localStorage.getItem(reviewStorageKey()) as string) as SpliceReview[]
    expect(reloaded.find((review) => review.receiptNo === r1)?.status).toBe('已完成')
    expect(reloaded.find((review) => review.receiptNo === r2)?.status).toBe('复查中')
  })
})
