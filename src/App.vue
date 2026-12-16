<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { FontAwesomeIcon } from '@fortawesome/vue-fontawesome'
import {
  faArrowsRotate,
  faArrowUpRightFromSquare,
  faChevronDown,
  faCheck,
  faChevronUp,
  faCodeMerge,
  faCodePullRequest,
  faGear,
  faMagnifyingGlass,
  faTriangleExclamation,
} from '@fortawesome/free-solid-svg-icons'
import {
  NeBadgeV2,
  NeButton,
  NeDropdown,
  NeDropdownFilterV2,
  NeEmptyState,
  NeHeading,
  NeInlineNotification,
  NePaginator,
  NeSortDropdown,
  NeTable,
  NeTableBody,
  NeTableCell,
  NeTableHead,
  NeTableHeadCell,
  NeTableRow,
  NeTextInput,
  NeToggle,
  getJsonFromStorage,
  saveToStorage,
  type NeDropdownFilterV2Option,
  type NeDropdownItem,
  type SortEvent,
} from '@nethesis/vue-components'
import MergeDrawer from '@/components/MergeDrawer.vue'
import SettingsDrawer from '@/components/SettingsDrawer.vue'
import ToastArea from '@/components/ToastArea.vue'
import UpdatingTableContainer from '@/components/UpdatingTableContainer.vue'
import { usePullRequests } from '@/composables/usePullRequests'
import { useToasts } from '@/composables/useToasts'
import {
  ageInDays,
  compareGroups,
  comparePullRequests,
  groupByUpdate,
  isExcluded,
  matchesText,
  updateOf,
  type GroupSortKey,
  type PullRequest,
  type SortKey,
  type UpdateGroup,
} from '@/lib/pullRequests'
import {
  SETTINGS_HASH_PREFIX,
  loadSettings,
  saveSettings,
  searchQuery,
  settingsFromHash,
  type Settings,
} from '@/lib/settings'
import {
  hiddenReason,
  hidePullRequest,
  hideUpdate,
  loadHidden,
  pruneHidden,
  saveHidden,
  unhidePullRequest,
  unhideUpdate,
  updateKey,
} from '@/lib/hidden'
import { auth } from '@/lib/auth'

const { t, locale } = useI18n()
const { show: showToast } = useToasts()

// a toast that reports an action, with a button that undoes it
function showUndoToast(title: string, description: string, undo: () => void) {
  showToast(
    {
      kind: 'success',
      title,
      description,
      firstButtonLabel: t('toast.undo'),
      firstButtonAction: 'undo',
      firstButtonKind: 'tertiary',
    },
    undo,
  )
}

// settings: the saved ones, or the ones of a shared link until they are saved or discarded

const savedSettings = ref<Settings>(loadSettings())
const sharedSettings = ref<Settings | null>(settingsFromHash(window.location.hash))
const settings = computed(() => sharedSettings.value ?? savedSettings.value)
const isShownSettings = ref(false)
// opened from the token badge: the token field gets the focus
const focusTokenOnOpen = ref(false)

function openSettings(focusToken = false) {
  focusTokenOnOpen.value = focusToken
  isShownSettings.value = true
}

function clearHash() {
  if (window.location.hash.startsWith(SETTINGS_HASH_PREFIX)) {
    history.replaceState(null, '', window.location.pathname + window.location.search)
  }
}

function storeSettings(values: Settings) {
  savedSettings.value = values
  sharedSettings.value = null
  saveSettings(values)
  clearHash()
}

function saveFromDrawer(values: Settings) {
  storeSettings(values)
  isShownSettings.value = false
}

// a settings link pasted in the address bar of the open page
window.addEventListener('hashchange', () => {
  const fromHash = settingsFromHash(window.location.hash)
  if (fromHash) {
    sharedSettings.value = fromHash
  }
})

function discardShared() {
  sharedSettings.value = null
  clearHash()
}

// the excluded repositories of the settings shown: the saved ones, or the ones of a shared link
function setExcludedRepositories(change: (repositories: string[]) => string[]) {
  const values = settings.value
  const updated = {
    ...values,
    excludedRepositories: change(values.excludedRepositories),
  }
  if (sharedSettings.value) {
    sharedSettings.value = updated
  } else {
    storeSettings(updated)
  }
}

function excludeRepository(repository: string) {
  setExcludedRepositories((repositories) => [...repositories, repository])
  showUndoToast(
    t('toast.repository_excluded'),
    t('toast.repository_excluded_description', { name: repository }),
    () =>
      setExcludedRepositories((repositories) => repositories.filter((item) => item !== repository)),
  )
}

// data

const query = computed(() => searchQuery(settings.value))
const { data, loading, error, refresh } = usePullRequests(
  query,
  () => settings.value.refreshMinutes,
  () => auth.value?.token,
)

// the search API lists a merged pull request as open for a while: hide the
// ones merged from this page for some minutes
const MERGED_HIDDEN_MS = 10 * 60_000
const recentlyMerged = ref(new Map<string, number>())

function isRecentlyMerged(url: string): boolean {
  const mergedAt = recentlyMerged.value.get(url)
  return mergedAt !== undefined && Date.now() - mergedAt < MERGED_HIDDEN_MS
}

const isFirstLoad = computed(() => !data.value && !error.value)
const now = computed(() => (data.value ? new Date(data.value.fetchedAt) : new Date()))

const loadedPullRequests = computed(() =>
  (data.value?.pullRequests ?? []).filter((pullRequest) => !isRecentlyMerged(pullRequest.url)),
)

const visiblePullRequests = computed(() =>
  loadedPullRequests.value.filter(
    (pullRequest) =>
      !isExcluded(pullRequest, {
        repositories: settings.value.excludedRepositories,
        words: settings.value.excludedWords,
      }),
  ),
)
const hiddenCount = computed(
  () => loadedPullRequests.value.length - visiblePullRequests.value.length,
)

// pull requests and updates hidden by the user, in the browser

const hidden = ref(loadHidden())
watch(hidden, saveHidden)

// a complete load tells which entries can no longer match
watch(data, (value) => {
  if (value && !value.incomplete) {
    hidden.value = pruneHidden(hidden.value, value.pullRequests, new Date())
  }
})

function hideOnePullRequest(pullRequest: PullRequest) {
  hidden.value = hidePullRequest(hidden.value, pullRequest, new Date())
  showUndoToast(
    t('toast.pull_request_hidden'),
    t('toast.pull_request_hidden_description', {
      name: `${pullRequest.repository}#${pullRequest.number}`,
    }),
    () => (hidden.value = unhidePullRequest(hidden.value, pullRequest)),
  )
}

function hideOneUpdate(key: string, name: string) {
  hidden.value = hideUpdate(hidden.value, key, new Date())
  showUndoToast(t('toast.update_hidden'), t('toast.update_hidden_description', { name }), () => {
    hidden.value = unhideUpdate(hidden.value, key)
  })
}

function reasonOf(pullRequest: PullRequest) {
  return hiddenReason(pullRequest, hidden.value)
}

function isHiddenUpdate(group: UpdateGroup): boolean {
  return hidden.value.updates.some((entry) => entry.key === group.key)
}

// shown only with Show hidden: the update is hidden, or each of its pull requests
function isHiddenGroup(group: UpdateGroup): boolean {
  return isHiddenUpdate(group) || group.pullRequests.every((pullRequest) => reasonOf(pullRequest))
}

const hiddenByYouCount = computed(
  () => visiblePullRequests.value.filter((pullRequest) => reasonOf(pullRequest)).length,
)

// view: filters and sorting, kept in the browser for the next visit

type View = {
  grouped: boolean
  sortKey: SortKey
  groupSortKey: GroupSortKey
  sortDescending: boolean
  pageSize: number
}

const VIEW_KEY = 'renovate-neth-prs:view:v1'
const savedView = (getJsonFromStorage(VIEW_KEY) ?? {}) as Partial<View>
const grouped = ref(savedView.grouped ?? false)
const sortKey = ref<SortKey>(savedView.sortKey ?? 'createdAt')
const groupSortKey = ref<GroupSortKey>(savedView.groupSortKey ?? 'createdAt')
const sortDescending = ref(savedView.sortDescending ?? false)
const pageSize = ref(savedView.pageSize ?? 25)

watch([grouped, sortKey, groupSortKey, sortDescending, pageSize], () => {
  saveToStorage(VIEW_KEY, {
    grouped: grouped.value,
    sortKey: sortKey.value,
    groupSortKey: groupSortKey.value,
    sortDescending: sortDescending.value,
    pageSize: pageSize.value,
  } satisfies View)
})

// visibility filter: the pull requests hidden by the user, the others, or all of them

type Visibility = 'notHidden' | 'hidden' | 'all'

const visibilityOptions = computed<NeDropdownFilterV2Option[]>(() => [
  { id: 'notHidden', label: t('toolbar.not_hidden') },
  { id: 'hidden', label: t('toolbar.hidden') },
  { id: 'all', label: t('toolbar.all') },
])

function visibilityOption(id: Visibility): NeDropdownFilterV2Option[] {
  return visibilityOptions.value.filter((option) => option.id === id)
}

const visibilityFilter = ref<NeDropdownFilterV2Option[]>(visibilityOption('notHidden'))
const visibility = computed(() => (visibilityFilter.value[0]?.id ?? 'notHidden') as Visibility)

function showVisibility(id: Visibility) {
  visibilityFilter.value = visibilityOption(id)
}

const shownPullRequests = computed(() => {
  if (visibility.value === 'all') {
    return visiblePullRequests.value
  }
  const wanted = visibility.value === 'hidden'
  return visiblePullRequests.value.filter((pullRequest) => !!reasonOf(pullRequest) === wanted)
})

const textFilter = ref('')
const repositoryFilter = ref<NeDropdownFilterV2Option[]>([])

const repositoryOptions = computed<NeDropdownFilterV2Option[]>(() =>
  [...new Set(shownPullRequests.value.map((pullRequest) => pullRequest.repository))]
    .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }))
    .map((repository) => ({ id: repository, label: repository })),
)

const hasFilters = computed(
  () =>
    textFilter.value.trim() !== '' ||
    repositoryFilter.value.length > 0 ||
    visibility.value !== 'notHidden',
)

function resetFilters() {
  textFilter.value = ''
  repositoryFilter.value = []
  showVisibility('notHidden')
}

const filteredPullRequests = computed(() => {
  const repositories = new Set(repositoryFilter.value.map((option) => option.id))
  return shownPullRequests.value.filter(
    (pullRequest) =>
      (!repositories.size || repositories.has(pullRequest.repository)) &&
      matchesText(pullRequest, textFilter.value),
  )
})

const direction = computed(() => (sortDescending.value ? -1 : 1))

const sortedPullRequests = computed(() =>
  [...filteredPullRequests.value].sort(
    (a, b) => direction.value * comparePullRequests(a, b, sortKey.value),
  ),
)

const sortedGroups = computed(() =>
  groupByUpdate(filteredPullRequests.value).sort(
    (a, b) => direction.value * compareGroups(a, b, groupSortKey.value),
  ),
)

const activeSortKey = computed({
  get: () => (grouped.value ? groupSortKey.value : sortKey.value),
  set: (key: string) => {
    if (grouped.value) {
      groupSortKey.value = key as GroupSortKey
    } else {
      sortKey.value = key as SortKey
    }
  },
})

const sortOptions = computed(() =>
  grouped.value
    ? [
        { id: 'createdAt', label: t('table.opened') },
        { id: 'title', label: t('table.update') },
        { id: 'count', label: t('table.count') },
      ]
    : [
        { id: 'createdAt', label: t('table.opened') },
        { id: 'repository', label: t('table.repository') },
        { id: 'title', label: t('table.pull_request') },
      ],
)

function onSort(payload: SortEvent) {
  activeSortKey.value = payload.key
  sortDescending.value = payload.descending
}

// pagination: of the pull requests, or of the groups

const currentPage = ref(1)
const rowCount = computed(() =>
  grouped.value ? sortedGroups.value.length : sortedPullRequests.value.length,
)
const pageStart = computed(() => (currentPage.value - 1) * pageSize.value)
const pagePullRequests = computed(() =>
  sortedPullRequests.value.slice(pageStart.value, pageStart.value + pageSize.value),
)
const pageGroups = computed(() =>
  sortedGroups.value.slice(pageStart.value, pageStart.value + pageSize.value),
)

// a search, a filter, a sort or a new size brings the table back to its first page
watch(
  [textFilter, repositoryFilter, visibility, grouped, activeSortKey, sortDescending, pageSize],
  () => {
    currentPage.value = 1
  },
)
watch(rowCount, (count) => {
  const lastPage = Math.max(1, Math.ceil(count / pageSize.value))
  if (currentPage.value > lastPage) {
    currentPage.value = lastPage
  }
})

const expandedGroups = ref(new Set<string>())

function toggleGroup(group: UpdateGroup) {
  const expanded = new Set(expandedGroups.value)
  if (expanded.has(group.key)) {
    expanded.delete(group.key)
  } else {
    expanded.add(group.key)
  }
  expandedGroups.value = expanded
}

function repositoryCount(group: UpdateGroup): number {
  return new Set(group.pullRequests.map((pullRequest) => pullRequest.repository)).size
}

// merge: the pull requests of one update, among the filtered ones

const mergeGroup = ref<UpdateGroup | null>(null)
const isShownMerge = ref(false)

// the merge of one pull request, which can also merge the similar ones
const mergeOrigin = shallowRef<PullRequest | undefined>()

function openMerge(group: UpdateGroup, pullRequest?: PullRequest) {
  mergeGroup.value = group
  mergeOrigin.value = pullRequest
  isShownMerge.value = true
}

function mergeFrom(pullRequest: PullRequest) {
  const key = updateOf(pullRequest.title).toLowerCase()
  const group = groupByUpdate(filteredPullRequests.value).find((item) => item.key === key)
  if (group) {
    openMerge(group, pullRequest)
  }
}

function onMerged(urls: string[]) {
  if (!urls.length) {
    return
  }
  const merged = new Map(recentlyMerged.value)
  urls.forEach((url) => merged.set(url, Date.now()))
  recentlyMerged.value = merged
  void refresh()
}

// "Hide update" is only in the menu of a group, with Group by update on; "Unhide update" stays
// in every row hidden with its update, so that the flat table can unhide it too
function hideItems(pullRequest: PullRequest): NeDropdownItem[] {
  const reason = reasonOf(pullRequest)
  const key = updateKey(pullRequest.title)
  if (reason === 'pullRequest') {
    return [
      {
        id: 'unhide-pull-request',
        label: t('table.unhide_pull_request'),
        action: () => (hidden.value = unhidePullRequest(hidden.value, pullRequest)),
      },
    ]
  }
  if (reason === 'update') {
    return [
      {
        id: 'unhide-update',
        label: t('table.unhide_update'),
        action: () => (hidden.value = unhideUpdate(hidden.value, key)),
      },
    ]
  }
  return [
    {
      id: 'hide-pull-request',
      label: t('table.hide_pull_request'),
      action: () => hideOnePullRequest(pullRequest),
    },
  ]
}

function groupMenu(group: UpdateGroup): NeDropdownItem[] {
  return isHiddenUpdate(group)
    ? [
        {
          id: 'unhide-update',
          label: t('table.unhide_update'),
          action: () => (hidden.value = unhideUpdate(hidden.value, group.key)),
        },
      ]
    : [
        {
          id: 'hide-update',
          label: t('table.hide_update'),
          action: () => hideOneUpdate(group.key, group.update),
        },
      ]
}

function rowMenu(pullRequest: PullRequest): NeDropdownItem[] {
  return [
    ...hideItems(pullRequest),
    {
      id: 'exclude-repository',
      label: t('table.exclude_repository'),
      action: () => excludeRepository(pullRequest.repository),
    },
  ]
}

// formatting

const dateFormat = computed(
  () => new Intl.DateTimeFormat(navigator.language, { dateStyle: 'medium' }),
)
const timeFormat = computed(
  () => new Intl.DateTimeFormat(navigator.language, { timeStyle: 'short' }),
)

function formatDate(iso: string): string {
  return dateFormat.value.format(new Date(iso))
}

function formatAge(iso: string): string {
  const days = ageInDays(iso, now.value)
  return t('table.age', { count: days }, days)
}

const lastUpdated = computed(() =>
  data.value ? timeFormat.value.format(new Date(data.value.fetchedAt)) : '',
)

const errorDescription = computed(() => {
  if (!error.value) {
    return ''
  }
  if (error.value.kind === 'unauthorized') {
    return t('states.token_refused')
  }
  if (error.value.kind === 'rateLimit') {
    const time = timeFormat.value.format(error.value.resetAt)
    return auth.value ? t('states.rate_limit_token', { time }) : t('states.rate_limit', { time })
  }
  if (error.value.kind === 'network') {
    return t('states.network_error')
  }
  return t('states.something_went_wrong')
})

const incompleteDescription = computed(() =>
  data.value && data.value.totalCount > 1000
    ? t('states.incomplete_too_many')
    : t('states.incomplete_partial'),
)

watch(locale, (value) => document.documentElement.setAttribute('lang', value), {
  immediate: true,
})
</script>

<template>
  <main class="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
    <!-- page header -->
    <div class="mb-8 flex flex-wrap items-start justify-between gap-4">
      <div>
        <NeHeading tag="h1" class="mb-2">{{ t('page.title') }}</NeHeading>
        <p class="text-tertiary-neutral max-w-2xl">
          {{ t('page.description') }}
        </p>
      </div>
      <div class="flex flex-wrap items-center gap-3">
        <!-- custom markup: a badge that opens the settings, no component does both -->
        <button
          type="button"
          class="focus-visible:ring-primary-500 dark:focus-visible:ring-primary-300 cursor-pointer rounded-full focus:outline-hidden focus-visible:ring-2"
          @click="openSettings(true)"
        >
          <NeBadgeV2 v-if="auth" kind="green">
            <FontAwesomeIcon :icon="faCheck" aria-hidden="true" />
            {{ t('page.token_of', { login: auth.login })
            }}<span class="sr-only">, {{ t('page.edit_token') }}</span>
          </NeBadgeV2>
          <NeBadgeV2 v-else kind="amber">
            <FontAwesomeIcon :icon="faTriangleExclamation" aria-hidden="true" />
            {{ t('page.no_token') }}<span class="sr-only">, {{ t('page.add_token') }}</span>
          </NeBadgeV2>
        </button>
        <span v-if="lastUpdated" class="text-tertiary-neutral">
          {{ t('page.last_updated', { time: lastUpdated }) }}
        </span>
        <NeButton kind="tertiary" :loading="loading" :disabled="loading" @click="refresh">
          <template #prefix>
            <FontAwesomeIcon :icon="faArrowsRotate" aria-hidden="true" />
          </template>
          {{ t('page.refresh') }}
        </NeButton>
        <NeButton kind="secondary" @click="openSettings()">
          <template #prefix>
            <FontAwesomeIcon :icon="faGear" aria-hidden="true" />
          </template>
          {{ t('page.settings') }}
        </NeButton>
      </div>
    </div>

    <!-- settings of a shared link, not saved yet -->
    <NeInlineNotification
      v-if="sharedSettings"
      kind="info"
      :title="t('settings.shared_title')"
      :description="t('settings.shared_description')"
      :primary-button-label="t('settings.save_settings')"
      :secondary-button-label="t('settings.discard')"
      class="mb-6"
      @primary-click="storeSettings(sharedSettings)"
      @secondary-click="discardShared"
    />

    <!-- the first load failed: nothing to show -->
    <NeInlineNotification
      v-if="error && !data"
      kind="error"
      :title="t('states.cannot_retrieve')"
      :description="errorDescription"
      :primary-button-label="error.kind === 'unauthorized' ? t('states.edit_settings') : ''"
      @primary-click="openSettings(true)"
    />

    <template v-else>
      <!-- a refresh failed: the data stays, with the error above it -->
      <NeInlineNotification
        v-if="error"
        kind="error"
        :title="t('states.cannot_retrieve')"
        :description="errorDescription"
        :primary-button-label="error.kind === 'unauthorized' ? t('states.edit_settings') : ''"
        class="mb-6"
        @primary-click="openSettings(true)"
      />
      <NeInlineNotification
        v-if="data?.incomplete"
        kind="warning"
        :title="t('states.incomplete')"
        :description="incompleteDescription"
        class="mb-6"
      />

      <p v-if="data" class="text-tertiary-neutral mb-4">
        {{
          t(
            'toolbar.summary',
            {
              shown: filteredPullRequests.length,
              total: visiblePullRequests.length,
            },
            visiblePullRequests.length,
          )
        }}<template v-if="hiddenCount">
          ·
          {{ t('toolbar.hidden_by_settings', { count: hiddenCount }) }}</template
        ><template v-if="hiddenByYouCount">
          ·
          {{ t('toolbar.hidden_by_you', { count: hiddenByYouCount }) }}</template
        >
      </p>

      <!-- toolbar -->
      <div class="mb-6 flex flex-wrap items-center gap-4">
        <NeTextInput
          v-model="textFilter"
          is-search
          :placeholder="t('toolbar.filter_pull_requests')"
          :aria-label="t('toolbar.filter_pull_requests')"
          :clear-search-label="t('common.clear_search')"
          class="max-w-48 sm:max-w-sm"
        />
        <NeDropdownFilterV2
          v-model="repositoryFilter"
          kind="checkbox"
          :label="t('toolbar.repository')"
          :options="repositoryOptions"
          show-options-filter
          :clear-filter-label="t('toolbar.clear_selection')"
          :open-menu-aria-label="t('toolbar.open_filter')"
          :no-options-label="t('toolbar.no_options')"
          :more-options-hidden-label="t('toolbar.more_options_hidden')"
          :clear-search-label="t('common.clear_search')"
          :options-filter-placeholder="t('toolbar.filter_options')"
        />
        <NeDropdownFilterV2
          v-model="visibilityFilter"
          kind="radio"
          :label="t('toolbar.visibility')"
          :options="visibilityOptions"
          show-radio-selection
          :clear-filter-label="t('toolbar.reset_selection')"
          :custom-action-label="t('toolbar.reset_selection')"
          @custom-action="showVisibility('notHidden')"
          :open-menu-aria-label="t('toolbar.open_filter')"
          :no-options-label="t('toolbar.no_options')"
          :more-options-hidden-label="t('toolbar.more_options_hidden')"
          :clear-search-label="t('common.clear_search')"
        />
        <NeSortDropdown
          v-model:sort-key="activeSortKey"
          v-model:sort-descending="sortDescending"
          :label="t('toolbar.sort')"
          :options="sortOptions"
          align-to-right
          :open-menu-aria-label="t('common.open_menu')"
          :sort-by-label="t('toolbar.sort_by')"
          :sort-direction-label="t('toolbar.sort_direction')"
          :ascending-label="t('toolbar.ascending')"
          :descending-label="t('toolbar.descending')"
        />
        <NeToggle v-model="grouped" :label="t('toolbar.group_by_update')" />
        <NeButton kind="tertiary" @click="resetFilters">{{ t('toolbar.reset_filters') }}</NeButton>
      </div>

      <!-- empty states, only after a load that succeeded -->
      <NeEmptyState
        v-if="data && !data.pullRequests.length"
        :icon="faCodePullRequest"
        :title="t('states.no_open_pull_requests')"
        :description="t('states.no_open_pull_requests_description')"
        class="bg-white dark:bg-gray-950"
      />
      <NeEmptyState
        v-else-if="data && !filteredPullRequests.length && hasFilters"
        :icon="faMagnifyingGlass"
        :title="t('states.no_pull_requests_found')"
        :description="t('states.try_changing_filters')"
        class="bg-white dark:bg-gray-950"
      >
        <NeButton kind="tertiary" size="lg" @click="resetFilters">
          {{ t('toolbar.reset_filters') }}
        </NeButton>
      </NeEmptyState>
      <NeEmptyState
        v-else-if="data && !visiblePullRequests.length"
        :icon="faMagnifyingGlass"
        :title="t('states.no_pull_requests_found')"
        :description="t('states.all_hidden')"
        class="bg-white dark:bg-gray-950"
      >
        <NeButton kind="tertiary" size="lg" @click="openSettings()">
          {{ t('states.edit_settings') }}
        </NeButton>
      </NeEmptyState>
      <NeEmptyState
        v-else-if="data && !shownPullRequests.length"
        :icon="faMagnifyingGlass"
        :title="t('states.no_pull_requests_found')"
        :description="t('states.all_hidden_by_you')"
        class="bg-white dark:bg-gray-950"
      >
        <NeButton kind="tertiary" size="lg" @click="showVisibility('hidden')">
          {{ t('states.show_hidden') }}
        </NeButton>
      </NeEmptyState>

      <UpdatingTableContainer v-else :updating="loading && !!data">
        <!-- one row for each pull request -->
        <NeTable
          v-if="!grouped"
          :aria-label="t('table.pull_requests')"
          :loading="isFirstLoad"
          :skeleton-columns="4"
          :skeleton-rows="8"
          :sort-key="sortKey"
          :sort-descending="sortDescending"
          card-breakpoint="lg"
        >
          <NeTableHead>
            <NeTableHeadCell sortable column-key="createdAt" @sort="onSort">
              {{ t('table.opened') }}
            </NeTableHeadCell>
            <NeTableHeadCell sortable column-key="repository" @sort="onSort">
              {{ t('table.repository') }}
            </NeTableHeadCell>
            <NeTableHeadCell sortable column-key="title" @sort="onSort">
              {{ t('table.pull_request') }}
            </NeTableHeadCell>
            <NeTableHeadCell>
              <span class="sr-only">{{ t('table.actions') }}</span>
            </NeTableHeadCell>
          </NeTableHead>
          <NeTableBody>
            <NeTableRow v-for="pullRequest in pagePullRequests" :key="pullRequest.url">
              <NeTableCell :data-label="t('table.opened')">
                <div>
                  <div class="whitespace-nowrap">
                    {{ formatDate(pullRequest.createdAt) }}
                  </div>
                  <div class="text-tertiary-neutral whitespace-nowrap">
                    {{ formatAge(pullRequest.createdAt) }}
                  </div>
                </div>
              </NeTableCell>
              <NeTableCell :data-label="t('table.repository')">
                {{ pullRequest.repository }}
              </NeTableCell>
              <NeTableCell :data-label="t('table.pull_request')">
                <div>
                  <a
                    :href="pullRequest.url"
                    target="_blank"
                    rel="noopener noreferrer"
                    class="text-primary-700 dark:text-primary-500 focus-visible:ring-primary-500 dark:focus-visible:ring-primary-300 rounded-sm font-medium wrap-anywhere hover:underline focus:outline-hidden focus-visible:ring-2"
                  >
                    {{ pullRequest.title }}
                    <span class="text-tertiary-neutral font-normal whitespace-nowrap">
                      #{{ pullRequest.number }}
                      <FontAwesomeIcon
                        :icon="faArrowUpRightFromSquare"
                        class="ml-0.5 size-3"
                        aria-hidden="true"
                      />
                    </span>
                    <span class="sr-only">({{ t('table.opens_in_new_tab') }})</span>
                  </a>
                  <NeBadgeV2 v-if="pullRequest.draft" size="xs" kind="gray" class="ml-2">
                    {{ t('table.draft') }}
                  </NeBadgeV2>
                  <NeBadgeV2 v-if="reasonOf(pullRequest)" size="xs" kind="gray" class="ml-2">
                    {{ t('table.hidden') }}
                  </NeBadgeV2>
                </div>
              </NeTableCell>
              <NeTableCell :data-label="t('table.actions')">
                <div class="flex items-center gap-2 lg:justify-end">
                  <NeButton v-if="auth" kind="tertiary" @click="mergeFrom(pullRequest)">
                    <template #prefix>
                      <FontAwesomeIcon :icon="faCodeMerge" class="size-4" aria-hidden="true" />
                    </template>
                    {{ t('table.merge')
                    }}<span class="sr-only"
                      >&nbsp;{{ pullRequest.repository }}#{{ pullRequest.number }}</span
                    >
                  </NeButton>
                  <NeDropdown
                    :items="rowMenu(pullRequest)"
                    align-to-right
                    :open-menu-aria-label="t('common.open_menu')"
                  />
                </div>
              </NeTableCell>
            </NeTableRow>
          </NeTableBody>
          <template v-if="!isFirstLoad" #paginator>
            <NePaginator
              :current-page="currentPage"
              :total-rows="rowCount"
              :page-size="pageSize"
              :page-sizes="[5, 10, 25, 50, 100]"
              :previous-label="t('table.previous_page')"
              :next-label="t('table.next_page')"
              :nav-pagination-label="t('table.pagination')"
              :range-of-total-label="t('table.range_of_total')"
              :page-size-label="t('table.page_size')"
              @select-page="currentPage = $event"
              @select-page-size="pageSize = $event"
            />
          </template>
        </NeTable>

        <!-- one row for each update, with its pull requests below it -->
        <NeTable
          v-else
          :aria-label="t('table.pull_requests')"
          :loading="isFirstLoad"
          :skeleton-columns="4"
          :skeleton-rows="8"
          :sort-key="groupSortKey"
          :sort-descending="sortDescending"
          card-breakpoint="lg"
        >
          <NeTableHead>
            <NeTableHeadCell sortable column-key="title" @sort="onSort">
              {{ t('table.update') }}
            </NeTableHeadCell>
            <NeTableHeadCell sortable column-key="count" @sort="onSort">
              {{ t('table.count') }}
            </NeTableHeadCell>
            <NeTableHeadCell sortable column-key="createdAt" @sort="onSort">
              {{ t('table.opened') }}
            </NeTableHeadCell>
            <NeTableHeadCell>
              <span class="sr-only">{{ t('table.actions') }}</span>
            </NeTableHeadCell>
          </NeTableHead>
          <NeTableBody>
            <template v-for="group in pageGroups" :key="group.key">
              <NeTableRow>
                <NeTableCell :data-label="t('table.update')">
                  <div>
                    <button
                      type="button"
                      class="focus-visible:ring-primary-500 dark:focus-visible:ring-primary-300 flex min-w-0 items-start gap-2 justify-self-start rounded-sm text-left font-medium wrap-anywhere hover:underline focus:outline-hidden focus-visible:ring-2"
                      :aria-expanded="expandedGroups.has(group.key)"
                      @click="toggleGroup(group)"
                    >
                      <FontAwesomeIcon
                        :icon="expandedGroups.has(group.key) ? faChevronUp : faChevronDown"
                        class="mt-1 size-3 shrink-0"
                        aria-hidden="true"
                      />
                      {{ group.update }}
                    </button>
                    <NeBadgeV2 v-if="isHiddenGroup(group)" size="xs" kind="gray" class="mt-1 ml-5">
                      {{ t('table.hidden') }}
                    </NeBadgeV2>
                  </div>
                </NeTableCell>
                <NeTableCell :data-label="t('table.count')">
                  <div>
                    <div>{{ group.pullRequests.length }}</div>
                    <!-- a repository can have the same update twice, on different branches -->
                    <div
                      v-if="repositoryCount(group) !== group.pullRequests.length"
                      class="text-tertiary-neutral"
                    >
                      {{
                        t(
                          'table.repositories_count',
                          { count: repositoryCount(group) },
                          repositoryCount(group),
                        )
                      }}
                    </div>
                  </div>
                </NeTableCell>
                <NeTableCell :data-label="t('table.opened')">
                  <div>
                    <div class="whitespace-nowrap">
                      {{ formatDate(group.createdAt) }}
                    </div>
                    <div class="text-tertiary-neutral whitespace-nowrap">
                      {{ formatAge(group.createdAt) }}
                    </div>
                  </div>
                </NeTableCell>
                <NeTableCell :data-label="t('table.actions')">
                  <div class="flex items-center gap-2 lg:justify-end">
                    <NeButton v-if="auth" kind="tertiary" @click="openMerge(group)">
                      <template #prefix>
                        <FontAwesomeIcon :icon="faCodeMerge" class="size-4" aria-hidden="true" />
                      </template>
                      {{ t('table.merge') }}<span class="sr-only">&nbsp;{{ group.update }}</span>
                    </NeButton>
                    <NeDropdown
                      :items="groupMenu(group)"
                      align-to-right
                      :open-menu-aria-label="t('common.open_menu')"
                    />
                  </div>
                </NeTableCell>
              </NeTableRow>
              <template v-if="expandedGroups.has(group.key)">
                <NeTableRow v-for="pullRequest in group.pullRequests" :key="pullRequest.url">
                  <NeTableCell :data-label="t('table.repository')">
                    <div>
                      <a
                        :href="pullRequest.url"
                        target="_blank"
                        rel="noopener noreferrer"
                        class="text-primary-700 dark:text-primary-500 focus-visible:ring-primary-500 dark:focus-visible:ring-primary-300 rounded-sm hover:underline focus:outline-hidden focus-visible:ring-2 lg:ml-5"
                      >
                        {{ pullRequest.repository }}
                        <span class="text-tertiary-neutral whitespace-nowrap">
                          #{{ pullRequest.number }}
                          <FontAwesomeIcon
                            :icon="faArrowUpRightFromSquare"
                            class="ml-0.5 size-3"
                            aria-hidden="true"
                          />
                        </span>
                        <span class="sr-only">({{ t('table.opens_in_new_tab') }})</span>
                      </a>
                      <NeBadgeV2 v-if="pullRequest.draft" size="xs" kind="gray" class="ml-2">
                        {{ t('table.draft') }}
                      </NeBadgeV2>
                      <NeBadgeV2
                        v-if="reasonOf(pullRequest) === 'pullRequest'"
                        size="xs"
                        kind="gray"
                        class="ml-2"
                      >
                        {{ t('table.hidden') }}
                      </NeBadgeV2>
                    </div>
                  </NeTableCell>
                  <NeTableCell />
                  <NeTableCell :data-label="t('table.opened')">
                    <div>
                      <div class="whitespace-nowrap">
                        {{ formatDate(pullRequest.createdAt) }}
                      </div>
                      <div class="text-tertiary-neutral whitespace-nowrap">
                        {{ formatAge(pullRequest.createdAt) }}
                      </div>
                    </div>
                  </NeTableCell>
                  <NeTableCell :data-label="t('table.actions')">
                    <div class="flex lg:justify-end">
                      <NeDropdown
                        :items="rowMenu(pullRequest)"
                        align-to-right
                        :open-menu-aria-label="t('common.open_menu')"
                      />
                    </div>
                  </NeTableCell>
                </NeTableRow>
              </template>
            </template>
          </NeTableBody>
          <template v-if="!isFirstLoad" #paginator>
            <NePaginator
              :current-page="currentPage"
              :total-rows="rowCount"
              :page-size="pageSize"
              :page-sizes="[5, 10, 25, 50, 100]"
              :previous-label="t('table.previous_page')"
              :next-label="t('table.next_page')"
              :nav-pagination-label="t('table.pagination')"
              :range-of-total-label="t('table.range_of_total')"
              :page-size-label="t('table.page_size')"
              @select-page="currentPage = $event"
              @select-page-size="pageSize = $event"
            />
          </template>
        </NeTable>
      </UpdatingTableContainer>
    </template>

    <p class="text-tertiary-neutral mt-8 max-w-2xl text-xs">
      {{ auth ? t('page.data_source_token', { login: auth.login }) : t('page.data_source') }}
    </p>

    <SettingsDrawer
      :is-shown="isShownSettings"
      :settings="settings"
      :focus-token="focusTokenOnOpen"
      @close="isShownSettings = false"
      @save="saveFromDrawer"
    />
    <ToastArea />
    <MergeDrawer
      v-if="auth"
      :is-shown="isShownMerge"
      :update="mergeGroup?.update ?? ''"
      :pull-requests="mergeGroup?.pullRequests ?? []"
      :pull-request="mergeOrigin"
      :token="auth.token"
      :viewer="auth.login"
      @close="isShownMerge = false"
      @done="onMerged"
    />
  </main>
</template>
