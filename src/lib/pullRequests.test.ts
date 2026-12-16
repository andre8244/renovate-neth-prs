import { describe, expect, it } from 'vitest'
import {
  ageInDays,
  compareGroups,
  comparePullRequests,
  groupByUpdate,
  isExcluded,
  matchesText,
  updateOf,
  type PullRequest,
} from './pullRequests'

function pr(repository: string, number: number, title: string, createdAt = '2026-12-01T00:00:00Z'): PullRequest {
  return {
    repository,
    number,
    title,
    url: `https://github.com/${repository}/pull/${number}`,
    createdAt,
    updatedAt: createdAt,
    draft: false,
  }
}

describe('isExcluded', () => {
  const exclusions = { repositories: ['NethServer/ns8-metrics'], words: ['gin', 'docker', 'golang'] }

  it('hides an excluded repository, ignoring case', () => {
    expect(isExcluded(pr('nethserver/NS8-metrics', 1, 'update sass'), exclusions)).toBe(true)
  })

  it('hides a title that contains a whole excluded word', () => {
    expect(isExcluded(pr('a/b', 1, 'fix(deps): update module github.com/gin-contrib/cors to v1.7.11'), exclusions)).toBe(true)
    expect(isExcluded(pr('a/b', 1, 'chore(deps): update alpine docker tag to v3.23.8'), exclusions)).toBe(true)
    expect(isExcluded(pr('a/b', 1, 'update module golang.org/x/net to v0.64.0'), exclusions)).toBe(true)
  })

  it('keeps a title where the word is only part of another word', () => {
    expect(isExcluded(pr('a/b', 1, 'update dependency eslint-plugin-vue to v10'), exclusions)).toBe(false)
    expect(isExcluded(pr('a/b', 1, 'update dependency dockerode to v4'), exclusions)).toBe(false)
  })

  it('matches words with special characters literally', () => {
    expect(isExcluded(pr('a/b', 1, 'update node.js to v26'), { repositories: [], words: ['node.js'] })).toBe(true)
    expect(isExcluded(pr('a/b', 1, 'update nodexjs to v26'), { repositories: [], words: ['node.js'] })).toBe(false)
  })
})

describe('matchesText', () => {
  it('needs every word, in repository, title or number', () => {
    const item = pr('NethServer/ns8-core', 1418, 'chore(deps): update dependency axios to v1.21.1')
    expect(matchesText(item, 'core axios')).toBe(true)
    expect(matchesText(item, '#1418')).toBe(true)
    expect(matchesText(item, 'core sass')).toBe(false)
    expect(matchesText(item, '  ')).toBe(true)
  })
})

describe('updateOf', () => {
  it('drops the commit type and the update verb', () => {
    expect(updateOf('chore(deps): update dependency vue-i18n to v11 [security]')).toBe('vue-i18n to v11 [security]')
    expect(updateOf('Update dependency sass to v1.109.0')).toBe('sass to v1.109.0')
    expect(updateOf('fix(deps): update module github.com/cli/go-gh/v2 to v2.17.1')).toBe('github.com/cli/go-gh/v2 to v2.17.1')
    expect(updateOf('chore(deps): update actions/checkout action to v7')).toBe('actions/checkout action to v7')
  })
})

describe('groupByUpdate', () => {
  it('groups the same update, ignoring case, with the oldest date', () => {
    const groups = groupByUpdate([
      pr('NethServer/ns8-mail', 1, 'chore(deps): update dependency vue-i18n to v11 [security]', '2026-12-16T00:00:00Z'),
      pr('NethServer/ns8-lamp', 2, 'Update dependency vue-i18n to v11 [SECURITY]', '2026-12-15T00:00:00Z'),
      pr('NethServer/ns8-core', 3, 'chore(deps): update dependency axios to v1.21.1'),
    ])
    expect(groups).toHaveLength(2)
    const vueI18n = groups.find((group) => group.key === 'vue-i18n to v11 [security]')!
    expect(vueI18n.pullRequests.map((item) => item.repository)).toEqual(['NethServer/ns8-lamp', 'NethServer/ns8-mail'])
    expect(vueI18n.createdAt).toBe('2026-12-15T00:00:00Z')
  })
})

describe('sorting', () => {
  const a = pr('NethServer/ns8-core', 2, 'update dependency axios to v1', '2026-11-01T00:00:00Z')
  const b = pr('nethesis/vue-components', 1, 'update dependency storybook to v11', '2026-10-01T00:00:00Z')

  it('sorts pull requests by date, repository and update', () => {
    expect(comparePullRequests(a, b, 'createdAt')).toBeGreaterThan(0)
    expect(comparePullRequests(a, b, 'repository')).toBeGreaterThan(0)
    expect(comparePullRequests(a, b, 'title')).toBeLessThan(0)
  })

  it('sorts groups by number of pull requests', () => {
    const [axios, storybook] = groupByUpdate([a, b, pr('NethServer/ns8-mail', 3, 'update dependency axios to v1')])
    expect(compareGroups(axios!, storybook!, 'count')).toBeGreaterThan(0)
  })
})

describe('ageInDays', () => {
  it('counts calendar days in the local time zone', () => {
    const created = new Date(2026, 11, 15, 23, 0).toISOString()
    expect(ageInDays(created, new Date(2026, 11, 16, 1, 0))).toBe(1)
    expect(ageInDays(created, new Date(2026, 11, 15, 23, 30))).toBe(0)
    expect(ageInDays(new Date(2026, 9, 1, 12, 0).toISOString(), new Date(2026, 11, 1, 9, 0))).toBe(61)
  })
})
