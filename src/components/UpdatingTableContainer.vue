<!--
  Wraps a table whose rows stay on screen while they load again: an
  indeterminate bar runs over the top border of the table, out of the layout,
  so it never moves the table. It fades in only when the reload lasts longer
  than --duration-loading-delay. The status text stays mounted, so screen
  readers announce it when it appears.
-->

<script setup lang="ts">
import { NeProgressBar } from '@nethesis/vue-components'

const { updating = false } = defineProps<{
  updating?: boolean
}>()
</script>

<template>
  <div class="relative">
    <div
      v-if="updating"
      class="animate-delayed-fade-in absolute inset-x-0 top-0 z-10 overflow-hidden rounded-t-lg"
    >
      <NeProgressBar :progress="0" indeterminate size="sm" />
    </div>
    <span role="status" class="sr-only">{{ updating ? $t('common.updating') : '' }}</span>
    <slot />
  </div>
</template>
