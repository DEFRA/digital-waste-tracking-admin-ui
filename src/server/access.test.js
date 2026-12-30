import { createServer } from '#/server/server.js'
import { config } from '#/config/config.js'
import { paths } from '#/server/common/constants/paths.js'

// What each route lets in, so a new page can't be left open by mistake
describe('Who can see which pages', () => {
  let server

  beforeAll(async () => {
    server = await createServer()
    await server.initialize()
  })

  afterAll(async () => {
    await server.stop({ timeout: 0 })
  })

  const access = (route) => {
    const auth = server.auth.lookup(route)
    if (!auth) {
      return 'anyone'
    }
    const scope = auth.access?.[0]?.scope?.selection
    return scope ? `signed in with ${scope.join(' or ')}` : 'signed in'
  }

  const routes = () =>
    server.table().map((route) => ({ path: route.path, access: access(route) }))

  test('Should only let anyone see the sign-in pages, assets and health check', () => {
    const open = server
      .table()
      .filter((route) => access(route) === 'anyone')
      .map((route) => `${route.method} ${route.path}`)

    expect(open.sort()).toEqual(
      [
        'get /favicon.ico',
        'get /health',
        'get /public/{param*}',
        `get ${paths.startSignIn}`,
        // Entra ID posts the code back, and floci-az redirects with it
        `get ${paths.signInCallback}`,
        `post ${paths.signInCallback}`
      ].sort()
    )
  })

  test('Should let anyone signed in see the sign in page and sign out, and no other', () => {
    const signedIn = routes()
      .filter((route) => route.access === 'signed in')
      .map((route) => route.path)

    expect(signedIn.sort()).toEqual([paths.signIn, paths.signOut].sort())
  })

  test('Should need the admin role for every other page', () => {
    const others = routes().filter(
      (route) => !['anyone', 'signed in'].includes(route.access)
    )

    expect(others.length).toBeGreaterThan(0)
    others.forEach((route) => {
      expect(route).toEqual({
        path: route.path,
        access: 'signed in with Admin'
      })
    })
  })
})

describe('Local roles', () => {
  const cdpEnvironment = config.get('cdpEnvironment')

  afterEach(() => {
    config.set('entra.localRoles', [])
    config.set('cdpEnvironment', cdpEnvironment)
  })

  test.each([
    ['Admin', ['Admin']],
    [' Admin , reader ', ['Admin', 'reader']],
    ['Admin,', ['Admin']],
    ['', []]
  ])('Should read ENTRA_LOCAL_ROLES "%s" as %j', (value, roles) => {
    config.load({ entra: { localRoles: value } })

    expect(config.get('entra.localRoles')).toEqual(roles)
  })

  test('Should only accept a list of roles', () => {
    config.set('entra.localRoles', 5)

    expect(() => config.validate({ allowed: 'warn' })).toThrow(
      'entra.localRoles: must be a list'
    )
  })

  test('Should not start in a CDP environment with local roles set', async () => {
    config.set('entra.localRoles', ['Admin'])
    config.set('cdpEnvironment', 'dev')

    await expect(createServer()).rejects.toThrow(
      'ENTRA_LOCAL_ROLES can only be set locally'
    )
  })

  test('Should start locally with local roles set', async () => {
    config.set('entra.localRoles', ['Admin'])

    const server = await createServer()
    await server.initialize()
    await server.stop({ timeout: 0 })
  })
})
