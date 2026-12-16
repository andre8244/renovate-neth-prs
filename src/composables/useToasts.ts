// Toasts over the page, newest first, each closing by itself after a few
// seconds: the timer stops while the pointer or the focus is on the toast,
// so that its Undo button can be reached

import { ref } from 'vue'
import type { NeNotificationV2 } from '@nethesis/vue-components'

const TOAST_MS = 5000

export type Toast = {
  notification: NeNotificationV2
  // the action of the toast button, such as undoing what the toast reports
  action?: () => void
}

const toasts = ref<Toast[]>([])
const timers = new Map<string, ReturnType<typeof setTimeout>>()
let lastId = 0

function close(id: string): void {
  clearTimeout(timers.get(id))
  timers.delete(id)
  toasts.value = toasts.value.filter((toast) => toast.notification.id !== id)
}

function resume(id: string): void {
  clearTimeout(timers.get(id))
  timers.set(
    id,
    setTimeout(() => close(id), TOAST_MS),
  )
}

function pause(id: string): void {
  clearTimeout(timers.get(id))
}

function show(notification: Omit<NeNotificationV2, 'id'>, action?: () => void): void {
  const id = `toast-${++lastId}`
  toasts.value = [{ notification: { ...notification, id }, action }, ...toasts.value]
  resume(id)
}

function runAction(id: string): void {
  toasts.value.find((toast) => toast.notification.id === id)?.action?.()
  close(id)
}

export function useToasts() {
  return { toasts, show, close, pause, resume, runAction }
}
