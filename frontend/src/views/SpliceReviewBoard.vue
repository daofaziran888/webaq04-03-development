<template>
  <section class="review-board" :data-testid="`review-board-${mode}`">
    <header class="board-head">
      <div>
        <h3>{{ mode === 'splice' ? '接头复查待办（更正/补证）' : '光时域测试复查待办（接手/执行）' }}</h3>
        <p class="muted">
          {{ mode === 'splice'
            ? '凭原接手号接回尚未办理的复查，可更正同一接头读数或补充现场凭证；失效读数不会形成完成记录。'
            : '测试员凭接手号领取复查，核定本次区段与同一接头的有效读数后执行测试，同区段另一接头不能抵充。' }}
        </p>
      </div>
      <RouterLink v-if="mode === 'splice'" class="btn" to="/splice-exceed">打开超标查证视图</RouterLink>
    </header>

    <form class="lookup-bar" @submit.prevent="lookup">
      <label class="lookup-field">
        <span>接手号查询</span>
        <input v-model="lookupNo" data-testid="review-lookup-input" placeholder="如 RC-0001" />
      </label>
      <button class="btn primary" type="submit" data-testid="review-lookup-btn">查询复查</button>
      <button class="btn ghost" type="button" data-testid="review-lookup-clear" @click="clearLookup">显示全部</button>
      <span class="lookup-count muted">共 {{ reviews.length }} 笔，在办 {{ openCount }} 笔，已完成 {{ doneCount }} 笔</span>
    </form>

    <p v-if="!displayedReviews.length" class="empty-tip" data-testid="review-empty">
      {{ lookupNo ? `没有接手号为 ${lookupNo} 的复查记录` : '暂无复查待办，可在超标查证视图发起。' }}
    </p>

    <article
      v-for="review in displayedReviews"
      :key="review.id"
      class="review-card"
      :data-testid="`review-card-${review.receiptNo}`"
      :data-status="review.status"
    >
      <div class="review-summary">
        <div class="review-id">
          <strong data-testid="review-receipt">{{ review.receiptNo }}</strong>
          <span class="status-badge" :data-testid="`review-status-${review.receiptNo}`">{{ review.status }}</span>
        </div>
        <div class="review-target">
          <span>接头 <strong>{{ review.spliceNo }}</strong></span>
          <span>归属区段 <strong>{{ review.segmentId }}</strong></span>
        </div>
        <div class="review-actions">
          <template v-if="review.status !== '已完成'">
            <template v-if="mode === 'ot'">
              <button
                v-if="!review.claim"
                class="btn primary"
                type="button"
                :data-testid="`claim-${review.receiptNo}`"
                @click="openModal('claim', review)"
              >接手复查</button>
              <button
                v-else
                class="btn primary"
                type="button"
                :data-testid="`complete-${review.receiptNo}`"
                @click="openModal('complete', review)"
              >执行测试</button>
              <span v-if="review.claim" class="muted">接手测试员：{{ review.claim.tester }}</span>
            </template>
            <template v-else>
              <button
                class="btn primary"
                type="button"
                :data-testid="`correct-${review.receiptNo}`"
                @click="openModal('correct', review)"
              >更正读数</button>
              <button
                class="btn"
                type="button"
                :disabled="!review.claim"
                :data-testid="`supplement-${review.receiptNo}`"
                @click="openModal('supplement', review)"
              >补证</button>
              <span v-if="!review.claim" class="muted">测试员接手后方可补证</span>
            </template>
          </template>
          <span v-else class="done-tag" :data-testid="`done-tag-${review.receiptNo}`">已完成 · 确认 {{ review.completion?.confirmedLoss }} dB（{{ review.completion?.confirmedVersion }}）</span>
        </div>
      </div>

      <p class="reason-line">{{ review.reason }}</p>

      <table class="data-table reading-table">
        <thead>
          <tr><th>读数版本</th><th>熔接损耗(dB)</th><th>登记人</th><th>登记时间</th><th>状态</th></tr>
        </thead>
        <tbody>
          <tr
            v-for="(reading, i) in review.readings"
            :key="i"
            :data-testid="`reading-${review.receiptNo}-${i}`"
            :class="{ 'stale-reading': !reading.active }"
          >
            <td>{{ reading.version }}</td>
            <td>{{ reading.loss }}</td>
            <td>{{ reading.recorder }}</td>
            <td>{{ formatTime(reading.recordedAt) }}</td>
            <td :class="reading.active ? 'ok-text' : 'muted'">{{ reading.active ? '当前有效' : '已失效（留痕）' }}</td>
          </tr>
        </tbody>
      </table>

      <div v-if="review.claim" class="claim-line muted">
        接手凭据：{{ review.receiptNo }} · 测试员 {{ review.claim.tester }} · 接手于 {{ formatTime(review.claim.claimedAt) }}
      </div>
      <div v-if="review.completion" class="completion-box" :data-testid="`completion-${review.receiptNo}`">
        <strong>办结留痕：</strong>
        {{ review.completion.result }} · 测试员 {{ review.completion.tester }} ·
        确认读数 {{ review.completion.confirmedLoss }} dB（{{ review.completion.confirmedVersion }}）·
        {{ formatTime(review.completion.completedAt) }}
        <template v-if="review.completion.evidence"> · 凭证：{{ review.completion.evidence }}</template>
      </div>

      <details class="history-box">
        <summary>流转记录（{{ review.history.length }}）</summary>
        <ol class="history-list">
          <li v-for="(event, i) in review.history" :key="i">
            <span class="muted">{{ formatTime(event.at) }}</span> {{ event.actor }} · {{ event.action }} — {{ event.detail }}
          </li>
        </ol>
      </details>
    </article>

    <p v-if="message" class="board-message" :class="messageClass" data-testid="review-message">{{ message }}</p>

    <div v-if="modal.open" class="modal-backdrop" data-testid="review-modal">
      <form class="modal" @submit.prevent="submitModal">
        <h3>{{ modalTitle }}</h3>
        <p class="muted">复查 {{ modal.review?.receiptNo }} · 接头 {{ modal.review?.spliceNo }}（{{ modal.review?.segmentId }}）</p>

        <template v-if="modal.type === 'claim'">
          <label class="create-field">
            <span>测试员姓名</span>
            <input v-model="modal.fields.tester" data-testid="modal-tester" required />
          </label>
        </template>

        <template v-else-if="modal.type === 'correct'">
          <label class="create-field">
            <span>更正后有效读数（dB）</span>
            <input v-model="modal.fields.loss" data-testid="modal-loss" inputmode="decimal" required />
          </label>
          <label class="create-field">
            <span>更正人</span>
            <input v-model="modal.fields.recorder" data-testid="modal-recorder" required />
          </label>
        </template>

        <template v-else-if="modal.type === 'supplement'">
          <label class="create-field">
            <span>补证人</span>
            <input v-model="modal.fields.recorder" data-testid="modal-recorder" required />
          </label>
          <label class="create-field">
            <span>现场核对说明（补证）</span>
            <input v-model="modal.fields.evidence" data-testid="modal-evidence" required />
          </label>
        </template>

        <template v-else-if="modal.type === 'complete'">
          <label class="create-field">
            <span>测试员姓名（须与接手人一致）</span>
            <input v-model="modal.fields.tester" data-testid="modal-tester" required />
          </label>
          <label class="create-field">
            <span>办理方式</span>
            <select v-model="modal.fields.result" data-testid="modal-result">
              <option value="确认更正">确认更正（测试工作台已查证同一接头的更正读数）</option>
              <option value="现场补证">现场补证（仍需现场重新核对）</option>
            </select>
          </label>
          <label class="create-field">
            <span>现场核对说明（现场补证必填）</span>
            <input v-model="modal.fields.evidence" data-testid="modal-evidence" />
          </label>
          <p class="muted">
            办理依据：接头 {{ modal.review?.spliceNo }} 当前有效读数
            {{ activeLoss(modal.review) }} dB；同区段另一接头的读数不能抵充。
          </p>
        </template>

        <div class="page-actions">
          <button class="btn" type="button" @click="modal.open = false">取消</button>
          <button class="btn primary" type="submit" data-testid="modal-submit">确认办理</button>
        </div>
      </form>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { useRoute } from 'vue-router'

import {
  allReviews,
  claimReview,
  completeReview,
  correctSpliceReading,
  findReview,
  supplementReview,
} from '@/api/review-service'
import { activeReading, type ReviewResult, type SpliceReview } from '@/domain/splice-review'

const props = defineProps<{ mode: 'splice' | 'ot' }>()
const emit = defineEmits<{ (event: 'changed'): void }>()

const route = useRoute()
const reviews = ref<SpliceReview[]>([])
const lookupNo = ref(typeof route.query.receipt === 'string' ? route.query.receipt : '')
const message = ref('')
const messageClass = ref('muted')

type ModalType = 'claim' | 'correct' | 'supplement' | 'complete'
const modal = reactive<{
  open: boolean
  type: ModalType
  review: SpliceReview | null
  fields: { tester: string; loss: string; recorder: string; evidence: string; result: ReviewResult }
}>({
  open: false,
  type: 'claim',
  review: null,
  fields: { tester: '', loss: '', recorder: '', evidence: '', result: '确认更正' },
})

const modalTitle = computed(() => {
  switch (modal.type) {
    case 'claim':
      return '接手复查'
    case 'correct':
      return '更正接头有效读数'
    case 'supplement':
      return '接回复查并补证'
    case 'complete':
      return '执行测试并办结'
  }
})

function refresh() {
  reviews.value = allReviews()
}

const openCount = computed(() => reviews.value.filter((review) => review.status !== '已完成').length)
const doneCount = computed(() => reviews.value.filter((review) => review.status === '已完成').length)

const displayedReviews = computed(() => {
  const keyword = lookupNo.value.trim()
  const source = keyword ? reviews.value.filter((review) => review.receiptNo === keyword) : [...reviews.value]
  const rank: Record<string, number> = { 复查中: 0, 待复查: 1, 已完成: 2 }
  return source.sort((a, b) => rank[a.status] - rank[b.status] || a.id - b.id)
})

function lookup() {
  message.value = ''
  const keyword = lookupNo.value.trim()
  if (!keyword) {
    refresh()
    return
  }
  const review = findReview(keyword)
  if (!review) {
    message.value = `没有接手号为 ${keyword} 的复查记录`
    messageClass.value = 'error-text'
  } else {
    message.value = `接手号 ${keyword} 对应复查当前状态：${review.status}`
    messageClass.value = 'ok-text'
  }
  refresh()
}

function clearLookup() {
  lookupNo.value = ''
  message.value = ''
  refresh()
}

function openModal(type: ModalType, review: SpliceReview) {
  modal.type = type
  modal.review = review
  modal.fields = {
    tester: review.claim?.tester ?? '',
    loss: activeReading(review)?.loss ?? '',
    recorder: '',
    evidence: '',
    result: '确认更正',
  }
  modal.open = true
}

function activeLoss(review: SpliceReview | null): string {
  return review ? activeReading(review)?.loss ?? '—' : '—'
}

function submitModal() {
  if (!modal.review) return
  const receiptNo = modal.review.receiptNo
  let ok = false
  let text = ''
  if (modal.type === 'claim') {
    const result = claimReview(receiptNo, modal.fields.tester)
    ok = result.ok
    text = result.message
  } else if (modal.type === 'correct') {
    const result = correctSpliceReading({ receiptNo, loss: modal.fields.loss, recorder: modal.fields.recorder })
    ok = result.ok
    text = result.message
  } else if (modal.type === 'supplement') {
    const result = supplementReview({
      receiptNo,
      recorder: modal.fields.recorder,
      evidence: modal.fields.evidence,
    })
    ok = result.ok
    text = result.message
  } else {
    const result = completeReview({
      receiptNo,
      tester: modal.fields.tester,
      result: modal.fields.result,
      evidence: modal.fields.evidence,
    })
    ok = result.ok
    text = result.message
  }
  modal.open = ok
  message.value = text
  messageClass.value = ok ? 'ok-text' : 'error-text'
  refresh()
  if (ok) emit('changed')
}

function formatTime(value: string): string {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

onMounted(refresh)
defineExpose({ refresh })
</script>

<style scoped>
.review-board {
  background: #fff;
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 14px 16px;
  margin: 16px 0;
}
.board-head {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  align-items: flex-start;
  flex-wrap: wrap;
}
.board-head h3 {
  margin: 0 0 4px;
  font-size: 16px;
}
.muted {
  color: var(--muted);
  font-size: 12px;
}
.lookup-bar {
  display: flex;
  gap: 10px;
  align-items: flex-end;
  flex-wrap: wrap;
  margin: 10px 0;
}
.lookup-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 12px;
  color: var(--muted);
}
.lookup-field input {
  padding: 8px;
  border: 1px solid #9eafa4;
  border-radius: 6px;
  min-width: 180px;
}
.lookup-count {
  align-self: center;
}
.empty-tip {
  color: var(--muted);
  font-size: 13px;
}
.review-card {
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 12px;
  margin-bottom: 12px;
  background: #fafbfc;
}
.review-card[data-status='复查中'] {
  border-color: #3b82f6;
}
.review-card[data-status='已完成'] {
  border-color: #22c55e;
  background: #f4fbf6;
}
.review-summary {
  display: flex;
  gap: 14px;
  align-items: center;
  flex-wrap: wrap;
}
.review-id {
  display: flex;
  align-items: center;
  gap: 8px;
}
.status-badge {
  background: #e6ede7;
  border-radius: 999px;
  padding: 2px 10px;
  font-size: 12px;
}
.review-target {
  display: flex;
  gap: 14px;
  font-size: 13px;
  flex: 1 1 220px;
}
.review-actions {
  display: flex;
  gap: 8px;
  align-items: center;
  flex-wrap: wrap;
}
.done-tag {
  color: #175849;
  font-weight: 600;
  font-size: 13px;
}
.reason-line {
  font-size: 13px;
  margin: 8px 0;
}
.reading-table {
  margin: 8px 0;
}
.stale-reading td {
  color: var(--muted);
  text-decoration: line-through;
}
.claim-line {
  margin: 6px 0;
}
.completion-box {
  background: #eef7f0;
  border: 1px solid #b7dcc2;
  border-radius: 6px;
  padding: 8px 10px;
  font-size: 13px;
  margin: 8px 0;
}
.history-box {
  margin-top: 6px;
}
.history-box summary {
  cursor: pointer;
  font-size: 13px;
  font-weight: 600;
}
.history-list {
  margin: 8px 0 0;
  padding-left: 18px;
  font-size: 12px;
  display: grid;
  gap: 4px;
}
.board-message {
  font-size: 13px;
}
.ok-text {
  color: #175849;
}
.error-text {
  color: #b42318;
}
.create-field select {
  width: 100%;
  padding: 8px;
  border: 1px solid var(--border);
  border-radius: 6px;
}
</style>
