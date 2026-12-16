import { describe, expect, it } from 'vitest'
import {
  EMPTY_HIDDEN,
  hiddenReason,
  hidePullRequest,
  hideUpdate,
  pruneHidden,
  unhidePullRequest,
  unhideUpdate,
  updateKey,
} from './hidden'
import type { PullRequest } from './pullRequests'

function pullRequest(repository: string, title: string): PullRequest {
  return {
    repository,
    number: 1,
    title,
    url: `https://github.com/${repository}/pull/1`,
    createdAt: '2026-12-01T10:00:00Z',
    updatedAt: '2026-12-01T10:00:00Z',
    draft: false,
  }
}

const now = new Date('2026-12-16T10:00:00Z')
const lamp = pullRequest('NethServer/ns8-lamp', 'chore(deps): update dependency sass to v1.104.0')
const mail = pullRequest('NethServer/ns8-mail', 'Update dependency sass to v1.104.0')

describe('hidden pull requests', () => {
  it('hides a pull request until its title changes', () => {
    const hidden = hidePullRequest(EMPTY_HIDDEN, lamp, now)
    expect(hiddenReason(lamp, hidden)).toBe('pullRequest')
    expect(hiddenReason(mail, hidden)).toBeNull()
    expect(hiddenReason({ ...lamp, title: 'chore(deps): update dependency sass to v1.105.0' }, hidden)).toBeNull()
    expect(hiddenReason(lamp, unhidePullRequest(hidden, lamp))).toBeNull()
  })

  it('hides every pull request of an update, for that version only', () => {
    const hidden = hideUpdate(EMPTY_HIDDEN, updateKey(lamp.title), now)
    expect(hiddenReason(lamp, hidden)).toBe('update')
    expect(hiddenReason(mail, hidden)).toBe('update')
    expect(hiddenReason({ ...mail, title: 'Update dependency sass to v1.105.0' }, hidden)).toBeNull()
    expect(hiddenReason(mail, unhideUpdate(hidden, updateKey(lamp.title)))).toBeNull()
  })
})

describe('pruneHidden', () => {
  const old = new Date('2026-08-01T10:00:00Z')

  it('drops a pull request whose title changed', () => {
    const hidden = hidePullRequest(EMPTY_HIDDEN, lamp, now)
    const renamed = { ...lamp, title: 'chore(deps): update dependency sass to v1.105.0' }
    expect(pruneHidden(hidden, [renamed], now).pullRequests).toEqual([])
  })

  it('keeps missing entries for 90 days, and renews the ones seen', () => {
    const hidden = hideUpdate(hidePullRequest(EMPTY_HIDDEN, lamp, old), 'vite to v8', old)
    expect(pruneHidden(hidden, [], now)).toEqual(EMPTY_HIDDEN)
    expect(pruneHidden(hidden, [], new Date('2026-09-01T10:00:00Z'))).toEqual(hidden)
    const renewed = pruneHidden(hidden, [lamp], now)
    expect(renewed.pullRequests).toEqual([{ url: lamp.url, title: lamp.title, seenAt: now.toISOString() }])
    expect(renewed.updates).toEqual([])
  })
})
