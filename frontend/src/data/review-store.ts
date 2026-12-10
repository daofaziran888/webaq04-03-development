import type { SpliceReview } from '@/domain/splice-review'

// 复查待办独立存一份，不占用业务记录的 entries 存储，保证既有接头记录完全兼容。
const STORAGE_KEY = 'fiber-patrol-desk:splice-reviews'

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function readStorage(): SpliceReview[] {
  if (typeof window === 'undefined' || !window.localStorage) {
    return []
  }
  const raw = window.localStorage.getItem(STORAGE_KEY)
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? (parsed as SpliceReview[]) : []
  } catch {
    return []
  }
}

let cache: SpliceReview[] | null = null

// 整页卸载前把内存缓存回写一次，避免刷新瞬间与其他存储键的重新播种互相覆盖。
if (typeof window !== 'undefined' && window.addEventListener) {
  window.addEventListener('beforeunload', () => {
    if (cache !== null && window.localStorage) {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(cache))
    }
  })
}

export function listReviews(): SpliceReview[] {
  if (cache === null) {
    cache = readStorage()
  }
  return cache
}

export function saveReviews(reviews: SpliceReview[]): void {
  cache = clone(reviews)
  if (typeof window !== 'undefined' && window.localStorage) {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(cache))
  }
}

export function resetReviews(): SpliceReview[] {
  cache = []
  if (typeof window !== 'undefined' && window.localStorage) {
    window.localStorage.removeItem(STORAGE_KEY)
  }
  return cache
}

export function reviewStorageKey(): string {
  return STORAGE_KEY
}
