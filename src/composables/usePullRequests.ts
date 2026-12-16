// Loads the pull requests of the search query, keeps the last result in the
// browser so that the page opens with data, and refreshes it while the page
// is visible. With a token, the search also sees private repositories.

import { onBeforeUnmount, onMounted, ref, shallowRef, toValue, watch, type MaybeRefOrGetter } from 'vue'
import {
  fetchPullRequests,
  RateLimitError,
  ResponseError,
  UnauthorizedError,
  type FetchResult,
} from '@/lib/github'

const CACHE_KEY = 'renovate-neth-prs:cache:v1'
// how often the page checks whether the data is due for a refresh
const CHECK_INTERVAL_MS = 30_000

export type LoadError =
  | { kind: 'rateLimit'; resetAt: Date }
  | { kind: 'network' }
  | { kind: 'server'; status: number }
  | { kind: 'unauthorized' }

// authenticated: the result may hold private repositories, shown only while there is a token
type CachedResult = FetchResult & { query: string; authenticated: boolean; fetchedAt: string }

function readCache(query: string, authenticated: boolean): CachedResult | null {
  try {
    const cached = JSON.parse(localStorage.getItem(CACHE_KEY) ?? 'null') as CachedResult | null
    return cached?.query === query &&
      cached.authenticated === authenticated &&
      Array.isArray(cached.pullRequests)
      ? cached
      : null
  } catch {
    return null
  }
}

function writeCache(result: CachedResult): void {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(result))
  } catch {
    // storage full or unavailable: the next visit loads from GitHub
  }
}

export function usePullRequests(
  query: MaybeRefOrGetter<string>,
  refreshMinutes: MaybeRefOrGetter<number>,
  token: MaybeRefOrGetter<string | undefined>,
) {
  const data = shallowRef<CachedResult | null>(null)
  const loading = ref(false)
  const error = shallowRef<LoadError | null>(null)
  let controller: AbortController | null = null
  let timer: ReturnType<typeof setInterval> | undefined

  async function refresh(): Promise<void> {
    const currentQuery = toValue(query)
    const currentToken = toValue(token)
    controller?.abort()
    const ownController = new AbortController()
    controller = ownController
    loading.value = true
    try {
      const result = await fetchPullRequests(currentQuery, currentToken, ownController.signal)
      const cached = {
        ...result,
        query: currentQuery,
        authenticated: !!currentToken,
        fetchedAt: new Date().toISOString(),
      }
      data.value = cached
      error.value = null
      writeCache(cached)
    } catch (caught) {
      if (ownController.signal.aborted) {
        return
      }
      if (caught instanceof UnauthorizedError) {
        error.value = { kind: 'unauthorized' }
      } else if (caught instanceof RateLimitError) {
        error.value = { kind: 'rateLimit', resetAt: caught.resetAt }
      } else if (caught instanceof ResponseError) {
        error.value = { kind: 'server', status: caught.status }
      } else {
        error.value = { kind: 'network' }
      }
    } finally {
      if (controller === ownController) {
        loading.value = false
        controller = null
      }
    }
  }

  function isDue(): boolean {
    if (loading.value || document.visibilityState !== 'visible') {
      return false
    }
    if (error.value?.kind === 'unauthorized') {
      // the same token fails again: wait for a new one
      return false
    }
    if (error.value?.kind === 'rateLimit') {
      return Date.now() >= error.value.resetAt.getTime()
    }
    if (error.value) {
      // retry a failed load at the next check
      return true
    }
    if (!data.value) {
      return true
    }
    const age = Date.now() - new Date(data.value.fetchedAt).getTime()
    return age >= toValue(refreshMinutes) * 60_000
  }

  function refreshIfDue(): void {
    if (isDue()) {
      void refresh()
    }
  }

  function load(): void {
    data.value = readCache(toValue(query), !!toValue(token))
    error.value = null
    refreshIfDue()
  }

  watch([() => toValue(query), () => toValue(token)], load)

  onMounted(() => {
    load()
    timer = setInterval(refreshIfDue, CHECK_INTERVAL_MS)
    document.addEventListener('visibilitychange', refreshIfDue)
  })

  onBeforeUnmount(() => {
    clearInterval(timer)
    document.removeEventListener('visibilitychange', refreshIfDue)
    controller?.abort()
  })

  return { data, loading, error, refresh }
}
