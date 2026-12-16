// Settings of the page: which pull requests to fetch and which ones to hide.
// They are kept in the browser, and can travel in a link to share them.

export type Settings = {
  // GitHub organizations to search
  organizations: string[]
  // authors of the pull requests, as the search qualifier wants them (app/renovate)
  authors: string[]
  // repositories whose pull requests are hidden, as owner/name
  excludedRepositories: string[]
  // whole words that hide a pull request when its title contains one of them
  excludedWords: string[]
  // minutes between two automatic refreshes
  refreshMinutes: number
}

export const MIN_REFRESH_MINUTES = 5

export const DEFAULT_SETTINGS: Settings = {
  organizations: ['NethServer', 'nethesis'],
  authors: ['app/renovate'],
  excludedRepositories: [
    'nethesis/freshdesk-kapa',
    'nethesis/icaro',
    'nethesis/nethmeet',
    'NethServer/gh-ns8',
    'NethServer/nethsecurity',
    'NethServer/nethsecurity-monitoring',
    'NethServer/ns8-metrics',
    'NethServer/ns8-repomd',
    'NethServer/ns8-terraform-infra',
  ],
  excludedWords: ['docker', 'gin', 'golang'],
  refreshMinutes: 15,
}

const STORAGE_KEY = 'renovate-neth-prs:settings:v1'
export const SETTINGS_HASH_PREFIX = '#settings='

function cleanList(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return []
  }
  const items = value
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim())
    .filter((item) => item !== '')
  // keep the first spelling of each item, ignoring case
  const seen = new Set<string>()
  return items.filter((item) => {
    const key = item.toLowerCase()
    if (seen.has(key)) {
      return false
    }
    seen.add(key)
    return true
  })
}

// Turns any parsed JSON into valid settings: a missing or wrong field takes
// its default, so an old or edited value never breaks the page
export function normalizeSettings(value: unknown): Settings {
  const input = (typeof value === 'object' && value !== null ? value : {}) as Record<
    string,
    unknown
  >
  const organizations = cleanList(input.organizations)
  const authors = cleanList(input.authors)
  const refreshMinutes = Number(input.refreshMinutes)
  return {
    organizations: organizations.length ? organizations : [...DEFAULT_SETTINGS.organizations],
    authors: authors.length ? authors : [...DEFAULT_SETTINGS.authors],
    excludedRepositories: Array.isArray(input.excludedRepositories)
      ? cleanList(input.excludedRepositories)
      : [...DEFAULT_SETTINGS.excludedRepositories],
    excludedWords: Array.isArray(input.excludedWords)
      ? cleanList(input.excludedWords)
      : [...DEFAULT_SETTINGS.excludedWords],
    refreshMinutes:
      Number.isInteger(refreshMinutes) && refreshMinutes >= MIN_REFRESH_MINUTES
        ? refreshMinutes
        : DEFAULT_SETTINGS.refreshMinutes,
  }
}

export function loadSettings(): Settings {
  try {
    const saved = localStorage.getItem(STORAGE_KEY)
    if (saved) {
      return normalizeSettings(JSON.parse(saved))
    }
  } catch {
    // storage unavailable or value not valid: use the defaults
  }
  return normalizeSettings(DEFAULT_SETTINGS)
}

export function saveSettings(settings: Settings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings))
  } catch {
    // storage unavailable: the settings last until the page is closed
  }
}

// base64url of the UTF-8 JSON, so the link survives chat apps and emails
export function encodeSettings(settings: Settings): string {
  const bytes = new TextEncoder().encode(JSON.stringify(settings))
  let binary = ''
  bytes.forEach((byte) => (binary += String.fromCharCode(byte)))
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function decodeSettings(encoded: string): Settings | null {
  try {
    const base64 = encoded.replace(/-/g, '+').replace(/_/g, '/')
    const binary = atob(base64)
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0))
    return normalizeSettings(JSON.parse(new TextDecoder().decode(bytes)))
  } catch {
    return null
  }
}

export function settingsFromHash(hash: string): Settings | null {
  if (!hash.startsWith(SETTINGS_HASH_PREFIX)) {
    return null
  }
  return decodeSettings(hash.slice(SETTINGS_HASH_PREFIX.length))
}

export function settingsLink(settings: Settings, location: Location): string {
  return `${location.origin}${location.pathname}${SETTINGS_HASH_PREFIX}${encodeSettings(settings)}`
}

// the query of the GitHub search API: changing it needs a new fetch, while
// the exclusions apply to the data already loaded
export function searchQuery(settings: Settings): string {
  return [
    'is:pr',
    'is:open',
    'archived:false',
    ...settings.authors.map((author) => `author:${author}`),
    ...settings.organizations.map((organization) => `org:${organization}`),
  ].join(' ')
}
