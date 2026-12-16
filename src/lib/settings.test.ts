import { describe, expect, it } from 'vitest'
import {
  DEFAULT_SETTINGS,
  decodeSettings,
  encodeSettings,
  normalizeSettings,
  searchQuery,
  settingsFromHash,
} from './settings'

describe('normalizeSettings', () => {
  it('fills what is missing with the defaults', () => {
    expect(normalizeSettings({})).toEqual(DEFAULT_SETTINGS)
    expect(normalizeSettings(null)).toEqual(DEFAULT_SETTINGS)
  })

  it('keeps empty exclusions, but never empty organizations or authors', () => {
    const settings = normalizeSettings({
      organizations: [],
      authors: [' '],
      excludedRepositories: [],
      excludedWords: [],
    })
    expect(settings.organizations).toEqual(DEFAULT_SETTINGS.organizations)
    expect(settings.authors).toEqual(DEFAULT_SETTINGS.authors)
    expect(settings.excludedRepositories).toEqual([])
    expect(settings.excludedWords).toEqual([])
  })

  it('trims items and drops duplicates ignoring case', () => {
    expect(normalizeSettings({ excludedWords: [' gin ', 'GIN', 'docker', 3] }).excludedWords).toEqual(['gin', 'docker'])
  })

  it('refuses a refresh interval below the minimum', () => {
    expect(normalizeSettings({ refreshMinutes: 1 }).refreshMinutes).toBe(DEFAULT_SETTINGS.refreshMinutes)
    expect(normalizeSettings({ refreshMinutes: 30 }).refreshMinutes).toBe(30)
  })
})

describe('settings in a link', () => {
  it('survives encoding, with characters outside ASCII', () => {
    const settings = { ...DEFAULT_SETTINGS, excludedWords: ['perché', 'gin'] }
    expect(decodeSettings(encodeSettings(settings))).toEqual(settings)
    expect(encodeSettings(settings)).toMatch(/^[A-Za-z0-9_-]+$/)
  })

  it('ignores a hash that is not a settings link or is broken', () => {
    expect(settingsFromHash('#other')).toBeNull()
    expect(settingsFromHash('#settings=%%%')).toBeNull()
  })
})

describe('searchQuery', () => {
  it('names every author and organization', () => {
    expect(searchQuery(DEFAULT_SETTINGS)).toBe(
      'is:pr is:open archived:false author:app/renovate org:NethServer org:nethesis',
    )
  })
})
