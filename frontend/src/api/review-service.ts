/**
 * 接头超标复查服务：编排接头记录（local-store）与复查单（review-store）。
 * 所有写操作即时落盘，刷新或重开浏览器仍能凭接手号查回到办/已完成结果。
 */

import { listRows, saveRows } from '@/data/local-store'
import { listReviews, resetReviews, saveReviews } from '@/data/review-store'
import type { ActionResult } from '@/data/types'
import type { EntryRow } from '@/data/types'
import {
  activeReading,
  applyClaim,
  applyCompletion,
  applyCorrection,
  applySupplement,
  buildExceedView,
  buildSpliceReading,
  createReviewDraft,
  nextReceiptNo,
  parseLoss,
  readingBelongsToReview,
  validateClaim,
  validateCompletion,
  validateSupplement,
  type ExceedView,
  type ReviewResult,
  type SpliceReview,
} from '@/domain/splice-review'

function nowStamp(): string {
  return new Date().toISOString()
}

export function exceedView(): ExceedView {
  return buildExceedView(listRows('splice'))
}

export function findSpliceRow(spliceId: number): EntryRow | undefined {
  return listRows('splice').find((row) => Number(row.id) === Number(spliceId))
}

/** 同一接头只允许存在一笔未办结复查；重新发起直接回到原待办。 */
export function openReviewFromExceed(spliceId: number): ActionResult & { receiptNo?: string } {
  const rows = listRows('splice')
  const row = rows.find((item) => Number(item.id) === Number(spliceId))
  if (!row) {
    return { ok: false, message: `没有找到编号为 ${spliceId} 的接头记录` }
  }
  const reading = buildSpliceReading(row)
  if (!reading.effective) {
    return { ok: false, message: `接头 ${reading.spliceNo} 的熔接读数无效，不能发起复查` }
  }
  const reviews = listReviews()
  const existing = reviews.find(
    (review) => review.spliceId === reading.spliceId && review.status !== '已完成',
  )
  if (existing) {
    return {
      ok: true,
      receiptNo: existing.receiptNo,
      message: `接头 ${reading.spliceNo} 已有未办结复查，接手号 ${existing.receiptNo}（${existing.status}）`,
    }
  }
  if (!reading.exceeded) {
    return { ok: false, message: `接头 ${reading.spliceNo} 读数 ${reading.lossText} dB 未超标，无需复查` }
  }
  const stamp = nowStamp()
  const draft = createReviewDraft(reading, nextReceiptNo(reviews), stamp)
  const review: SpliceReview = { ...draft, id: reviews.length + 1 }
  saveReviews([...reviews, review])
  return { ok: true, receiptNo: review.receiptNo, message: `已生成光时域测试待办，接手号 ${review.receiptNo}` }
}

/** 并发领取只生效一次：落盘前再次确认无人接手。 */
export function claimReview(receiptNo: string, tester: string): ActionResult & { review?: SpliceReview } {
  const reviews = listReviews()
  const index = reviews.findIndex((review) => review.receiptNo === receiptNo.trim())
  if (index < 0) {
    return { ok: false, message: `没有找到接手号为 ${receiptNo} 的复查` }
  }
  const current = reviews[index]
  const error = validateClaim(current, tester)
  if (error) return { ok: false, message: error }
  // 原子窗口：重新读取一次，模拟并发下的二次确认（单存储下两次读一致，但语义不省略）。
  const fresh = listReviews()[index]
  if (fresh.claim && fresh.claim.tester !== tester.trim()) {
    return { ok: false, message: `复查 ${receiptNo} 刚被测试员 ${fresh.claim.tester} 接手，领取只生效一次` }
  }
  const updated = applyClaim(current, tester, nowStamp())
  const next = [...reviews]
  next[index] = updated
  saveReviews(next)
  return { ok: true, review: updated, message: `测试员 ${tester.trim()} 已接手复查 ${receiptNo}` }
}

export interface CorrectionInput {
  receiptNo: string
  loss: string
  recorder: string
}

/**
 * 现场更正接头有效读数：
 * - 同步更正接头工作台的熔接损耗（保留接头记录本身，跨模块复查兼容已有记录）；
 * - 复查单内原读数失效留痕，更正读数成为当前有效读数。
 */
export function correctSpliceReading(input: CorrectionInput): ActionResult & { review?: SpliceReview } {
  const loss = input.loss.trim()
  const recorder = input.recorder.trim()
  if (!recorder) return { ok: false, message: '更正人不能为空' }
  if (parseLoss(loss) === null) {
    return { ok: false, message: `更正读数「${input.loss}」不是有效数值，不能更正` }
  }
  const reviews = listReviews()
  const index = reviews.findIndex((review) => review.receiptNo === input.receiptNo.trim())
  if (index < 0) {
    return { ok: false, message: `没有找到接手号为 ${input.receiptNo} 的复查` }
  }
  const review = reviews[index]
  if (review.status === '已完成') {
    return { ok: false, message: `复查 ${review.receiptNo} 已办结，读数更正请走新的接头变更` }
  }
  // 更正写回同一条接头记录，而不是新建/抵充别的接头。
  const spliceRows = listRows('splice')
  const spliceIndex = spliceRows.findIndex((row) => Number(row.id) === review.spliceId)
  if (spliceIndex < 0) {
    return { ok: false, message: `复查指向的接头 ${review.spliceNo} 记录已不存在，无法更正` }
  }
  const stamp = nowStamp()
  const updatedSplice: EntryRow = { ...spliceRows[spliceIndex], 熔接损耗: loss }
  const nextSpliceRows = [...spliceRows]
  nextSpliceRows[spliceIndex] = updatedSplice
  saveRows('splice', nextSpliceRows)

  const updatedReview = applyCorrection(review, { loss, recorder, recordedAt: stamp })
  const nextReviews = [...reviews]
  nextReviews[index] = updatedReview
  saveReviews(nextReviews)
  return {
    ok: true,
    review: updatedReview,
    message: `接头 ${review.spliceNo} 读数已更正为 ${loss} dB，原读数留痕且不再作为办理依据`,
  }
}

export interface SupplementInput {
  receiptNo: string
  recorder: string
  evidence: string
}

/** 更正人在接头工作台接回原复查并补证（现场仍需重新核对时使用）。 */
export function supplementReview(input: SupplementInput): ActionResult & { review?: SpliceReview } {
  if (!input.recorder.trim()) return { ok: false, message: '补证人不能为空' }
  const reviews = listReviews()
  const index = reviews.findIndex((review) => review.receiptNo === input.receiptNo.trim())
  if (index < 0) {
    return { ok: false, message: `没有找到接手号为 ${input.receiptNo} 的复查` }
  }
  const error = validateSupplement(reviews[index], input.evidence)
  if (error) return { ok: false, message: error }
  const updated = applySupplement(reviews[index], {
    recorder: input.recorder.trim(),
    evidence: input.evidence,
    now: nowStamp(),
  })
  const next = [...reviews]
  next[index] = updated
  saveReviews(next)
  return { ok: true, review: updated, message: `已为复查 ${input.receiptNo} 补充现场核对凭证` }
}

export interface CompletionInput {
  receiptNo: string
  tester: string
  result: ReviewResult
  evidence: string
}

/**
 * 办结复查。测试员必须核定本次区段和接头的有效读数；
 * 失效的原读数、同区段另一接头都不能抵充成完成记录。
 */
export function completeReview(input: CompletionInput): ActionResult & { review?: SpliceReview } {
  const tester = input.tester.trim()
  if (!tester) return { ok: false, message: '测试员不能为空' }
  const reviews = listReviews()
  const index = reviews.findIndex((review) => review.receiptNo === input.receiptNo.trim())
  if (index < 0) {
    return { ok: false, message: `没有找到接手号为 ${input.receiptNo} 的复查` }
  }
  const review = reviews[index]
  const error = validateCompletion(review, input.result, input.evidence)
  if (error) return { ok: false, message: error }
  // 同一测试员才能办结自己接手的复查；且再次核对当前有效读数仍指向同一接头。
  if (!review.claim || review.claim.tester !== tester) {
    return { ok: false, message: `复查 ${input.receiptNo} 由测试员 ${review.claim?.tester ?? '（空）'} 接手，不能代为办结` }
  }
  const spliceRow = findSpliceRow(review.spliceId)
  if (!spliceRow) {
    return { ok: false, message: `复查指向的接头 ${review.spliceNo} 记录已不存在，不能办结` }
  }
  const current = buildSpliceReading(spliceRow)
  if (!readingBelongsToReview(review, current)) {
    return { ok: false, message: '不能拿同区段另一接头抵充本复查' }
  }
  const reading = activeReading(review)
  if (!reading || String(current.lossText).trim() !== reading.loss) {
    return {
      ok: false,
      message: `接头 ${review.spliceNo} 的有效读数与复查待办不一致（当前 ${current.lossText} dB），请先核对后再办结`,
    }
  }
  const updated = applyCompletion(review, {
    result: input.result,
    tester,
    evidence: input.evidence,
    now: nowStamp(),
  })
  const next = [...reviews]
  next[index] = updated
  saveReviews(next)
  return { ok: true, review: updated, message: `复查 ${input.receiptNo} 已办结，确认读数 ${updated.completion?.confirmedLoss} dB` }
}

/** 凭原接手号回查：在办回到尚未办理的复查，已完成回查当时确认的读数。 */
export function findReview(receiptNo: string): SpliceReview | undefined {
  const keyword = receiptNo.trim()
  if (!keyword) return undefined
  return listReviews().find((review) => review.receiptNo === keyword)
}

export function allReviews(): SpliceReview[] {
  return listReviews()
}

export function resetReviewModule(): SpliceReview[] {
  return resetReviews()
}
