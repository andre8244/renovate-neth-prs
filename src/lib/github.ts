// Calls to the GitHub API. Without a token, the search API sees only public
// repositories and allows 10 searches a minute for each IP address; with a
// token, it also sees the private repositories of the token's owner and
// allows 30 searches a minute.

import type { PullRequest } from './pullRequests'

const API = 'https://api.github.com'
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

// the token is wrong, expired or revoked
export class UnauthorizedError extends Error {
  constructor() {
    super('unauthorized')
  }
}

export class ResponseError extends Error {
  constructor(
    public status: number,
    // the message of the GitHub API, in English
    public apiMessage = '',
  ) {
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

function headers(token?: string): HeadersInit {
  return {
    Accept: 'application/vnd.github+json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  }
}

async function errorOf(response: Response): Promise<Error> {
  if (response.status === 401) {
    return new UnauthorizedError()
  }
  const retryAfter = Number(response.headers.get('retry-after'))
  const remaining = response.headers.get('x-ratelimit-remaining')
  // a 403 is a rate limit only when GitHub says so: otherwise it is a refusal
  if (response.status === 429 || (response.status === 403 && (retryAfter || remaining === '0'))) {
    const reset = Number(response.headers.get('x-ratelimit-reset'))
    const resetAt =
      retryAfter || !reset
        ? new Date(Date.now() + (retryAfter || 60) * 1000)
        : new Date(reset * 1000)
    return new RateLimitError(resetAt)
  }
  let apiMessage = ''
  try {
    const body = (await response.json()) as { message?: unknown }
    apiMessage = typeof body.message === 'string' ? body.message : ''
  } catch {
    // no JSON body
  }
  return new ResponseError(response.status, apiMessage)
}

// a request to the REST API; returns the parsed JSON body, or null when there is none
export async function rest<T = unknown>(
  path: string,
  options: { token: string; method?: string; body?: unknown; signal?: AbortSignal },
): Promise<T | null> {
  const response = await fetch(`${API}${path}`, {
    method: options.method ?? 'GET',
    headers: {
      ...headers(options.token),
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
    signal: options.signal,
  })
  if (!response.ok) {
    throw await errorOf(response)
  }
  const text = await response.text()
  return text ? (JSON.parse(text) as T) : null
}

export type GraphqlResult<T> = {
  data: T | null
  // errors about single fields, such as a repository the token cannot see
  errors?: { message: string; path?: (string | number)[] }[]
}

export async function graphql<T>(
  query: string,
  variables: Record<string, unknown>,
  token: string,
  signal?: AbortSignal,
): Promise<GraphqlResult<T>> {
  const response = await fetch(`${API}/graphql`, {
    method: 'POST',
    headers: { ...headers(token), 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables }),
    signal,
  })
  if (!response.ok) {
    throw await errorOf(response)
  }
  const result = (await response.json()) as GraphqlResult<T>
  if (!result.data) {
    throw new ResponseError(response.status, result.errors?.[0]?.message ?? '')
  }
  return result
}

export type TokenCheck =
  | { ok: true; login: string }
  | { ok: false; reason: 'invalid' | 'missingScope' | 'network' | 'server' }

// a classic token lists its scopes in X-OAuth-Scopes; a fine-grained token
// has no scopes, and GitHub checks its permissions on each request
export const REQUIRED_SCOPES = ['repo', 'workflow']

export async function checkToken(token: string): Promise<TokenCheck> {
  let response: Response
  try {
    response = await fetch(`${API}/user`, { headers: headers(token) })
  } catch {
    return { ok: false, reason: 'network' }
  }
  if (response.status === 401) {
    return { ok: false, reason: 'invalid' }
  }
  if (!response.ok) {
    return { ok: false, reason: 'server' }
  }
  // a classic token lists its scopes: repo to read and merge, workflow to merge the pull
  // requests that change a GitHub Actions workflow, such as an action update
  const scopes = response.headers.get('x-oauth-scopes')
  if (scopes !== null) {
    const granted = scopes.split(',').map((scope) => scope.trim())
    if (!REQUIRED_SCOPES.every((scope) => granted.includes(scope))) {
      return { ok: false, reason: 'missingScope' }
    }
  }
  const user = (await response.json()) as { login?: unknown }
  return typeof user.login === 'string'
    ? { ok: true, login: user.login }
    : { ok: false, reason: 'server' }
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

async function fetchPage(
  query: string,
  page: number,
  token?: string,
  signal?: AbortSignal,
): Promise<SearchResponse> {
  const params = new URLSearchParams({
    q: query,
    sort: 'created',
    order: 'asc',
    per_page: String(PAGE_SIZE),
    page: String(page),
  })
  const response = await fetch(`${API}/search/issues?${params}`, {
    headers: headers(token),
    signal,
  })
  if (!response.ok) {
    throw await errorOf(response)
  }
  return (await response.json()) as SearchResponse
}

export async function fetchPullRequests(
  query: string,
  token?: string,
  signal?: AbortSignal,
): Promise<FetchResult> {
  const first = await fetchPage(query, 1, token, signal)
  const reachable = Math.min(first.total_count, MAX_RESULTS)
  const pages = Math.ceil(reachable / PAGE_SIZE)
  const items = [...first.items]
  let incomplete = first.incomplete_results || first.total_count > MAX_RESULTS
  for (let page = 2; page <= pages; page++) {
    const next = await fetchPage(query, page, token, signal)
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
