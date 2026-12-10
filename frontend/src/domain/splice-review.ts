/**
 * 接头熔接损耗超标查证与光时域复查 — 领域规则（纯函数，不接触持久化）。
 *
 * 链路：接头记录(splice) 的有效熔接损耗读数超过阈值时，
 * 经办人可在超标查证视图发起一笔光时域测试(ot) 复查待办；
 * 测试员凭接手号领取复查，读数可被更正人更正，最终按同一接头的
 * 当前有效读数办结，历史读数全程留痕。
 */

import type { EntryRow } from '@/data/types'

/** 熔接损耗超标阈值（dB），与跨模块面板口径一致：严格大于才算超标。 */
export const SPLICE_LOSS_LIMIT_DB = 0.5

export type ReviewStatus = '待复查' | '复查中' | '已完成'
export type ReadingVersion = '原始读数' | '更正读数'
export type ReviewResult = '确认更正' | '现场补证'

export interface SpliceReading {
  spliceId: number
  spliceNo: string
  segmentId: string
  location: string
  lossText: string
  lossValue: number | null
  effective: boolean
  exceeded: boolean
}

export interface ReviewReading {
  version: ReadingVersion
  loss: string
  recorder: string
  recordedAt: string
  active: boolean
}

export interface ReviewEvent {
  at: string
  actor: string
  action: string
  detail: string
}

export interface ReviewClaim {
  tester: string
  claimedAt: string
}

export interface ReviewCompletion {
  result: ReviewResult
  tester: string
  confirmedLoss: string
  confirmedVersion: ReadingVersion
  evidence: string
  completedAt: string
}

export interface SpliceReview {
  id: number
  receiptNo: string
  spliceId: number
  spliceNo: string
  segmentId: string
  reason: string
  status: ReviewStatus
  readings: ReviewReading[]
  claim: ReviewClaim | null
  completion: ReviewCompletion | null
  history: ReviewEvent[]
  createdAt: string
  updatedAt: string
}

export interface ExceedView {
  total: number
  effectiveReadings: SpliceReading[]
  exceededReadings: SpliceReading[]
  invalidReadings: SpliceReading[]
}

/** 解析熔接损耗文本；空白或非数字返回 null（视为无效读数）。 */
export function parseLoss(lossText: unknown): number | null {
  if (lossText === null || lossText === undefined) return null
  const text = String(lossText).trim()
  if (text === '') return null
  const value = Number.parseFloat(text)
  return Number.isFinite(value) ? value : null
}

export function isEffectiveReading(lossText: unknown): boolean {
  return parseLoss(lossText) !== null
}

export function isExceededLoss(value: number): boolean {
  return value > SPLICE_LOSS_LIMIT_DB
}

/** 接头编号 SPLI-xxxx 归属区段 SEGM-xxxx（沿用跨模块链路的编号约定）。 */
export function segmentOfSplice(spliceNo: string): string {
  return spliceNo.replace(/^SPLI-/, 'SEGM-')
}

/** 把一条接头记录折算为查证视图读数行。 */
export function buildSpliceReading(row: EntryRow): SpliceReading {
  const spliceNo = String(row['接头编号'] ?? '')
  const lossText = String(row['熔接损耗'] ?? '').trim()
  const lossValue = parseLoss(lossText)
  return {
    spliceId: Number(row.id),
    spliceNo,
    segmentId: segmentOfSplice(spliceNo),
    location: String(row['接头位置'] ?? ''),
    lossText,
    lossValue,
    effective: lossValue !== null,
    exceeded: lossValue !== null && isExceededLoss(lossValue),
  }
}

/**
 * 超标查证视图：列出实际接头及有效读数，
 * 无效读数（空白/非数字）单独归集，不参与超标判定。
 */
export function buildExceedView(spliceRows: EntryRow[]): ExceedView {
  const readings = spliceRows.map(buildSpliceReading)
  const effectiveReadings = readings.filter((item) => item.effective)
  return {
    total: readings.length,
    effectiveReadings,
    exceededReadings: effectiveReadings.filter((item) => item.exceeded),
    invalidReadings: readings.filter((item) => !item.effective),
  }
}

/** 生成下一个接手号（RC-0001 起）。 */
export function nextReceiptNo(reviews: Pick<SpliceReview, 'receiptNo'>[]): string {
  let max = 0
  for (const review of reviews) {
    const matched = /^RC-(\d+)$/.exec(review.receiptNo)
    if (matched) max = Math.max(max, Number(matched[1]))
  }
  return `RC-${String(max + 1).padStart(4, '0')}`
}

/** 依据超标接头读数创建复查单草稿（待复查，未接手）。 */
export function createReviewDraft(reading: SpliceReading, receiptNo: string, now: string): SpliceReview {
  const reason = `接头 ${reading.spliceNo}（${reading.segmentId}）熔接损耗 ${reading.lossText} dB 超过阈值 ${SPICE_LIMIT_TEXT}，发起光时域测试复查`
  return {
    id: 0,
    receiptNo,
    spliceId: reading.spliceId,
    spliceNo: reading.spliceNo,
    segmentId: reading.segmentId,
    reason,
    status: '待复查',
    readings: [
      {
        version: '原始读数',
        loss: reading.lossText,
        recorder: '接头工作台',
        recordedAt: now,
        active: true,
      },
    ],
    claim: null,
    completion: null,
    history: [
      {
        at: now,
        actor: '接头工作台',
        action: '发起复查',
        detail: reason,
      },
    ],
    createdAt: now,
    updatedAt: now,
  }
}

const SPICE_LIMIT_TEXT = `${SPLICE_LOSS_LIMIT_DB} dB`

/** 当前有效读数：同一接头最近一次未被取代的读数。 */
export function activeReading(review: SpliceReview): ReviewReading | undefined {
  return review.readings.find((reading) => reading.active)
}

/**
 * 接手校验：两个测试员并发领取只生效一次。
 * 返回 null 表示可以接手，否则返回不能接手的原因。
 */
export function validateClaim(review: SpliceReview, tester: string): string | null {
  if (!tester.trim()) return '接手人员不能为空'
  if (review.status === '已完成') return `复查 ${review.receiptNo} 已办结，不能再接手`
  if (review.claim && review.claim.tester !== tester.trim()) {
    return `复查 ${review.receiptNo} 已由测试员 ${review.claim.tester} 接手，领取只生效一次`
  }
  return null
}

export function applyClaim(review: SpliceReview, tester: string, now: string): SpliceReview {
  const name = tester.trim()
  if (review.claim && review.claim.tester === name) return review
  return {
    ...review,
    status: '复查中',
    claim: { tester: name, claimedAt: now },
    updatedAt: now,
    history: [
      ...review.history,
      { at: now, actor: name, action: '接手复查', detail: `测试员 ${name} 凭接手号 ${review.receiptNo} 领取复查` },
    ],
  }
}

/** 把一次更正读数追加到复查单：原读数失效留痕，更正读数成为当前有效读数。 */
export function applyCorrection(
  review: SpliceReview,
  payload: { loss: string; recorder: string; recordedAt: string },
): SpliceReview {
  const readings: ReviewReading[] = review.readings.map((reading) => ({ ...reading, active: false }))
  readings.push({
    version: '更正读数',
    loss: payload.loss,
    recorder: payload.recorder,
    recordedAt: payload.recordedAt,
    active: true,
  })
  return {
    ...review,
    readings,
    updatedAt: payload.recordedAt,
    history: [
      ...review.history,
      {
        at: payload.recordedAt,
        actor: payload.recorder,
        action: '更正读数',
        detail: `接头 ${review.spliceNo} 有效读数更正为 ${payload.loss} dB，原读数不再作为办理依据`,
      },
    ],
  }
}

export function validateSupplement(review: SpliceReview, evidence: string): string | null {
  if (review.status === '已完成') return `复查 ${review.receiptNo} 已办结，不能再补证`
  if (!review.claim) return `复查 ${review.receiptNo} 尚未被测试员接手，暂不能补证`
  if (!evidence.trim()) return '补证说明不能为空'
  return null
}

export function applySupplement(review: SpliceReview, payload: { recorder: string; evidence: string; now: string }): SpliceReview {
  return {
    ...review,
    updatedAt: payload.now,
    history: [
      ...review.history,
      {
        at: payload.now,
        actor: payload.recorder,
        action: '现场补证',
        detail: payload.evidence.trim(),
      },
    ],
  }
}

/**
 * 办结校验。核心约束：
 * 1. 必须先接手；
 * 2. 只能按同一接头的当前有效读数办结，同区段另一接头不能抵充；
 * 3. 已被更正取代的失效读数不能再形成完成记录；
 * 4. 确认更正必须存在更正读数；现场补证必须填写核对说明。
 */
export function validateCompletion(
  review: SpliceReview,
  result: ReviewResult,
  evidence: string,
): string | null {
  if (review.status === '已完成') return `复查 ${review.receiptNo} 已办结`
  if (!review.claim) return `复查 ${review.receiptNo} 尚未接手，不能执行测试办结`
  const reading = activeReading(review)
  if (!reading) return `复查 ${review.receiptNo} 缺少当前有效读数，不能办结`
  // 防抵充：办结依据必须仍是本复查指向的那一个接头。
  if (reading.loss === '' || !reading.active) {
    return `复查 ${review.receiptNo} 的办理读数已失效，不能形成完成记录`
  }
  if (result === '确认更正' && reading.version !== '更正读数') {
    return `接头 ${review.spliceNo} 尚无更正读数，不能按确认更正办结；请先在接头工作台更正读数或改走现场补证`
  }
  if (result === '现场补证' && !evidence.trim()) {
    return '现场补证必须填写现场核对说明'
  }
  return null
}

export function applyCompletion(
  review: SpliceReview,
  payload: { result: ReviewResult; tester: string; evidence: string; now: string },
): SpliceReview {
  const reading = activeReading(review)
  if (!reading) throw new Error('办结时缺少当前有效读数')
  const completion: ReviewCompletion = {
    result: payload.result,
    tester: payload.tester,
    confirmedLoss: reading.loss,
    confirmedVersion: reading.version,
    evidence: payload.evidence.trim(),
    completedAt: payload.now,
  }
  return {
    ...review,
    status: '已完成',
    completion,
    updatedAt: payload.now,
    history: [
      ...review.history,
      {
        at: payload.now,
        actor: payload.tester,
        action: '办结复查',
        detail:
          payload.result === '确认更正'
            ? `查证同一接头 ${review.spliceNo} 更正读数 ${reading.loss} dB（${reading.version}），确认更正后办结`
            : `现场重新核对接头 ${review.spliceNo}，确认有效读数 ${reading.loss} dB（${reading.version}），补证后办结`,
      },
    ],
  }
}

/** 防抵充断言：外部读数必须与复查指向同一接头、同一区段。 */
export function readingBelongsToReview(
  review: Pick<SpliceReview, 'spliceNo' | 'segmentId'>,
  reading: Pick<SpliceReading, 'spliceNo' | 'segmentId'>,
): boolean {
  return review.spliceNo === reading.spliceNo && review.segmentId === reading.segmentId
}
