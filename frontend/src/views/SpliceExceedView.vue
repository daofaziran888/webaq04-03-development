<template>
  <section class="page" data-module="splice-exceed">
    <header class="page-head">
      <div>
        <h2>接头熔接损耗超标查证</h2>
        <p class="page-desc">列出实际接头及有效读数，超标接头置顶；打开超标原因即可生成光时域测试复查待办。</p>
      </div>
      <div class="page-actions">
        <RouterLink class="btn" :to="{ path: '/splice' }">返回接头工作台</RouterLink>
        <RouterLink class="btn primary" :to="{ path: '/ot' }">前往光时域测试</RouterLink>
      </div>
    </header>

    <div class="stat-row">
      <article class="stat-card">
        <span class="stat-label">接头总数</span>
        <strong class="stat-value" data-testid="stat-total">{{ view.total }}</strong>
      </article>
      <article class="stat-card">
        <span class="stat-label">有效读数</span>
        <strong class="stat-value" data-testid="stat-effective">{{ view.effectiveReadings.length }}</strong>
      </article>
      <article class="stat-card">
        <span class="stat-label">超标接头（&gt;{{ limit }} dB）</span>
        <strong class="stat-value" data-testid="stat-exceeded">{{ view.exceededReadings.length }}</strong>
      </article>
      <article class="stat-card">
        <span class="stat-label">无效读数</span>
        <strong class="stat-value" data-testid="stat-invalid">{{ view.invalidReadings.length }}</strong>
      </article>
    </div>

    <!-- 超标查证区：紧跟概览卡片置顶，保证窄视口下 900px 内可发起复查 -->
    <section class="exceed-section" data-testid="exceed-section">
      <h3 class="section-title">超标接头查证（{{ view.exceededReadings.length }}）</h3>
      <p v-if="!view.exceededReadings.length" class="empty-tip">当前没有熔接损耗超标的接头有效读数。</p>
      <article
        v-for="(item, index) in view.exceededReadings"
        :key="item.spliceId"
        class="exceed-card"
        :data-testid="`exceed-card-${item.spliceId}`"
      >
        <div class="exceed-main">
          <div class="exceed-id">
            <strong data-testid="exceed-splice-no">{{ item.spliceNo }}</strong>
            <span class="muted">归属区段 {{ item.segmentId }} · {{ item.location || '位置未登记' }}</span>
          </div>
          <div class="exceed-loss">
            <span class="loss-value error-text" data-testid="exceed-loss">{{ item.lossText }} dB</span>
            <span class="muted">阈值 {{ limit }} dB</span>
          </div>
          <button
            class="btn"
            type="button"
            :data-testid="`open-reason-${item.spliceId}`"
            @click="toggleReason(item.spliceId)"
          >
            {{ openReasons.has(item.spliceId) ? '收起超标原因' : '打开超标原因' }}
          </button>
        </div>
        <div v-if="openReasons.has(item.spliceId)" class="reason-panel" :data-testid="`reason-panel-${item.spliceId}`">
          <p class="reason-text">{{ reasonText(item) }}</p>
          <button
            class="btn primary"
            type="button"
            :data-testid="`start-review-${item.spliceId}`"
            @click="startReview(item.spliceId)"
          >
            发起光时域测试复查
          </button>
          <span v-if="receiptOf(item.spliceId)" class="receipt-hint" :data-testid="`receipt-${item.spliceId}`">
            已生成待办，接手号 {{ receiptOf(item.spliceId) }}
          </span>
        </div>
      </article>
      <p v-if="indexHint" class="first-hint">首条超标接头默认展开原因，无需滚动即可发起复查。</p>
    </section>

    <details class="flow-section">
      <summary>全部有效读数（{{ view.effectiveReadings.length }}）</summary>
      <div class="table-scroll">
        <table class="data-table">
          <thead>
            <tr><th>接头编号</th><th>归属区段</th><th>接头位置</th><th>熔接损耗(dB)</th><th>判定</th></tr>
          </thead>
          <tbody>
            <tr v-for="item in view.effectiveReadings" :key="item.spliceId" :data-testid="`effective-row-${item.spliceId}`">
              <td>{{ item.spliceNo }}</td>
              <td>{{ item.segmentId }}</td>
              <td>{{ item.location || '—' }}</td>
              <td>{{ item.lossText }}</td>
              <td :class="item.exceeded ? 'error-text' : ''">{{ item.exceeded ? '超标' : '正常' }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </details>

    <details class="flow-section">
      <summary>无效读数（{{ view.invalidReadings.length }}，空白或非数字，不参与超标判定）</summary>
      <div class="table-scroll">
        <table class="data-table">
          <thead>
            <tr><th>接头编号</th><th>归属区段</th><th>接头位置</th><th>原始熔接损耗</th></tr>
          </thead>
          <tbody>
            <tr v-for="item in view.invalidReadings" :key="item.spliceId" :data-testid="`invalid-row-${item.spliceId}`">
              <td>{{ item.spliceNo }}</td>
              <td>{{ item.segmentId }}</td>
              <td>{{ item.location || '—' }}</td>
              <td>{{ item.lossText === '' ? '（空白）' : item.lossText }}</td>
            </tr>
            <tr v-if="!view.invalidReadings.length"><td colspan="4" class="empty-state">无无效读数</td></tr>
          </tbody>
        </table>
      </div>
    </details>

    <footer class="page-foot">
      <span data-testid="action-message" :class="messageClass">{{ message }}</span>
    </footer>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'

import { exceedView, openReviewFromExceed, allReviews } from '@/api/review-service'
import { SPLICE_LOSS_LIMIT_DB, type ExceedView, type SpliceReading } from '@/domain/splice-review'

const limit = SPLICE_LOSS_LIMIT_DB
const view = ref<ExceedView>({ total: 0, effectiveReadings: [], exceededReadings: [], invalidReadings: [] })
const openReasons = ref<Set<number>>(new Set())
const message = ref('数据来自接头记录的当前有效读数')
const messageClass = ref('muted')
const receiptMap = ref<Map<number, string>>(new Map())

const indexHint = computed(() => view.value.exceededReadings.length > 0)

function refresh() {
  view.value = exceedView()
  receiptMap.value = new Map(
    allReviews()
      .filter((review) => review.status !== '已完成')
      .map((review) => [review.spliceId, review.receiptNo]),
  )
  // 首条超标接头默认展开，保证文档顶部 900px 内就能发起复查。
  if (view.value.exceededReadings.length && !openReasons.value.size) {
    openReasons.value = new Set([view.value.exceededReadings[0].spliceId])
  }
}

function toggleReason(spliceId: number) {
  const next = new Set(openReasons.value)
  if (next.has(spliceId)) next.delete(spliceId)
  else next.add(spliceId)
  openReasons.value = next
}

function reasonText(item: SpliceReading): string {
  return `接头 ${item.spliceNo}（区段 ${item.segmentId}）实际熔接损耗读数 ${item.lossText} dB，超过 ${SPLICE_LOSS_LIMIT_DB} dB 阈值，需由光时域测试按同一接头、同一区段复查核定。`
}

function receiptOf(spliceId: number): string | undefined {
  return receiptMap.value.get(spliceId)
}

function startReview(spliceId: number) {
  const result = openReviewFromExceed(spliceId)
  message.value = result.message
  messageClass.value = result.ok ? 'ok-text' : 'error-text'
  refresh()
}

onMounted(refresh)
</script>

<style scoped>
.exceed-section {
  background: #fff;
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 14px 16px;
  margin: 14px 0;
}
.section-title {
  margin: 0 0 10px;
  font-size: 16px;
}
.exceed-card {
  border: 1px solid #e3b7b0;
  border-radius: 8px;
  padding: 10px 12px;
  margin-bottom: 10px;
  background: #fdf6f5;
}
.exceed-main {
  display: flex;
  align-items: center;
  gap: 14px;
  flex-wrap: wrap;
}
.exceed-id {
  display: flex;
  flex-direction: column;
  gap: 2px;
  flex: 1 1 220px;
}
.exceed-loss {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.loss-value {
  font-size: 18px;
  font-weight: 700;
}
.muted {
  color: var(--muted);
  font-size: 12px;
}
.reason-panel {
  margin-top: 10px;
  padding: 10px 12px;
  background: #fff;
  border: 1px dashed #cfdbd5;
  border-radius: 6px;
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}
.reason-text {
  margin: 0;
  font-size: 13px;
  flex: 1 1 260px;
}
.receipt-hint {
  font-size: 13px;
  color: #175849;
  font-weight: 600;
}
.empty-tip {
  color: var(--muted);
  font-size: 13px;
}
.first-hint {
  margin: 4px 0 0;
  font-size: 12px;
  color: var(--muted);
}
.ok-text {
  color: #175849;
}
.error-text {
  color: #b42318;
}
.flow-section {
  background: #fff;
  border: 1px solid var(--border);
  border-radius: 10px;
  margin-bottom: 12px;
  padding: 0;
}
.flow-section summary {
  padding: 12px 16px;
  cursor: pointer;
  font-weight: 600;
  font-size: 14px;
}
</style>
