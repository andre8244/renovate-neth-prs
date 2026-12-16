<script setup lang="ts">
// The pull requests of one update, with what the merge does to each of them:
// merge the ready ones, update the ones behind their base branch, skip the
// rest. The list is read again from GitHub every time the drawer opens.
// Opened from one pull request, it merges all the similar ones or only that one.

import { computed, ref, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { FontAwesomeIcon } from '@fortawesome/vue-fontawesome'
import { faArrowUpRightFromSquare } from '@fortawesome/free-solid-svg-icons'
import {
  NeBadgeV2,
  NeButton,
  NeInlineNotification,
  NeRadioSelection,
  NeSideDrawer,
  NeSkeleton,
  type NeBadgeV2Kind,
} from '@nethesis/vue-components'
import { RateLimitError, ResponseError, UnauthorizedError } from '@/lib/github'
import {
  fetchMergeDetails,
  mergeOne,
  mergeStatus,
  needsApproval,
  updateBranch,
  type MergeDetails,
  type MergeResult,
  type MergeStatus,
} from '@/lib/merge'
import type { PullRequest } from '@/lib/pullRequests'

const { isShown, update, pullRequests, pullRequest, token, viewer } = defineProps<{
  isShown: boolean
  update: string
  pullRequests: PullRequest[]
  // the pull request the drawer opened from, one of pullRequests
  pullRequest?: PullRequest
  token: string
  // the GitHub account of the token
  viewer: string
}>()

const emit = defineEmits<{
  close: []
  // the URLs of the pull requests merged
  done: [merged: string[]]
}>()

const { t } = useI18n()

// GitHub limits how many changes an account makes in a minute
const PAUSE_MS = 1000

type Phase = 'loading' | 'error' | 'ready' | 'running' | 'done'
type RowResult = { kind: 'working' } | { kind: 'updating' } | MergeResult

const phase = ref<Phase>('loading')
// the pull requests when the drawer opened: the page may refresh its own list meanwhile
const items = shallowRef<PullRequest[]>([])
const details = shallowRef(new Map<string, MergeDetails | null>())
const results = shallowRef(new Map<string, RowResult>())
const loadError = shallowRef<unknown>(null)
let controller: AbortController | null = null

type Scope = 'similar' | 'one'

// the pull request the drawer opened from, when the update has others
const origin = shallowRef<PullRequest | null>(null)
const scope = ref<Scope>('similar')

const scopeOptions = computed(() => [
  {
    id: 'similar',
    label: t('merge.scope_similar', { count: items.value.length }),
  },
  {
    id: 'one',
    label: t('merge.scope_one'),
  },
])

async function load() {
  controller?.abort()
  const ownController = new AbortController()
  controller = ownController
  phase.value = 'loading'
  results.value = new Map()
  try {
    details.value = await fetchMergeDetails(items.value, token, ownController.signal)
    phase.value = 'ready'
  } catch (error) {
    if (!ownController.signal.aborted) {
      loadError.value = error
      phase.value = 'error'
    }
  }
}

watch(
  () => isShown,
  (shown) => {
    if (shown) {
      items.value = [...pullRequests]
      origin.value = pullRequest && pullRequests.length > 1 ? pullRequest : null
      scope.value = 'similar'
      void load()
    } else {
      controller?.abort()
    }
  },
  { immediate: true },
)

// the pull requests to merge: all of them, or only the one the drawer opened from
const scopedItems = computed(() =>
  origin.value && scope.value === 'one'
    ? items.value.filter((item) => item.url === origin.value?.url)
    : items.value,
)

const rows = computed(() =>
  scopedItems.value.map((pullRequest) => {
    const rowDetails = details.value.get(pullRequest.url) ?? null
    const status = mergeStatus(rowDetails)
    return {
      pullRequest,
      details: rowDetails,
      status,
      approve: status === 'ready' && !!rowDetails && needsApproval(rowDetails, viewer),
      result: results.value.get(pullRequest.url),
    }
  }),
)

const readyRows = computed(() => rows.value.filter((row) => row.status === 'ready'))
const behindRows = computed(() => rows.value.filter((row) => row.status === 'behind'))

const counts = computed(() => {
  const all = [...results.value.values()]
  const merged = all.filter((result) => result.kind === 'merged').length
  const updated = all.filter((result) => result.kind === 'updated').length
  const failed = all.filter((result) => result.kind === 'failed').length
  return {
    merged,
    updated,
    failed,
    skipped: scopedItems.value.length - merged - updated - failed,
    done: all.filter((result) => result.kind !== 'working' && result.kind !== 'updating').length,
  }
})

const statusText = computed(() => {
  if (phase.value === 'loading') {
    return t('merge.loading')
  }
  if (phase.value === 'ready') {
    return t('merge.summary', {
      ready: readyRows.value.length,
      behind: behindRows.value.length,
      skipped: rows.value.length - readyRows.value.length - behindRows.value.length,
    })
  }
  if (phase.value === 'running') {
    return t('merge.progress', {
      done: counts.value.done,
      total: readyRows.value.length + behindRows.value.length,
    })
  }
  if (phase.value === 'done') {
    return t('merge.result', counts.value)
  }
  return ''
})

const primaryLabel = computed(() =>
  readyRows.value.length || !behindRows.value.length
    ? t('merge.merge')
    : t('merge.update_branches'),
)

function setResult(url: string, result: RowResult) {
  results.value = new Map(results.value).set(url, result)
}

function pause() {
  return new Promise((resolve) => setTimeout(resolve, PAUSE_MS))
}

async function run() {
  const toUpdate = behindRows.value
  const toMerge = readyRows.value
  phase.value = 'running'
  let first = true
  for (const row of toUpdate) {
    if (!first) {
      await pause()
    }
    first = false
    setResult(row.pullRequest.url, { kind: 'updating' })
    setResult(row.pullRequest.url, await updateBranch(row.pullRequest, row.details!, token))
  }
  for (const row of toMerge) {
    if (!first) {
      await pause()
    }
    first = false
    setResult(row.pullRequest.url, { kind: 'working' })
    setResult(row.pullRequest.url, await mergeOne(row.pullRequest, viewer, token))
  }
  phase.value = 'done'
  emit(
    'done',
    [...results.value].filter(([, result]) => result.kind === 'merged').map(([url]) => url),
  )
}

function close() {
  // an interrupted run would leave the results unknown
  if (phase.value !== 'running') {
    emit('close')
  }
}

const timeFormat = new Intl.DateTimeFormat(navigator.language, {
  timeStyle: 'short',
})

function errorText(error: unknown): string {
  if (error instanceof RateLimitError) {
    return t('merge.rate_limit', { time: timeFormat.format(error.resetAt) })
  }
  if (error instanceof UnauthorizedError) {
    return t('states.token_refused')
  }
  if (error instanceof ResponseError) {
    // a pull request that changes a GitHub Actions workflow, with a token without that scope
    if (error.status === 403 && /\bworkflow\b.*\bscope\b/.test(error.apiMessage)) {
      return t('merge.workflow_scope')
    }
    // a message about the pull request, such as a merge method the repository refuses
    if (error.status < 500 && error.apiMessage) {
      return error.apiMessage.charAt(0).toUpperCase() + error.apiMessage.slice(1)
    }
    return t('states.something_went_wrong')
  }
  return t('merge.network_error')
}

const STATUS_KINDS: Record<MergeStatus, NeBadgeV2Kind> = {
  ready: 'green',
  behind: 'blue',
  pending: 'amber',
  failing: 'rose',
  conflict: 'rose',
  noChecks: 'gray',
  draft: 'gray',
  closed: 'gray',
  unknown: 'gray',
  unavailable: 'gray',
}

const RESULT_KINDS: Record<RowResult['kind'], NeBadgeV2Kind> = {
  working: 'gray',
  updating: 'gray',
  merged: 'green',
  updated: 'blue',
  failed: 'rose',
  skipped: 'gray',
}

type Row = (typeof rows.value)[number]

function badge(row: Row): { kind: NeBadgeV2Kind; text: string } {
  if (row.result) {
    return {
      kind: RESULT_KINDS[row.result.kind],
      text: t(`merge.result_status.${row.result.kind}`),
    }
  }
  return {
    kind: STATUS_KINDS[row.status],
    text: t(`merge.status.${row.status}`),
  }
}

function note(row: Row): string {
  const result = row.result
  if (!result) {
    if (row.approve) {
      return t('merge.will_approve')
    }
    return row.status === 'behind' ? t('merge.will_update') : ''
  }
  if (result.kind === 'failed') {
    return errorText(result.error)
  }
  if (result.kind === 'skipped') {
    return t(`merge.status.${result.status}`)
  }
  if (result.kind === 'merged' && !result.branchDeleted && row.details?.sameRepository) {
    return t('merge.branch_not_deleted')
  }
  return ''
}
</script>

<template>
  <NeSideDrawer
    :is-shown="isShown"
    :title="t('merge.title')"
    :close-aria-label="t('common.close')"
    @close="close"
  >
    <div class="flex flex-col gap-6">
      <div>
        <p class="mb-2 font-medium">{{ update }}</p>
        <p class="text-tertiary-neutral">{{ t('merge.description') }}</p>
      </div>

      <NeInlineNotification
        v-if="phase === 'error'"
        kind="error"
        :title="t('merge.cannot_retrieve')"
        :description="errorText(loadError)"
      />

      <NeRadioSelection
        v-if="origin && phase !== 'error'"
        v-model="scope"
        :label="t('merge.scope')"
        :options="scopeOptions"
        :disabled="phase === 'running' || phase === 'done'"
      />

      <!-- always in the page, so that screen readers announce each change -->
      <p role="status" :class="phase === 'loading' ? 'sr-only' : 'text-tertiary-neutral'">
        {{ statusText }}
      </p>

      <NeSkeleton v-if="phase === 'loading'" :lines="6" />

      <ul
        v-else-if="phase !== 'error'"
        class="divide-y divide-gray-200 border-t border-gray-200 dark:divide-gray-700 dark:border-gray-700"
      >
        <li
          v-for="row in rows"
          :key="row.pullRequest.url"
          class="flex items-start justify-between gap-4 py-3"
        >
          <div class="min-w-0">
            <a
              :href="row.pullRequest.url"
              target="_blank"
              rel="noopener noreferrer"
              class="text-primary-700 dark:text-primary-500 focus-visible:ring-primary-500 dark:focus-visible:ring-primary-300 rounded-sm wrap-break-word hover:underline focus:outline-hidden focus-visible:ring-2"
            >
              {{ row.pullRequest.repository }}
              <span class="text-tertiary-neutral whitespace-nowrap">
                #{{ row.pullRequest.number }}
                <FontAwesomeIcon
                  :icon="faArrowUpRightFromSquare"
                  class="ml-0.5 size-3"
                  aria-hidden="true"
                />
              </span>
              <span class="sr-only">({{ t('table.opens_in_new_tab') }})</span>
            </a>
            <p v-if="note(row)" class="text-tertiary-neutral mt-1 text-sm">
              {{ note(row) }}
            </p>
          </div>
          <NeBadgeV2 :kind="badge(row).kind" size="xs" class="shrink-0">
            {{ badge(row).text }}
          </NeBadgeV2>
        </li>
      </ul>

      <!-- footer -->
      <div>
        <hr class="mb-8 border-gray-200 dark:border-gray-700" />
        <div class="flex justify-end gap-3">
          <template v-if="phase === 'ready' || phase === 'running'">
            <NeButton kind="tertiary" size="lg" :disabled="phase === 'running'" @click="close">
              {{ t('common.cancel') }}
            </NeButton>
            <NeButton
              kind="primary"
              size="lg"
              :loading="phase === 'running'"
              :disabled="phase === 'running' || (!readyRows.length && !behindRows.length)"
              @click="run"
            >
              {{ primaryLabel }}
            </NeButton>
          </template>
          <NeButton v-else kind="secondary" size="lg" @click="close">
            {{ t('common.close') }}
          </NeButton>
        </div>
      </div>
    </div>
  </NeSideDrawer>
</template>
