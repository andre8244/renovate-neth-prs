import { afterEach, describe, expect, it, vi } from 'vitest'
import { checkToken } from './github'

function mockUser(scopes: string | null) {
  const headers = new Headers(scopes === null ? {} : { 'x-oauth-scopes': scopes })
  vi.stubGlobal(
    'fetch',
    vi.fn(
      async () =>
        new Response(JSON.stringify({ login: 'alice' }), {
          status: 200,
          headers,
        }),
    ),
  )
}

describe('checkToken', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('accepts a classic token with the repo and workflow scopes', async () => {
    mockUser('repo, workflow')
    expect(await checkToken('t')).toEqual({ ok: true, login: 'alice' })
  })

  it('refuses a classic token without the workflow scope', async () => {
    mockUser('repo')
    expect(await checkToken('t')).toEqual({
      ok: false,
      reason: 'missingScope',
    })
  })

  it('accepts a token that lists no scopes, such as a fine-grained one', async () => {
    mockUser(null)
    expect(await checkToken('t')).toEqual({ ok: true, login: 'alice' })
  })
})
