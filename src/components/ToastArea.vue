<script setup lang="ts">
// The toasts, in the top right corner. NeToastNotificationV2 has no role of
// its own: the container is a live region, always in the page, so that
// screen readers announce each new toast.
import { useI18n } from 'vue-i18n'
import { NeToastNotificationV2 } from '@nethesis/vue-components'
import { useToasts } from '@/composables/useToasts'

const { t } = useI18n()
const { toasts, close, pause, resume, runAction } = useToasts()
</script>

<template>
  <div
    aria-live="polite"
    class="pointer-events-none fixed inset-x-4 top-4 z-120 flex flex-col gap-3 sm:left-auto sm:w-full sm:max-w-sm"
  >
    <NeToastNotificationV2
      v-for="toast in toasts"
      :key="toast.notification.id"
      :notification="toast.notification"
      :sr-close-label="t('common.close')"
      show-close-button
      @close="close(toast.notification.id)"
      @action="runAction(toast.notification.id)"
      @mouseenter="pause(toast.notification.id)"
      @mouseleave="resume(toast.notification.id)"
      @focusin="pause(toast.notification.id)"
      @focusout="resume(toast.notification.id)"
    />
  </div>
</template>
