import { describe, expect, it } from 'vitest'
import { mergeStatus, needsApproval, type MergeDetails } from './merge'

const ready: MergeDetails = {
  state: 'OPEN',
  isDraft: false,
  mergeable: 'MERGEABLE',
  mergeStateStatus: 'CLEAN',
  reviewDecision: null,
  headRefName: 'renovate/sass-1.x',
  headRefOid: 'abc',
  sameRepository: true,
  author: 'renovate',
  checks: 'SUCCESS',
}

describe('mergeStatus', () => {
  it('is ready when open, mergeable and with passing checks', () => {
    expect(mergeStatus(ready)).toBe('ready')
    expect(mergeStatus({ ...ready, mergeStateStatus: 'BLOCKED' })).toBe('ready')
  })

  it('is unavailable without details', () => {
    expect(mergeStatus(null)).toBe('unavailable')
  })

  it('reports what stops the merge, the strongest reason first', () => {
    expect(mergeStatus({ ...ready, state: 'MERGED', isDraft: true })).toBe('closed')
    expect(mergeStatus({ ...ready, isDraft: true, mergeable: 'CONFLICTING' })).toBe('draft')
    expect(mergeStatus({ ...ready, mergeable: 'CONFLICTING', mergeStateStatus: 'DIRTY' })).toBe(
      'conflict',
    )
    expect(mergeStatus({ ...ready, mergeStateStatus: 'BEHIND', checks: 'FAILURE' })).toBe('behind')
    expect(mergeStatus({ ...ready, checks: null })).toBe('noChecks')
    expect(mergeStatus({ ...ready, checks: 'ERROR' })).toBe('failing')
    expect(mergeStatus({ ...ready, checks: 'EXPECTED' })).toBe('pending')
    expect(mergeStatus({ ...ready, mergeable: 'UNKNOWN' })).toBe('unknown')
  })
})

describe('needsApproval', () => {
  it('approves only pull requests waiting for a review, never your own', () => {
    expect(needsApproval({ ...ready, reviewDecision: 'REVIEW_REQUIRED' }, 'andre8244')).toBe(true)
    expect(needsApproval({ ...ready, reviewDecision: 'APPROVED' }, 'andre8244')).toBe(false)
    expect(needsApproval({ ...ready, reviewDecision: null }, 'andre8244')).toBe(false)
    expect(
      needsApproval({ ...ready, reviewDecision: 'REVIEW_REQUIRED', author: 'Andre8244' }, 'andre8244'),
    ).toBe(false)
  })
})
