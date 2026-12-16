<script setup lang="ts">
import { ref, useTemplateRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { FontAwesomeIcon } from '@fortawesome/vue-fontawesome'
import { faArrowRotateLeft, faLink } from '@fortawesome/free-solid-svg-icons'
import {
  NeButton,
  NeHeading,
  NeSideDrawer,
  NeTextArea,
  NeTextInput,
  focusElement,
} from '@nethesis/vue-components'
import {
  DEFAULT_SETTINGS,
  MIN_REFRESH_MINUTES,
  normalizeSettings,
  settingsLink,
  type Settings,
} from '@/lib/settings'

const { isShown, settings } = defineProps<{
  isShown: boolean
  settings: Settings
}>()

const emit = defineEmits<{
  close: []
  save: [settings: Settings]
}>()

const { t } = useI18n()

const organizations = ref('')
const authors = ref('')
const excludedRepositories = ref('')
const excludedWords = ref('')
const refreshMinutes = ref('')

const errors = ref<Record<string, string>>({})
const copyStatus = ref<'idle' | 'copied' | 'failed'>('idle')

const organizationsRef = useTemplateRef('organizationsRef')
const authorsRef = useTemplateRef('authorsRef')
const excludedRepositoriesRef = useTemplateRef('excludedRepositoriesRef')
const refreshMinutesRef = useTemplateRef('refreshMinutesRef')

function fill(values: Settings) {
  organizations.value = values.organizations.join('\n')
  authors.value = values.authors.join('\n')
  excludedRepositories.value = values.excludedRepositories.join('\n')
  excludedWords.value = values.excludedWords.join('\n')
  refreshMinutes.value = String(values.refreshMinutes)
}

// the form starts from the current settings every time the drawer opens
watch(
  () => isShown,
  (shown) => {
    if (shown) {
      fill(settings)
      errors.value = {}
      copyStatus.value = 'idle'
    }
  },
  { immediate: true },
)

function lines(text: string): string[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
}

// returns the settings of the form, or null after showing what to fix
function validate(): Settings | null {
  const found: Record<string, string> = {}
  if (!lines(organizations.value).length) {
    found.organizations = t('settings.organizations_required')
  }
  if (!lines(authors.value).length) {
    found.authors = t('settings.authors_required')
  }
  if (lines(excludedRepositories.value).some((line) => !/^[^/\s]+\/[^/\s]+$/.test(line))) {
    found.excludedRepositories = t('settings.excluded_repositories_invalid')
  }
  const minutes = Number(refreshMinutes.value)
  if (!Number.isInteger(minutes) || minutes < MIN_REFRESH_MINUTES) {
    found.refreshMinutes = t('settings.refresh_interval_invalid', { min: MIN_REFRESH_MINUTES })
  }
  errors.value = found

  const fields = [
    ['organizations', organizationsRef],
    ['authors', authorsRef],
    ['excludedRepositories', excludedRepositoriesRef],
    ['refreshMinutes', refreshMinutesRef],
  ] as const
  const firstInvalid = fields.find(([key]) => found[key])
  if (firstInvalid) {
    focusElement(firstInvalid[1])
    return null
  }
  return normalizeSettings({
    organizations: lines(organizations.value),
    authors: lines(authors.value),
    excludedRepositories: lines(excludedRepositories.value),
    excludedWords: lines(excludedWords.value),
    refreshMinutes: minutes,
  })
}

function save() {
  const values = validate()
  if (values) {
    emit('save', values)
  }
}

function restoreDefaults() {
  fill(DEFAULT_SETTINGS)
  errors.value = {}
}

async function copyLink() {
  const values = validate()
  if (!values) {
    return
  }
  try {
    await navigator.clipboard.writeText(settingsLink(values, window.location))
    copyStatus.value = 'copied'
  } catch {
    copyStatus.value = 'failed'
  }
}
</script>

<template>
  <NeSideDrawer
    :is-shown="isShown"
    :title="t('settings.title')"
    :close-aria-label="t('common.close')"
    @close="emit('close')"
  >
    <form class="flex flex-col gap-6" novalidate @submit.prevent="save">
      <NeTextArea
        ref="organizationsRef"
        v-model="organizations"
        :label="t('settings.organizations')"
        :helper-text="t('settings.organizations_helper')"
        :invalid-message="errors.organizations"
        :rows="3"
      />
      <NeTextArea
        ref="authorsRef"
        v-model="authors"
        :label="t('settings.authors')"
        :helper-text="t('settings.authors_helper')"
        :invalid-message="errors.authors"
        :rows="2"
      />
      <NeTextArea
        ref="excludedRepositoriesRef"
        v-model="excludedRepositories"
        :label="t('settings.excluded_repositories')"
        :helper-text="t('settings.excluded_repositories_helper')"
        :invalid-message="errors.excludedRepositories"
        :rows="8"
      />
      <NeTextArea
        v-model="excludedWords"
        :label="t('settings.excluded_words')"
        :helper-text="t('settings.excluded_words_helper')"
        :rows="4"
      />
      <NeTextInput
        ref="refreshMinutesRef"
        v-model="refreshMinutes"
        type="number"
        inputmode="numeric"
        :min="MIN_REFRESH_MINUTES"
        :label="t('settings.refresh_interval')"
        :helper-text="t('settings.refresh_interval_helper', { min: MIN_REFRESH_MINUTES })"
        :invalid-message="errors.refreshMinutes"
        class="max-w-48"
      />
      <div>
        <NeButton kind="tertiary" @click="restoreDefaults">
          <template #prefix>
            <FontAwesomeIcon :icon="faArrowRotateLeft" aria-hidden="true" />
          </template>
          {{ t('settings.restore_defaults') }}
        </NeButton>
      </div>

      <section class="border-t border-gray-200 pt-6 dark:border-gray-700">
        <NeHeading tag="h6" class="mb-2">{{ t('settings.share_title') }}</NeHeading>
        <p class="text-tertiary-neutral mb-4">{{ t('settings.share_description') }}</p>
        <div class="flex flex-wrap items-center gap-3">
          <NeButton kind="secondary" @click="copyLink">
            <template #prefix>
              <FontAwesomeIcon :icon="faLink" aria-hidden="true" />
            </template>
            {{ t('settings.copy_link') }}
          </NeButton>
          <span role="status" class="text-tertiary-neutral">
            <template v-if="copyStatus === 'copied'">{{ t('settings.link_copied') }}</template>
            <template v-else-if="copyStatus === 'failed'">
              {{ t('settings.cannot_copy_link') }}
            </template>
          </span>
        </div>
      </section>

      <!-- footer -->
      <div>
        <hr class="mb-8 border-gray-200 dark:border-gray-700" />
        <div class="flex justify-end gap-3">
          <NeButton kind="tertiary" size="lg" @click="emit('close')">
            {{ t('common.cancel') }}
          </NeButton>
          <NeButton type="submit" kind="primary" size="lg">{{ t('common.save') }}</NeButton>
        </div>
      </div>
    </form>
  </NeSideDrawer>
</template>
