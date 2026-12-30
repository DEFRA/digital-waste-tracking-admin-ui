import { JSDOM } from 'jsdom'

import { createServer } from '#/server/server.js'
import { config } from '#/config/config.js'
import { statusCodes } from '#/server/common/constants/status-codes.js'
import { paths } from '#/server/common/constants/paths.js'

const documentOf = (html) => new JSDOM(html).window.document

/**
 * The cookies a browser holds, with whether it sends them on another site's
 * form post, which only SameSite=None cookies go with. A cookie set to expire
 * is deleted, as a browser deletes it
 */
function cookieJar() {
  const cookies = {}
  return {
    get: (name) => cookies[name],
    /** @param {Record<string, string>} values - Cookies to hold, and no others */
    replaceWith(values) {
      Object.keys(cookies).forEach((name) => delete cookies[name])
      Object.entries(values).forEach(([name, value]) => {
        cookies[name] = { value, crossSite: false }
      })
    },
    keep(response) {
      ;(response.headers['set-cookie'] ?? []).forEach((setCookie) => {
        const [nameValue, ...attributes] = setCookie.split(';')
        const [name, ...value] = nameValue.split('=')
        if (attributes.some((attribute) => /^\s*Max-Age=0$/i.test(attribute))) {
          delete cookies[name]
        } else {
          cookies[name] = {
            value: value.join('='),
            crossSite: attributes.some((attribute) =>
              /^\s*SameSite=None$/i.test(attribute)
            )
          }
        }
      })
      return response
    },
    /** @param {boolean} [crossSiteOnly] - Only those sent on another site's form post */
    header: (crossSiteOnly = false) =>
      Object.entries(cookies)
        .filter(([, { crossSite }]) => crossSite || !crossSiteOnly)
        .map(([name, { value }]) => `${name}=${value}`)
        .join('; ')
  }
}
const textOf = (element) => element.textContent.replace(/\s+/g, ' ').trim()
const headingsOf = (document) =>
  [...document.querySelectorAll('main h1')].map(textOf)
const listItemsOf = (document) =>
  [...document.querySelectorAll('main ul.govuk-list--bullet li')].map(textOf)

/**
 * Signed out, the header has the green line, and there's no navigation
 *
 * @param {Document} document
 */
function expectSignedOutHeader(document) {
  expect(
    document
      .querySelector('header.defra-header')
      .classList.contains('app-defra-header--green-line')
  ).toBe(true)
  expect(document.querySelector('nav')).toBeNull()
  // One header, main and footer landmark each
  expect(document.querySelectorAll('header')).toHaveLength(1)
  expect(document.querySelectorAll('main')).toHaveLength(1)
  expect(document.querySelectorAll('footer')).toHaveLength(1)
}

/**
 * @param {Document} document
 * @param {String} tryAgainHref - Where "Try signing in again" goes
 */
function expectErrorPage(document, tryAgainHref) {
  expect(document.title.trim()).toEqual(
    'Error: There was a problem signing you in - Local - DWT admin portal'
  )
  expect(headingsOf(document)).toEqual(['There was a problem signing you in'])
  expect(textOf(document.querySelector('main p'))).toEqual(
    'You have not been signed in. You will need to try again.'
  )
  expectSignedOutHeader(document)

  const button = document.querySelector(
    '[data-testid="try-signing-in-again-button"]'
  )
  expect(textOf(button)).toEqual('Try signing in again')
  expect(button.getAttribute('href')).toEqual(tryAgainHref)
}

describe('Signing in with Entra ID', () => {
  let server
  let oidc

  const claims = {
    oid: 'user-object-id',
    preferred_username: 'jo.bloggs@defra.gov.uk',
    email: 'jo.bloggs@example.com',
    name: 'Jo Bloggs',
    roles: ['Admin']
  }

  let jar
  const get = async (url) =>
    jar.keep(
      await server.inject({
        method: 'GET',
        url,
        headers: { cookie: jar.header() }
      })
    )

  beforeAll(async () => {
    server = await createServer()
    await server.initialize()
    oidc = server.plugins['hapi-auth-oidc'].oidc
    // A page that fails, to sign out from its error page
    server.route({
      method: 'GET',
      path: '/test-fails',
      handler: () => {
        throw new Error('Backend unavailable')
      }
    })
  })

  afterAll(async () => {
    await server.stop({ timeout: 0 })
  })

  beforeEach(() => {
    jar = cookieJar()
    vi.spyOn(oidc, 'login').mockImplementation((_request, h) =>
      h.redirect('https://entra.example/authorize').takeover()
    )
    vi.spyOn(oidc, 'callback').mockResolvedValue({ claims })
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  test('Should send someone who is not signed in to sign in, then back to the page', async () => {
    const { statusCode, headers } = await get('/software-providers')

    expect(statusCode).toEqual(statusCodes.found)
    expect(headers.location).toEqual(
      '/sign-in?redirectTo=%2Fsoftware-providers'
    )
  })

  test("Should keep the page's query, so it comes back to the same page", async () => {
    const { headers } = await get('/software-providers?sort=name')

    expect(headers.location).toEqual(
      '/sign-in?redirectTo=%2Fsoftware-providers%3Fsort%3Dname'
    )
  })

  test('Should send them to Entra ID to sign in', async () => {
    const { statusCode, headers } = await get('/login?redirectTo=%2F')

    expect(statusCode).toEqual(statusCodes.found)
    expect(headers.location).toEqual('https://entra.example/authorize')
  })

  test('Should sign them in when Entra ID sends them back, and take them to where they were going', async () => {
    await get('/login?redirectTo=%2Fsoftware-providers%2Fcreate')

    const { statusCode, headers } = await get('/auth?code=a-code&state=a-state')

    expect(statusCode).toEqual(statusCodes.found)
    expect(headers.location).toEqual('/software-providers/create')

    const home = await get('/')
    expect(home.statusCode).toEqual(statusCodes.ok)
  })

  test('Should know them by their Entra ID username', async () => {
    let credentials
    server.ext('onPreResponse', (request, h) => {
      if (request.path === '/') {
        credentials = request.auth.credentials
      }
      return h.continue
    })

    await get('/login')
    await get('/auth?code=a-code&state=a-state')
    await get('/')

    expect(credentials).toEqual({
      id: 'user-object-id',
      username: 'jo.bloggs@defra.gov.uk',
      name: 'Jo Bloggs',
      roles: ['Admin'],
      scope: ['Admin']
    })
  })

  describe('Roles', () => {
    // Their claims, with only the roles given
    const signInWith = async (roleClaims) => {
      const { roles, ...withoutRoles } = claims
      oidc.callback.mockResolvedValue({
        claims: { ...withoutRoles, ...roleClaims }
      })
      await get('/login')
      await get('/auth?code=a-code&state=a-state')
    }

    // Takes the roles out of the session, as one from before roles were kept
    let stripRoles = false

    beforeAll(() => {
      server.ext('onPreAuth', (request, h) => {
        const user = request.yar.get('signedInUser')
        if (stripRoles && user) {
          const { roles, ...before } = user
          request.yar.set('signedInUser', before)
        }
        return h.continue
      })
    })

    beforeEach(() => {
      // The pages' backends, with nothing in them
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue({
          ok: true,
          status: statusCodes.ok,
          json: () => Promise.resolve([])
        })
      )
    })

    afterEach(() => {
      config.set('entra.localRoles', [])
      config.reset('accessEmail')
      stripRoles = false
      vi.unstubAllGlobals()
    })

    test('Should let someone with the admin role see every page', async () => {
      await signInWith({ roles: ['Admin'] })

      expect((await get('/')).statusCode).toEqual(statusCodes.ok)
      expect((await get('/software-providers')).statusCode).toEqual(
        statusCodes.ok
      )
      expect((await get('/reporting/waste-organisations')).statusCode).toEqual(
        statusCodes.ok
      )
    })

    test.each([
      ['no roles', {}],
      ['an empty list of roles', { roles: [] }],
      ['only other roles', { roles: ['admin', 'ADMIN', 'reader'] }]
    ])(
      'Should show someone with %s the no access page on every page',
      async (_, roleClaims) => {
        await signInWith(roleClaims)

        for (const page of [
          '/',
          '/software-providers',
          '/software-providers/create',
          '/reporting/waste-organisations'
        ]) {
          const { statusCode, result } = await get(page)
          const document = documentOf(result)

          expect(statusCode).toEqual(statusCodes.forbidden)
          expect(document.title.trim()).toEqual(
            'You do not have access to this service - Local - DWT admin portal'
          )
          expect(headingsOf(document)).toEqual([
            'You do not have access to this service'
          ])
          expect([...document.querySelectorAll('main p')].map(textOf)).toEqual([
            'If you think you should have access, email wastetracking_developers@defra.gov.uk.'
          ])
          // The address is the link, and the full stop after it isn't
          const link = document.querySelector('main p a')
          expect(textOf(link)).toEqual('wastetracking_developers@defra.gov.uk')
          expect(link.getAttribute('href')).toEqual(
            'mailto:wastetracking_developers@defra.gov.uk'
          )
          expect(link.classList.contains('govuk-link')).toBe(true)
          expect(
            document.querySelector('main button, main .govuk-button')
          ).toBeNull()
          expectSignedOutHeader(document)
        }
      }
    )

    test('Should give the address set in ACCESS_EMAIL', async () => {
      config.set('accessEmail', 'admin-ui-access@defra.gov.uk')
      await signInWith({})

      const document = documentOf((await get('/')).result)
      const link = document.querySelector('main p a')
      expect(textOf(link)).toEqual('admin-ui-access@defra.gov.uk')
      expect(link.getAttribute('href')).toEqual(
        'mailto:admin-ui-access@defra.gov.uk'
      )
    })

    test('Should show someone with the role the DWT admin portal page when they sign in', async () => {
      await signInWith({ roles: ['Admin'] })

      const document = documentOf((await get('/')).result)
      expect(headingsOf(document)).toEqual(['DWT admin portal'])
    })

    test('Should send someone without the role to the page, not round sign in again', async () => {
      await signInWith({})

      const { statusCode, headers } = await get(
        '/sign-in?redirectTo=%2Fsoftware-providers'
      )
      expect(statusCode).toEqual(statusCodes.found)
      expect(headers.location).toEqual('/software-providers')
    })

    test('Should add the local roles, for floci-az, which gives none', async () => {
      config.set('entra.localRoles', ['Admin'])
      await signInWith({})

      expect((await get('/software-providers')).statusCode).toEqual(
        statusCodes.ok
      )
    })

    test('Should ask someone signed in before roles were kept to sign in again', async () => {
      await signInWith({ roles: ['Admin'] })
      expect((await get('/')).statusCode).toEqual(statusCodes.ok)

      // Their session, as it was before roles were kept
      stripRoles = true
      const { statusCode, headers } = await get('/')

      expect(statusCode).toEqual(statusCodes.found)
      expect(headers.location).toMatch(/^\/sign-in/)
    })
  })

  test('Should start a new session when they sign in, so the one before stays signed out', async () => {
    await get('/login')
    await get('/auth?code=a-code&state=a-state')
    const before = jar.get('session').value

    await get('/login')
    await get('/auth?code=a-code&state=a-state')
    expect((await get('/')).statusCode).toEqual(statusCodes.ok)

    // As someone holding the cookie from before signing in again would
    jar.replaceWith({ session: before })
    const { headers } = await get('/')
    expect(headers.location).toMatch(/^\/sign-in/)
  })

  test.each([
    ['another site', 'https://example.com/'],
    ['a protocol-relative address', '//example.com/']
  ])(
    'Should not send them on to %s after signing in',
    async (_, redirectTo) => {
      await get(`/login?redirectTo=${encodeURIComponent(redirectTo)}`)

      const { headers } = await get('/auth?code=a-code&state=a-state')

      expect(headers.location).toEqual('/')
    }
  )

  test('Should show the error page, not start signing in again, when signing in fails', async () => {
    oidc.callback.mockRejectedValue(new Error('state mismatch'))

    await get('/login?redirectTo=%2Fsoftware-providers')
    const { statusCode, headers, result } = await get(
      '/auth?code=a-code&state=wrong'
    )

    expect(statusCode).toEqual(statusCodes.forbidden)
    expect(headers.location).toBeUndefined()
    expectErrorPage(
      documentOf(result),
      '/login?redirectTo=%2Fsoftware-providers'
    )

    const home = await get('/')
    expect(home.headers.location).toMatch(/^\/sign-in/)
  })

  test('Should show the error page, not try to sign in again, when Entra ID cannot be reached', async () => {
    oidc.login.mockRejectedValue(new Error('fetch failed'))

    const { statusCode, headers, result } = await get('/login')

    expect(statusCode).toEqual(statusCodes.badGateway)
    expect(headers.location).toBeUndefined()
    expectErrorPage(documentOf(result), '/login')
  })

  test('Should sign them out when signing in again fails', async () => {
    await get('/login')
    await get('/auth?code=a-code&state=a-state')
    expect((await get('/')).statusCode).toEqual(statusCodes.ok)

    oidc.callback.mockRejectedValue(new Error('cancelled'))
    await get('/login')
    await get('/auth?error=access_denied&state=a-state')

    expect((await get('/')).headers.location).toMatch(/^\/sign-in/)
  })

  describe('Signing out', () => {
    const signIn = async () => {
      await get('/login')
      await get('/auth?code=a-code&state=a-state')
    }

    // As the sign out button's form does, with the crumb from the page
    const signOut = async (crumb = jar.get('csrf_token')?.value) =>
      jar.keep(
        await server.inject({
          method: 'POST',
          url: '/sign-out',
          headers: { cookie: jar.header() },
          payload: crumb === null ? {} : { csrf_token: crumb }
        })
      )

    test('Should have a sign out button that posts the crumb', async () => {
      await signIn()
      const document = documentOf((await get('/')).result)

      const form = document.querySelector('.app-sign-out form')
      expect(form.getAttribute('method')).toEqual('post')
      expect(form.getAttribute('action')).toEqual('/sign-out')
      expect(
        form.querySelector('input[name="csrf_token"]').getAttribute('value')
      ).toEqual(jar.get('csrf_token').value)
      expect(textOf(form.querySelector('button'))).toEqual('Sign out')
    })

    test('Should sign them out, and say so on the sign in page', async () => {
      await signIn()
      await get('/')

      const { statusCode, headers } = await signOut()

      expect(statusCode).toEqual(statusCodes.found)
      expect(headers.location).toEqual('/sign-in')

      const document = documentOf((await get('/sign-in')).result)
      expect(
        textOf(document.querySelector('[data-testid="signed-out-alert"]'))
      ).toEqual(
        "Signed out You have signed out of DWT admin portal. You're still signed in to your Microsoft account."
      )
      expectSignedOutHeader(document)

      // Only straight after signing out
      const again = documentOf((await get('/sign-in')).result)
      expect(again.querySelector('[data-testid="signed-out-alert"]')).toBeNull()

      expect((await get('/')).headers.location).toMatch(/^\/sign-in/)
    })

    test('Should end the session, so its cookie no longer signs them in', async () => {
      await signIn()
      await get('/')
      const before = jar.get('session').value

      await signOut()

      // As someone holding the cookie from before signing out would
      jar.replaceWith({ session: before })
      expect((await get('/')).headers.location).toMatch(/^\/sign-in/)
    })

    test('Should not sign them out without the crumb, so another site cannot', async () => {
      await signIn()
      await get('/')

      const { statusCode } = await signOut(null)

      expect(statusCode).toEqual(statusCodes.forbidden)
      expect((await get('/')).statusCode).toEqual(statusCodes.ok)
    })

    test('Should sign them out from an error page', async () => {
      await signIn()

      const failed = await get('/test-fails')
      expect(failed.statusCode).toEqual(statusCodes.internalServerError)
      const crumb = documentOf(failed.result)
        .querySelector('.app-sign-out input[name="csrf_token"]')
        .getAttribute('value')

      const { statusCode, headers } = await signOut(crumb)

      expect(statusCode).toEqual(statusCodes.found)
      expect(headers.location).toEqual('/sign-in')
      expect((await get('/')).headers.location).toMatch(/^\/sign-in/)
    })

    test('Should not start a session for someone who just visits the sign in page', async () => {
      const { headers } = await get('/sign-in')

      expect(
        (headers['set-cookie'] ?? []).some((cookie) =>
          cookie.startsWith('session=')
        )
      ).toBe(false)
    })

    test('Should still go to the sign in page when their session has already ended', async () => {
      await get('/sign-in')

      const { statusCode, headers } = await signOut()

      expect(statusCode).toEqual(statusCodes.found)
      expect(headers.location).toEqual('/sign-in')
    })
  })

  describe('Sign in page', () => {
    test('Should send someone already signed in straight on to where they were going', async () => {
      await get('/login')
      await get('/auth?code=a-code&state=a-state')

      const { statusCode, headers } = await get(
        '/sign-in?redirectTo=%2Fsoftware-providers'
      )

      expect(statusCode).toEqual(statusCodes.found)
      expect(headers.location).toEqual('/software-providers')
    })

    test('Should say what the portal is for, with a button to sign in', async () => {
      const { statusCode, result } = await get(
        '/sign-in?redirectTo=%2Fsoftware-providers'
      )
      const document = documentOf(result)

      expect(statusCode).toEqual(statusCodes.ok)
      expect(document.title.trim()).toEqual(
        'Sign in - Local - DWT admin portal'
      )
      expect(headingsOf(document)).toEqual(['Sign in to DWT admin portal'])
      expect(textOf(document.querySelector('main p'))).toEqual(
        'DWT admin portal allows you to:'
      )
      expect(listItemsOf(document)).toEqual([
        'manage software provider credentials',
        'search waste organisations'
      ])
      expectSignedOutHeader(document)

      // Then on to where they were going, once signed in
      const button = document.querySelector(
        '[data-testid="continue-to-sign-in-button"]'
      )
      expect(textOf(button)).toEqual('Continue to sign in')
      expect(button.getAttribute('href')).toEqual(
        '/login?redirectTo=%2Fsoftware-providers'
      )
    })

    test.each([
      ['nowhere in particular', '/sign-in', '/login'],
      ['another site', '/sign-in?redirectTo=%2F%2Fexample.com', '/login']
    ])(
      'Should start signing in for the home page when going %s',
      async (_, url, href) => {
        const document = documentOf((await get(url)).result)

        expect(
          document
            .querySelector('[data-testid="continue-to-sign-in-button"]')
            .getAttribute('href')
        ).toEqual(href)
      }
    )
  })
})

describe('Signing in with Entra ID on CDP, where cookies are secure', () => {
  let server
  let oidc

  let jar
  const get = async (url) =>
    jar.keep(
      await server.inject({
        method: 'GET',
        url,
        headers: { cookie: jar.header() }
      })
    )
  // As Entra ID's page sends them back: a form post from its own site, with
  // no anti-CSRF token
  const postFromEntra = async (payload) =>
    jar.keep(
      await server.inject({
        method: 'POST',
        url: paths.signInCallback,
        headers: {
          cookie: jar.header(true),
          'content-type': 'application/x-www-form-urlencoded'
        },
        payload: new URLSearchParams(payload).toString()
      })
    )

  beforeAll(async () => {
    config.set('session.cookie.secure', true)
    server = await createServer()
    await server.initialize()
    oidc = server.plugins['hapi-auth-oidc'].oidc
  })

  afterAll(async () => {
    await server.stop({ timeout: 0 })
    config.reset('session.cookie.secure')
  })

  beforeEach(() => {
    jar = cookieJar()
    vi.spyOn(oidc, 'login').mockImplementation((_request, h) =>
      h.redirect('https://entra.example/authorize').takeover()
    )
    vi.spyOn(oidc, 'callback').mockResolvedValue({
      claims: { oid: 'user-object-id', name: 'Jo Bloggs', roles: ['Admin'] }
    })
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  test("Should sign them in when Entra ID posts them back, and take them to where they were going, without the session's cookie", async () => {
    await get('/login?redirectTo=%2Fsoftware-providers%2Fcreate')

    const { statusCode, headers } = await postFromEntra({
      code: 'a-code',
      state: 'a-state'
    })

    expect(statusCode).toEqual(statusCodes.found)
    expect(headers.location).toEqual('/software-providers/create')

    const home = await get('/')
    expect(home.statusCode).toEqual(statusCodes.ok)
  })

  test('Should show the error page, still going on to where they were going, when the post back fails', async () => {
    oidc.callback.mockRejectedValue(new Error('state mismatch'))

    await get('/login?redirectTo=%2Fsoftware-providers')
    const { statusCode, result } = await postFromEntra({
      error: 'access_denied',
      state: 'a-state'
    })

    expect(statusCode).toEqual(statusCodes.forbidden)
    expect(
      documentOf(result)
        .querySelector('[data-testid="try-signing-in-again-button"]')
        .getAttribute('href')
    ).toEqual('/login?redirectTo=%2Fsoftware-providers')
  })

  test("Should keep where they were going in a cookie that comes back on Entra ID's post, and only to it", async () => {
    const { headers } = await get('/login?redirectTo=%2Fsoftware-providers')

    const setCookie = headers['set-cookie'].find((value) =>
      value.startsWith('sign-in-redirect=')
    )
    expect(setCookie).toMatch(/; Secure/)
    expect(setCookie).toMatch(/; HttpOnly/)
    expect(setCookie).toMatch(/; SameSite=None/)
    expect(setCookie).toMatch(/; Path=\/auth/)
    expect(setCookie).toMatch(/; Max-Age=1800/)
  })

  test("Should keep the sign-in's own cookie where Entra ID's post brings it back, and only to it", () => {
    expect(server.states.cookies['hapi-auth-oidc']).toMatchObject({
      isSecure: true,
      isSameSite: 'None',
      path: paths.signInCallback,
      ttl: 30 * 60 * 1000
    })
  })
})

describe('Signing in locally, where cookies are not secure', () => {
  test('Should use Lax cookies, which floci-az sends back with its redirect, as browsers refuse SameSite=None without Secure', async () => {
    const server = await createServer()
    await server.initialize()

    expect(server.states.cookies['hapi-auth-oidc'].isSameSite).toEqual('Lax')
    expect(server.states.cookies['sign-in-redirect']).toMatchObject({
      isSecure: false,
      isSameSite: 'Lax'
    })

    await server.stop({ timeout: 0 })
  })
})
