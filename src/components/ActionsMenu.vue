<script setup lang="ts">
// The menu of a row or a group: NeDropdown with a square button, a bit
// larger than its default one
import { FontAwesomeIcon } from '@fortawesome/vue-fontawesome'
import { faEllipsisVertical } from '@fortawesome/free-solid-svg-icons'
import { NeButton, NeDropdown, type NeDropdownItem } from '@nethesis/vue-components'

defineProps<{
  items: NeDropdownItem[]
  openMenuAriaLabel: string
}>()
</script>

<template>
  <NeDropdown :items="items" align-to-right :open-menu-aria-label="openMenuAriaLabel">
    <template #button>
      <NeButton kind="tertiary" class="size-10 justify-center">
        <FontAwesomeIcon :icon="faEllipsisVertical" class="size-5 shrink-0" aria-hidden="true" />
      </NeButton>
    </template>
  </NeDropdown>
</template>
