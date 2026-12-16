// Reads the open pull requests from the GitHub search API, without signing
// in: only public repositories, and 10 searches a minute for each IP address

import type { PullRequest } from './pullRequests'

const API = 'https://api.github.com/search/issues'
const PAGE_SIZE = 100
// the search API never returns more than 1000 results for a query
const MAX_RESULTS = 1000

export type FetchResult = {
  pullRequests: PullRequest[]
  totalCount: number
  // GitHub answered before searching every repository, or there are more than 1000 results
  incomplete: boolean
}

export class RateLimitError extends Error {
  constructor(public resetAt: Date) {
    super('rate limit')
  }
}

export class ResponseError extends Error {
  constructor(public status: number) {
    super(`HTTP ${status}`)
  }
}

type SearchItem = {
  number: number
  title: string
  html_url: string
  repository_url: string
  created_at: string
  updated_at: string
  draft?: boolean
}

type SearchResponse = {
  total_count: number
  incomplete_results: boolean
  items: SearchItem[]
}

function toPullRequest(item: SearchItem): PullRequest | null {
  // values from the API only become links when they point to GitHub
  if (!item.html_url.startsWith('https://github.com/')) {
    return null
  }
  return {
    repository: item.repository_url.replace(/^https:\/\/api\.github\.com\/repos\//, ''),
    number: item.number,
    title: item.title,
    url: item.html_url,
    createdAt: item.created_at,
    updatedAt: item.updated_at,
    draft: item.draft ?? false,
  }
}

async function fetchPage(query: string, page: number, signal?: AbortSignal): Promise<SearchResponse> {
  const params = new URLSearchParams({
    q: query,
    sort: 'created',
    order: 'asc',
    per_page: String(PAGE_SIZE),
    page: String(page),
  })
  const response = await fetch(`${API}?${params}`, {
    headers: { Accept: 'application/vnd.github+json' },
    signal,
  })
  if (response.status === 403 || response.status === 429) {
    const reset = Number(response.headers.get('x-ratelimit-reset'))
    const retryAfter = Number(response.headers.get('retry-after'))
    const resetAt = reset
      ? new Date(reset * 1000)
      : new Date(Date.now() + (retryAfter || 60) * 1000)
    throw new RateLimitError(resetAt)
  }
  if (!response.ok) {
    throw new ResponseError(response.status)
  }
  return (await response.json()) as SearchResponse
}

export async function fetchPullRequests(query: string, signal?: AbortSignal): Promise<FetchResult> {
  const first = await fetchPage(query, 1, signal)
  const reachable = Math.min(first.total_count, MAX_RESULTS)
  const pages = Math.ceil(reachable / PAGE_SIZE)
  const items = [...first.items]
  let incomplete = first.incomplete_results || first.total_count > MAX_RESULTS
  for (let page = 2; page <= pages; page++) {
    const next = await fetchPage(query, page, signal)
    items.push(...next.items)
    incomplete ||= next.incomplete_results
  }
  // a pull request created between two pages can show up twice
  const seen = new Set<string>()
  const pullRequests = items
    .map(toPullRequest)
    .filter((pullRequest): pullRequest is PullRequest => {
      if (!pullRequest || seen.has(pullRequest.url)) {
        return false
      }
      seen.add(pullRequest.url)
      return true
    })
  return { pullRequests, totalCount: first.total_count, incomplete }
}
