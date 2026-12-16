// Merge of the pull requests of one update, as the merge-similar-renovate-prs
// script does: squash merge the ones whose checks pass, approving first those
// that wait for a review, and update the branches behind their base branch

import { graphql, rest, ResponseError } from './github'
import type { PullRequest } from './pullRequests'

// the overall state of the checks of the last commit, null when it has none
export type ChecksState = 'SUCCESS' | 'FAILURE' | 'ERROR' | 'PENDING' | 'EXPECTED' | null

export type MergeDetails = {
  state: 'OPEN' | 'CLOSED' | 'MERGED'
  isDraft: boolean
  // UNKNOWN while GitHub computes it
  mergeable: 'MERGEABLE' | 'CONFLICTING' | 'UNKNOWN'
  mergeStateStatus: string
  reviewDecision: 'APPROVED' | 'CHANGES_REQUESTED' | 'REVIEW_REQUIRED' | null
  headRefName: string
  headRefOid: string
  // the branch is in the repository of the pull request, not in a fork
  sameRepository: boolean
  author: string | null
  checks: ChecksState
}

export type MergeStatus =
  | 'ready'
  | 'behind'
  | 'pending'
  | 'failing'
  | 'noChecks'
  | 'conflict'
  | 'draft'
  | 'closed'
  | 'unknown'
  | 'unavailable'

// null details: GitHub returned nothing, for example a repository the token cannot see
export function mergeStatus(details: MergeDetails | null): MergeStatus {
  if (!details) {
    return 'unavailable'
  }
  if (details.state !== 'OPEN') {
    return 'closed'
  }
  if (details.isDraft) {
    return 'draft'
  }
  if (details.mergeable === 'CONFLICTING') {
    return 'conflict'
  }
  if (details.mergeStateStatus === 'BEHIND') {
    return 'behind'
  }
  if (details.checks === null) {
    return 'noChecks'
  }
  if (details.checks === 'FAILURE' || details.checks === 'ERROR') {
    return 'failing'
  }
  if (details.checks !== 'SUCCESS') {
    return 'pending'
  }
  if (details.mergeable === 'UNKNOWN') {
    return 'unknown'
  }
  return 'ready'
}

// GitHub refuses an approval of your own pull request
export function needsApproval(details: MergeDetails, viewer: string): boolean {
  return (
    details.reviewDecision === 'REVIEW_REQUIRED' &&
    details.author?.toLowerCase() !== viewer.toLowerCase()
  )
}

const FIELDS = `
  state isDraft mergeable mergeStateStatus reviewDecision headRefName headRefOid
  isCrossRepository
  author { login }
  commits(last: 1) { nodes { commit { statusCheckRollup { state } } } }
`

type PullRequestNode = {
  state: MergeDetails['state']
  isDraft: boolean
  mergeable: MergeDetails['mergeable']
  mergeStateStatus: string
  reviewDecision: MergeDetails['reviewDecision']
  headRefName: string
  headRefOid: string
  isCrossRepository: boolean
  author: { login: string } | null
  commits: { nodes: { commit: { statusCheckRollup: { state: ChecksState } | null } }[] }
}

type RepositoryNode = { pullRequest: PullRequestNode | null } | null

function toDetails(node: PullRequestNode | null | undefined): MergeDetails | null {
  if (!node) {
    return null
  }
  return {
    state: node.state,
    isDraft: node.isDraft,
    mergeable: node.mergeable,
    mergeStateStatus: node.mergeStateStatus,
    reviewDecision: node.reviewDecision,
    headRefName: node.headRefName,
    headRefOid: node.headRefOid,
    sameRepository: !node.isCrossRepository,
    author: node.author?.login ?? null,
    checks: node.commits.nodes[0]?.commit.statusCheckRollup?.state ?? null,
  }
}

function splitRepository(repository: string): [string, string] {
  const [owner = '', name = ''] = repository.split('/')
  return [owner, name]
}

// GitHub limits the cost of one query: a few dozen pull requests at a time
const CHUNK_SIZE = 25

// the details of each pull request, by URL, and the login of the token
export async function fetchMergeDetails(
  pullRequests: PullRequest[],
  token: string,
  signal?: AbortSignal,
): Promise<Map<string, MergeDetails | null>> {
  const result = new Map<string, MergeDetails | null>()
  for (let start = 0; start < pullRequests.length; start += CHUNK_SIZE) {
    const chunk = pullRequests.slice(start, start + CHUNK_SIZE)
    const variables: Record<string, unknown> = {}
    const declarations: string[] = []
    const selections: string[] = []
    chunk.forEach((pullRequest, index) => {
      const [owner, name] = splitRepository(pullRequest.repository)
      variables[`o${index}`] = owner
      variables[`r${index}`] = name
      variables[`n${index}`] = pullRequest.number
      declarations.push(`$o${index}: String!, $r${index}: String!, $n${index}: Int!`)
      selections.push(
        `p${index}: repository(owner: $o${index}, name: $r${index}) { pullRequest(number: $n${index}) { ...Details } }`,
      )
    })
    const query = `query(${declarations.join(', ')}) {\n${selections.join('\n')}\n}\nfragment Details on PullRequest {${FIELDS}}`
    const { data } = await graphql<Record<string, RepositoryNode>>(query, variables, token, signal)
    chunk.forEach((pullRequest, index) => {
      result.set(pullRequest.url, toDetails(data?.[`p${index}`]?.pullRequest))
    })
  }
  return result
}

export type MergeResult =
  | { kind: 'merged'; approved: boolean; branchDeleted: boolean }
  | { kind: 'updated' }
  | { kind: 'skipped'; status: MergeStatus }
  | { kind: 'failed'; error: unknown }

function repositoryPath(pullRequest: PullRequest): string {
  const [owner, name] = splitRepository(pullRequest.repository)
  return `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`
}

// Merges one pull request after reading its state again: the list shown to
// the user may be minutes old, and a pull request whose checks turned red in
// the meantime must be neither approved nor merged
export async function mergeOne(
  pullRequest: PullRequest,
  viewer: string,
  token: string,
): Promise<MergeResult> {
  let details: MergeDetails | null
  try {
    details = (await fetchMergeDetails([pullRequest], token)).get(pullRequest.url) ?? null
  } catch (error) {
    return { kind: 'failed', error }
  }
  const status = mergeStatus(details)
  if (status !== 'ready' || !details) {
    return { kind: 'skipped', status }
  }
  const path = `${repositoryPath(pullRequest)}/pulls/${pullRequest.number}`
  let approved = false
  try {
    if (needsApproval(details, viewer)) {
      await rest(`${path}/reviews`, { token, method: 'POST', body: { event: 'APPROVE' } })
      approved = true
    }
    // the sha makes GitHub refuse the merge if a commit was pushed in the meantime
    await rest(`${path}/merge`, {
      token,
      method: 'PUT',
      body: { merge_method: 'squash', sha: details.headRefOid },
    })
  } catch (error) {
    return { kind: 'failed', error }
  }
  let branchDeleted = false
  if (details.sameRepository) {
    try {
      await rest(
        `${repositoryPath(pullRequest)}/git/refs/heads/${details.headRefName.split('/').map(encodeURIComponent).join('/')}`,
        { token, method: 'DELETE' },
      )
      branchDeleted = true
    } catch (error) {
      // 422: the repository deletes merged branches by itself
      branchDeleted = error instanceof ResponseError && error.status === 422
    }
  }
  return { kind: 'merged', approved, branchDeleted }
}

// Merges the base branch into a branch that is behind it: its checks run
// again, so the pull request is merged at a later run
export async function updateBranch(
  pullRequest: PullRequest,
  details: MergeDetails,
  token: string,
): Promise<MergeResult> {
  try {
    await rest(`${repositoryPath(pullRequest)}/pulls/${pullRequest.number}/update-branch`, {
      token,
      method: 'PUT',
      body: { expected_head_sha: details.headRefOid },
    })
    return { kind: 'updated' }
  } catch (error) {
    return { kind: 'failed', error }
  }
}
