import { createServer } from '#/server/server.js'
import { signedInAs } from '#/test-helpers/signed-in.js'

describe('#contentSecurityPolicy', () => {
  let server

  beforeAll(async () => {
    server = await createServer()
    await server.initialize()
  })

  afterAll(async () => {
    await server.stop({ timeout: 0 })
  })

  test('Should set the CSP policy header', async () => {
    const resp = await server.inject({
      method: 'GET',
      url: '/',
      auth: signedInAs()
    })

    expect(resp.headers['content-security-policy']).toBeDefined()
  })

  test('Should let a form be redirected to Entra ID to sign in again', async () => {
    const resp = await server.inject({
      method: 'GET',
      url: '/',
      auth: signedInAs()
    })

    // The tests' made-up Entra ID (see vitest.config.js)
    expect(resp.headers['content-security-policy']).toContain(
      "form-action 'self' https://entra.example"
    )
  })

  test('Should not allow a <base> tag to change where resources load from', async () => {
    const resp = await server.inject({
      method: 'GET',
      url: '/',
      auth: signedInAs()
    })

    // base-uri does not fall back to default-src, so it must be set explicitly
    expect(resp.headers['content-security-policy']).toContain(
      "base-uri 'none'"
    )
  })

  test('Should not allow wildcard or overly broad scheme sources', async () => {
    const resp = await server.inject({
      method: 'GET',
      url: '/',
      auth: signedInAs()
    })

    const policy = resp.headers['content-security-policy']

    // Each directive's sources, e.g. "connect-src 'self'" gives ['connect-src', "'self'"]
    const directives = policy.split(';').map((directive) => directive.trim())

    // A scheme-only source such as wss: or data: allows any host over that
    // scheme, so every source must be 'self', 'none' or a full origin
    const schemeOnlySource = /^[a-z][a-z0-9+.-]*:$/i

    const broadSources = directives.flatMap((directive) => {
      const [name, ...sources] = directive.split(/\s+/)
      return sources
        .filter(
          (source) =>
            source === '*' ||
            schemeOnlySource.test(source) ||
            source.startsWith('*.')
        )
        .map((source) => `${name} ${source}`)
    })

    expect(broadSources).toEqual([])
  })
})
