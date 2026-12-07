import { JSDOM } from 'jsdom'

import { crumbFieldName } from '#/server/common/constants/crumb.js'
import { createServer } from '#/server/server.js'
import { signedInAs } from '#/test-helpers/signed-in.js'
import { withCrumb } from '#/test-helpers/crumb.js'

vi.mock('#/server/common/helpers/audit-write-action.js', () => ({
  auditWriteAction: vi.fn()
}))

const auth = signedInAs()

const clientId = '1c847b529de64a03b7f852c96e1d4a37'

const clientWith = (secretCount) => ({
  clientId,
  clientName: 'Skipflow_Test',
  tenantServiceName: 'waste-movement-external-api',
  secrets: Array.from({ length: secretCount }, (_, i) => ({
    createdAt: `202${i}-01-01T10:00:00.000Z`
  }))
})

function cookiesFrom(headers) {
  return [headers['set-cookie']]
    .flat()
    .filter(Boolean)
    .map((cookie) => cookie.split(';')[0])
    .join('; ')
}

describe('Anti-CSRF tokens', () => {
  let server
  let fetchMock

  beforeAll(async () => {
    server = await createServer()
    await server.initialize()
  })

  afterAll(async () => {
    await server.stop({ timeout: 0 })
  })

  beforeEach(() => {
    fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  function clientSyncHas(client) {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve(client)
    })
  }

  describe.each([
    ['the create page', '/software-providers/create', null],
    ['a client page with one secret', `/software-providers/${clientId}`, 1],
    ['the remove secret page', `/software-providers/${clientId}/remove`, 2],
    ['the replace secret page', `/software-providers/${clientId}/replace`, 1],
    ['the delete page', `/software-providers/${clientId}/delete`, 1]
  ])('On %s', (_, url, secretCount) => {
    test('Should put the crumb from its cookie in every POST form', async () => {
      if (secretCount) {
        clientSyncHas(clientWith(secretCount))
      }

      const { statusCode, payload, headers } = await server.inject({
        method: 'GET',
        url,
        auth
      })
      expect(statusCode).toEqual(200)

      const forms = [
        ...new JSDOM(payload).window.document.querySelectorAll(
          'form[method="post"]'
        )
      ]
      expect(forms.length).toBeGreaterThan(0)

      const cookieCrumb = cookiesFrom(headers).match(
        new RegExp(`${crumbFieldName}=([^;]+)`)
      )?.[1]
      expect(cookieCrumb).toBeTruthy()

      for (const form of forms) {
        const input = form.querySelector(
          `input[type="hidden"][name="${crumbFieldName}"]`
        )
        expect(input?.value).toEqual(cookieCrumb)
      }
    })

    test('Should set the crumb cookie HttpOnly and SameSite=Lax', async () => {
      if (secretCount) {
        clientSyncHas(clientWith(secretCount))
      }

      const { headers } = await server.inject({ method: 'GET', url, auth })
      const cookie = [headers['set-cookie']]
        .flat()
        .find((c) => c.startsWith('csrf_token='))

      expect(cookie).toContain('HttpOnly')
      expect(cookie).toContain('SameSite=Lax')
    })
  })

  describe.each([
    ['create', '/software-providers/create', { clientName: 'Any_Name' }],
    ['add a secret', `/software-providers/${clientId}/add-secret`, {}],
    ['remove a secret', `/software-providers/${clientId}/remove`, {}],
    ['replace a secret', `/software-providers/${clientId}/replace`, {}],
    ['delete', `/software-providers/${clientId}/delete`, {}]
  ])('Posting to %s', (_, url, payload) => {
    test('Should be refused without a crumb', async () => {
      const { statusCode } = await server.inject({
        method: 'POST',
        url,
        auth,
        payload
      })

      expect(statusCode).toEqual(403)
      expect(fetchMock).not.toHaveBeenCalled()
    })

    test('Should be refused with a crumb that does not match its cookie', async () => {
      const { statusCode } = await server.inject({
        method: 'POST',
        url,
        auth,
        headers: { cookie: 'csrf_token=the-real-crumb' },
        payload: { ...payload, csrf_token: 'a-forged-crumb' }
      })

      expect(statusCode).toEqual(403)
      expect(fetchMock).not.toHaveBeenCalled()
    })

    test('Should be refused with a crumb but no cookie', async () => {
      const { statusCode } = await server.inject({
        method: 'POST',
        url,
        auth,
        payload: { ...payload, csrf_token: 'a-crumb' }
      })

      expect(statusCode).toEqual(403)
      expect(fetchMock).not.toHaveBeenCalled()
    })

    test('Should be accepted with the crumb from its cookie', async () => {
      clientSyncHas(clientWith(1))

      const { statusCode } = await server.inject(
        withCrumb({ method: 'POST', url, auth, payload })
      )
      expect(statusCode).not.toEqual(403)
    })
  })
})
