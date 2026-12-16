// The GitHub token of the user, kept in sessionStorage: it lasts while the
// browser tab is open, survives a reload, and is never saved with the
// settings or put in a shared link

import { shallowRef } from 'vue'

export type Auth = {
  token: string
  // the GitHub account of the token
  login: string
}

const STORAGE_KEY = 'renovate-neth-prs:auth:v1'

function read(): Auth | null {
  try {
    const value = JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? 'null') as Partial<Auth> | null
    return typeof value?.token === 'string' && typeof value.login === 'string'
      ? { token: value.token, login: value.login }
      : null
  } catch {
    return null
  }
}

export const auth = shallowRef<Auth | null>(read())

export function setAuth(value: Auth | null): void {
  auth.value = value
  try {
    if (value) {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(value))
    } else {
      sessionStorage.removeItem(STORAGE_KEY)
    }
  } catch {
    // storage unavailable: the token lasts until the page is reloaded
  }
}
