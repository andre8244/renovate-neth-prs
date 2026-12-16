// Pull requests and updates the user hid, kept in the browser. They are
// personal: never part of the settings, nor of a shared link.
//
// A pull request is hidden with its title: when Renovate moves it to a new
// version, the title changes and the pull request shows again. An update is
// hidden by its name, version included, for the same reason.

import { updateOf, type PullRequest } from './pullRequests'

export type HiddenPullRequest = { url: string; title: string; seenAt: string }
export type HiddenUpdate = { key: string; seenAt: string }

export type Hidden = {
  pullRequests: HiddenPullRequest[]
  updates: HiddenUpdate[]
}

export type HiddenReason = 'pullRequest' | 'update'

const STORAGE_KEY = 'renovate-neth-prs:hidden:v1'
// seenAt: when the entry was hidden, or last matched a loaded pull request;
// an entry not seen for this long is forgotten
const FORGET_AFTER_MS = 90 * 86_400_000

export const EMPTY_HIDDEN: Hidden = { pullRequests: [], updates: [] }

export function updateKey(title: string): string {
  return updateOf(title).toLowerCase()
}

export function hiddenReason(pullRequest: PullRequest, hidden: Hidden): HiddenReason | null {
  if (
    hidden.pullRequests.some(
      (entry) => entry.url === pullRequest.url && entry.title === pullRequest.title,
    )
  ) {
    return 'pullRequest'
  }
  const key = updateKey(pullRequest.title)
  return hidden.updates.some((entry) => entry.key === key) ? 'update' : null
}

export function hidePullRequest(hidden: Hidden, pullRequest: PullRequest, now: Date): Hidden {
  return {
    ...hidden,
    pullRequests: [
      ...hidden.pullRequests.filter((entry) => entry.url !== pullRequest.url),
      { url: pullRequest.url, title: pullRequest.title, seenAt: now.toISOString() },
    ],
  }
}

export function unhidePullRequest(hidden: Hidden, pullRequest: PullRequest): Hidden {
  return {
    ...hidden,
    pullRequests: hidden.pullRequests.filter((entry) => entry.url !== pullRequest.url),
  }
}

export function hideUpdate(hidden: Hidden, key: string, now: Date): Hidden {
  return {
    ...hidden,
    updates: [
      ...hidden.updates.filter((entry) => entry.key !== key),
      { key, seenAt: now.toISOString() },
    ],
  }
}

export function unhideUpdate(hidden: Hidden, key: string): Hidden {
  return { ...hidden, updates: hidden.updates.filter((entry) => entry.key !== key) }
}

// Drops the entries that can no longer match: a pull request whose title
// changed, and entries not seen in the loaded pull requests for 90 days. A
// missing entry is kept for a while, because the loaded list depends on the
// settings and on the token, and may lack it only for now. The entries still
// matching get the current time, so that they are not forgotten.
export function pruneHidden(hidden: Hidden, pullRequests: PullRequest[], now: Date): Hidden {
  const titles = new Map(pullRequests.map((pullRequest) => [pullRequest.url, pullRequest.title]))
  const keys = new Set(pullRequests.map((pullRequest) => updateKey(pullRequest.title)))
  const recent = (seenAt: string) => now.getTime() - new Date(seenAt).getTime() < FORGET_AFTER_MS
  const seen = now.toISOString()
  return {
    pullRequests: hidden.pullRequests.flatMap((entry) => {
      const title = titles.get(entry.url)
      if (title === undefined) {
        return recent(entry.seenAt) ? [entry] : []
      }
      return title === entry.title ? [{ ...entry, seenAt: seen }] : []
    }),
    updates: hidden.updates.flatMap((entry) => {
      if (keys.has(entry.key)) {
        return [{ ...entry, seenAt: seen }]
      }
      return recent(entry.seenAt) ? [entry] : []
    }),
  }
}

function isEntry(value: unknown, fields: string[]): boolean {
  return (
    typeof value === 'object' &&
    value !== null &&
    fields.every((field) => typeof (value as Record<string, unknown>)[field] === 'string')
  )
}

export function loadHidden(): Hidden {
  try {
    const value = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as Partial<Hidden> | null
    return {
      pullRequests: (Array.isArray(value?.pullRequests) ? value.pullRequests : []).filter(
        (entry): entry is HiddenPullRequest => isEntry(entry, ['url', 'title', 'seenAt']),
      ),
      updates: (Array.isArray(value?.updates) ? value.updates : []).filter(
        (entry): entry is HiddenUpdate => isEntry(entry, ['key', 'seenAt']),
      ),
    }
  } catch {
    return { pullRequests: [], updates: [] }
  }
}

export function saveHidden(hidden: Hidden): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(hidden))
  } catch {
    // storage unavailable: the pull requests stay hidden until the page is closed
  }
}
