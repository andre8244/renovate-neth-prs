// Filtering, grouping and sorting of the pull requests already loaded

export type PullRequest = {
  repository: string
  number: number
  title: string
  url: string
  createdAt: string
  updatedAt: string
  draft: boolean
}

export type UpdateGroup = {
  key: string
  // the title without the commit type, shared by every pull request of the group
  update: string
  pullRequests: PullRequest[]
  // the oldest pull request sets the date of the group
  createdAt: string
}

export type SortKey = 'createdAt' | 'repository' | 'title'
export type GroupSortKey = 'createdAt' | 'title' | 'count'

// "gin" must hide "github.com/gin-contrib/cors" but not "plugin": a word
// is a run of letters and digits, everything else separates words
function wordPattern(word: string): RegExp {
  const escaped = word.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}($|[^\\p{L}\\p{N}])`, 'iu')
}

export type Exclusions = {
  repositories: string[]
  words: string[]
}

export function isExcluded(pullRequest: PullRequest, exclusions: Exclusions): boolean {
  const repository = pullRequest.repository.toLowerCase()
  if (exclusions.repositories.some((excluded) => excluded.toLowerCase() === repository)) {
    return true
  }
  return exclusions.words.some((word) => wordPattern(word).test(pullRequest.title))
}

export function matchesText(pullRequest: PullRequest, text: string): boolean {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean)
  const haystack = `${pullRequest.repository} ${pullRequest.title} #${pullRequest.number}`.toLowerCase()
  return words.every((word) => haystack.includes(word))
}

// "chore(deps): update dependency vue-i18n to v11 [security]" and
// "fix(deps): Update dependency vue-i18n to v11 [SECURITY]" are the same update
export function updateOf(title: string): string {
  return title
    .replace(/^[a-z]+(\([^)]*\))?!?:\s*/i, '')
    .replace(/^update\s+/i, '')
    .replace(/^(dependency|module)\s+/i, '')
    .trim()
}

export function groupByUpdate(pullRequests: PullRequest[]): UpdateGroup[] {
  const groups = new Map<string, UpdateGroup>()
  for (const pullRequest of pullRequests) {
    const update = updateOf(pullRequest.title)
    const key = update.toLowerCase()
    const group = groups.get(key)
    if (group) {
      group.pullRequests.push(pullRequest)
      if (pullRequest.createdAt < group.createdAt) {
        group.createdAt = pullRequest.createdAt
      }
    } else {
      groups.set(key, {
        key,
        update,
        pullRequests: [pullRequest],
        createdAt: pullRequest.createdAt,
      })
    }
  }
  for (const group of groups.values()) {
    group.pullRequests.sort((a, b) => a.repository.localeCompare(b.repository))
  }
  return [...groups.values()]
}

const collator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true })

export function comparePullRequests(a: PullRequest, b: PullRequest, key: SortKey): number {
  if (key === 'createdAt') {
    return a.createdAt.localeCompare(b.createdAt) || collator.compare(a.repository, b.repository)
  }
  if (key === 'repository') {
    return collator.compare(a.repository, b.repository) || a.number - b.number
  }
  return collator.compare(updateOf(a.title), updateOf(b.title)) || collator.compare(a.repository, b.repository)
}

export function compareGroups(a: UpdateGroup, b: UpdateGroup, key: GroupSortKey): number {
  if (key === 'createdAt') {
    return a.createdAt.localeCompare(b.createdAt) || collator.compare(a.update, b.update)
  }
  if (key === 'count') {
    return a.pullRequests.length - b.pullRequests.length || collator.compare(a.update, b.update)
  }
  return collator.compare(a.update, b.update)
}

// calendar days in the local time zone: a pull request opened yesterday
// evening is 1 day old this morning, not 0
export function ageInDays(createdAt: string, now: Date): number {
  const created = new Date(createdAt)
  const createdDay = new Date(created.getFullYear(), created.getMonth(), created.getDate())
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  return Math.max(0, Math.round((today.getTime() - createdDay.getTime()) / 86_400_000))
}
