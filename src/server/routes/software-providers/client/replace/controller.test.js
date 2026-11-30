import { createServer } from '#/server/server.js'
import { paths } from '#/server/common/constants/paths.js'
import { statusCodes } from '#/server/common/constants/status-codes.js'
import { getElementText } from '#/test-helpers/get-element-text.js'
import { JSDOM } from 'jsdom'
import { expectServiceErrorAlert } from '#/test-helpers/service-error-alert.js'
import { signedInAs } from '#/test-helpers/signed-in.js'
import { withCrumb } from '#/test-helpers/crumb.js'

const { mockAuditWriteAction } = vi.hoisted(() => ({
  mockAuditWriteAction: vi.fn()
}))

vi.mock('#/server/common/helpers/audit-write-action.js', () => ({
  auditWriteAction: mockAuditWriteAction
}))

const clientId = '1c847b529de64a03b7f852c96e1d4a37'

const clientCredentials = {
  clientId,
  clientName: 'Skipflow_Test',
  tenantServiceName: 'waste-movement-external-api',
  secrets: [{ createdAt: '2020-01-01T10:00:00.000Z' }]
}

describe('#replaceClientCredentialsController', () => {
  let server
  let fetchMock

  beforeAll(async () => {
    server = await createServer()
    await server.initialize()
  })

  beforeEach(() => {
    fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: statusCodes.ok,
      json: () => Promise.resolve(clientCredentials)
    })
    vi.stubGlobal('fetch', fetchMock)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  afterAll(async () => {
    await server.stop({ timeout: 0 })
  })

  test('Should show the page title', async () => {
    const { result, statusCode } = await server.inject({
      method: 'GET',
      url: `/software-providers/${clientId}/replace`,
      auth: signedInAs()
    })

    expect(statusCode).toBe(statusCodes.ok)
    const document = new JSDOM(result).window.document
    expect(document.title.trim()).toEqual(
      'Replace the client secret - Local - DWT admin portal'
    )
    expect(getElementText(document, 'app-heading-title')).toEqual(
      'Are you sure you want to replace the current secret?'
    )
    expect(getElementText(document, 'interruption-card-text')).toContain(
      'The current secret for Skipflow_Test will stop working'
    )
  })

  test.each([
    ['no secrets', []],
    [
      'two secrets',
      [
        { createdAt: '2024-03-01T10:00:00.000Z' },
        { createdAt: '2020-01-01T10:00:00.000Z' }
      ]
    ]
  ])(
    'Should send the user back to the client when it has %s',
    async (_, secrets) => {
      fetchMock.mockResolvedValue({
        ok: true,
        status: statusCodes.ok,
        json: () => Promise.resolve({ ...clientCredentials, secrets })
      })

      const { statusCode, headers } = await server.inject({
        method: 'GET',
        url: `/software-providers/${clientId}/replace`,
        auth: signedInAs()
      })

      // Replacing is only for a client with its one secret
      expect(statusCode).toEqual(statusCodes.found)
      expect(headers.location).toEqual(`/software-providers/${clientId}`)
      expect(fetchMock).toHaveBeenCalledTimes(1)
    }
  )

  test('Should show the error page when the client credentials cannot be fetched', async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      status: statusCodes.internalServerError,
      statusText: 'Internal Server Error'
    })

    const { statusCode } = await server.inject({
      method: 'GET',
      url: `/software-providers/${clientId}/replace`,
      auth: signedInAs()
    })

    expect(statusCode).toBe(statusCodes.internalServerError)
  })

  describe('Replacing the secret', () => {
    const rotated = { clientId, clientSecret: 'rotated-client-secret' }

    /**
     * Client Sync answers the GET for the client and its secrets, and then the
     * POST that rotates them
     */
    function clientSyncRespondsWith({
      rotate: rotateResponse,
      client = clientCredentials
    }) {
      fetchMock.mockImplementation((url, options) =>
        Promise.resolve(
          options?.method === 'POST'
            ? rotateResponse
            : {
                ok: true,
                status: statusCodes.ok,
                json: () => Promise.resolve(client)
              }
        )
      )
    }

    function replaceSecret() {
      return server.inject(
        withCrumb({
          method: 'POST',
          url: `/software-providers/${clientId}/replace`,
          auth: signedInAs()
        })
      )
    }

    beforeEach(() => {
      clientSyncRespondsWith({
        rotate: {
          ok: true,
          status: statusCodes.ok,
          json: () => Promise.resolve(rotated)
        }
      })
    })

    test('Should rotate the secret and go to the new credentials page', async () => {
      const { statusCode, headers } = await replaceSecret()

      expect(statusCode).toEqual(statusCodes.found)
      expect(headers.location).toMatch(
        /^\/software-providers\/credentials\/[0-9a-f-]{36}$/
      )
      const [replaceUrl, replaceOptions] = fetchMock.mock.calls.find(
        ([, options]) => options?.method === 'POST'
      )

      expect(replaceUrl.pathname).toEqual(
        `/clients/waste-movement-external-api/${clientId}/replace`
      )
      expect(replaceOptions?.method).toEqual('POST')
      expect(mockAuditWriteAction).toHaveBeenCalledWith(expect.anything(), {
        action: 'replaced software provider',
        outcome: 'success',
        client: { clientId, clientName: 'Skipflow_Test' }
      })
    })

    test('Should show the new secret, even when the old one may still work', async () => {
      const response = {
        ok: false,
        status: 502,
        statusText: 'Bad Gateway',
        json: () => Promise.resolve({ ...rotated, outcome: 'failure' })
      }
      response.clone = () => response
      clientSyncRespondsWith({ rotate: response })

      const { statusCode, headers } = await replaceSecret()

      expect(statusCode).toEqual(statusCodes.found)
      expect(headers.location).toMatch(
        /^\/software-providers\/credentials\/[0-9a-f-]{36}$/
      )

      expect(mockAuditWriteAction).toHaveBeenCalledWith(expect.anything(), {
        action: 'replaced software provider',
        outcome: 'failure',
        client: { clientId, clientName: 'Skipflow_Test' }
      })

      const { result } = await server.inject({
        method: 'GET',
        url: headers.location,
        auth: signedInAs()
      })
      const document = new JSDOM(result).window.document

      expect(
        document
          .querySelector('[data-testid="old-secret-warning"]')
          .textContent.replace(/\s+/g, ' ')
          .trim()
      ).toContain('The old client secret may still work')
      expect(
        document
          .querySelector('[data-testid="remove-old-secret"]')
          .getAttribute('href')
      ).toEqual(`/software-providers/${clientId}/remove`)
    })

    test.each([
      ['no secrets', []],
      [
        'two secrets',
        [
          { createdAt: '2024-03-01T10:00:00.000Z' },
          { createdAt: '2020-01-01T10:00:00.000Z' }
        ]
      ]
    ])(
      'Should not replace when the client has %s, as the page was left open',
      async (_, secrets) => {
        clientSyncRespondsWith({
          client: { ...clientCredentials, secrets },
          rotate: {
            ok: true,
            status: statusCodes.ok,
            json: () => Promise.resolve(rotated)
          }
        })

        const { statusCode, headers } = await replaceSecret()

        // Replacing is only for a client with its one secret
        expect(statusCode).toEqual(statusCodes.found)
        expect(headers.location).toEqual(`/software-providers/${clientId}`)
        // Nothing was replaced, so no rotation was made or recorded
        expect(
          fetchMock.mock.calls.filter(
            ([, options]) => options?.method === 'POST'
          )
        ).toHaveLength(0)
        expect(mockAuditWriteAction).not.toHaveBeenCalled()
      }
    )

    test('Should go back to the client when the secret cannot be replaced', async () => {
      clientSyncRespondsWith({
        rotate: {
          ok: false,
          status: statusCodes.conflict,
          statusText: 'Conflict'
        }
      })

      const { statusCode, headers } = await replaceSecret()

      expect(statusCode).toEqual(statusCodes.found)
      expect(headers.location).toEqual(`/software-providers/${clientId}`)
      expect(mockAuditWriteAction).toHaveBeenCalledWith(expect.anything(), {
        action: 'replaced software provider',
        outcome: 'failure',
        client: { clientId, clientName: 'Skipflow_Test' }
      })

      const { result } = await server.inject({
        method: 'GET',
        url: headers.location,
        auth: signedInAs(),
        headers: { cookie: headers['set-cookie'].join('; ') }
      })

      // Nothing changed, so the old secret is still the only one
      expect(
        getElementText(
          new JSDOM(result).window.document,
          'conflicted-change-alert'
        )
      ).toContain('No secret was replaced for Skipflow_Test')
    })

    test('Should show the new secret, once, and mark it as New on first visit to the client page', async () => {
      const { headers } = await replaceSecret()
      const auth = signedInAs()

      const credentialsResponse = await server.inject({
        method: 'GET',
        url: headers.location,
        auth
      })

      expect(credentialsResponse.statusCode).toEqual(statusCodes.ok)
      const document = new JSDOM(credentialsResponse.result).window.document
      expect(getElementText(document, 'client-secret')).toEqual(
        rotated.clientSecret
      )
      const closeHref = document
        .querySelector('[data-testid="close-button"]')
        .getAttribute('href')
      // Close goes back to the client, where the new secret is listed
      expect(closeHref).toEqual(`/software-providers/${clientId}`)

      // Shown once: coming back goes to the client
      const again = await server.inject({
        method: 'GET',
        url: headers.location,
        auth
      })
      expect(again.statusCode).toEqual(statusCodes.found)
      expect(again.headers.location).toEqual(`/software-providers/${clientId}`)

      clientSyncRespondsWith({
        client: {
          ...clientCredentials,
          secrets: [{ createdAt: '2026-11-13T15:05:00.000Z' }]
        }
      })

      const cookie = credentialsResponse.headers['set-cookie']
        .map((value) => value.split(';')[0])
        .join('; ')

      const firstVisit = await server.inject({
        method: 'GET',
        url: closeHref,
        auth,
        headers: { cookie }
      })
      const firstDateCell = new JSDOM(
        firstVisit.result
      ).window.document.querySelector('tbody tr td')

      expect(firstDateCell.textContent.replace(/\s+/g, ' ').trim()).toEqual(
        '13 November 2026 at 3:05pm New'
      )
      expect(firstDateCell.querySelector('strong').textContent).toEqual('New')

      const nextCookie =
        firstVisit.headers['set-cookie']
          ?.map((value) => value.split(';')[0])
          .join('; ') ?? cookie
      const secondVisit = await server.inject({
        method: 'GET',
        url: closeHref,
        auth,
        headers: { cookie: nextCookie }
      })
      const secondDateCell = new JSDOM(
        secondVisit.result
      ).window.document.querySelector('tbody tr td')

      expect(secondDateCell.textContent.replace(/\s+/g, ' ').trim()).toEqual(
        '13 November 2026 at 3:05pm'
      )
    })

    test('Should go to the Software providers page when the client is gone', async () => {
      clientSyncRespondsWith({
        rotate: { ok: false, status: statusCodes.notFound }
      })

      const { statusCode, headers } = await replaceSecret()

      expect(statusCode).toEqual(statusCodes.found)
      expect(statusCode).toEqual(statusCodes.found)
      expect(headers.location).toEqual(paths.softwareProviders)
      // Nothing was rotated, so there are no new credentials to show
      expect(headers['set-cookie'] ?? '').not.toContain(rotated.clientSecret)
      expect(mockAuditWriteAction).toHaveBeenCalledWith(expect.anything(), {
        action: 'replaced software provider',
        outcome: 'failure',
        client: { clientId, clientName: 'Skipflow_Test' }
      })
    })

    test('Should show the error page, not the alert, when Client Sync says it happened', async () => {
      clientSyncRespondsWith({
        rotate: {
          ok: false,
          status: 502,
          statusText: 'Bad Gateway',
          json: () => Promise.resolve({ outcome: 'success' }),
          clone() {
            return this
          }
        }
      })

      const { statusCode } = await replaceSecret()

      // It happened, so saying "We have not" would be wrong
      expect(statusCode).toEqual(statusCodes.internalServerError)
    })

    test.each([
      [
        'refuses the request',
        { ok: false, status: 400, statusText: 'Bad Request' }
      ],
      [
        'says CDP refused',
        {
          ok: false,
          status: 502,
          statusText: 'Bad Gateway',
          json: () => Promise.resolve({ outcome: 'failure' }),
          clone() {
            return this
          }
        }
      ]
    ])(
      'Should show the software provider page with an alert when Client Sync %s',
      async (_, refusal) => {
        clientSyncRespondsWith({ rotate: refusal })

        const { statusCode, headers } = await replaceSecret()

        expect(statusCode).toEqual(statusCodes.found)
        expect(headers.location).toEqual(`/software-providers/${clientId}`)
        // The refusal is known, so it's recorded as a failure, not unknown
        expect(mockAuditWriteAction).toHaveBeenCalledWith(
          expect.anything(),
          expect.objectContaining({ outcome: 'failure' })
        )

        const shown = await server.inject({
          method: 'GET',
          url: headers.location,
          auth: signedInAs(),
          headers: { cookie: headers['set-cookie'].join('; ') }
        })
        expectServiceErrorAlert(
          new JSDOM(shown.result).window.document,
          'Try again. We have not replaced the secret.'
        )

        // Shown once, so not when the page is next opened
        const next = await server.inject({
          method: 'GET',
          url: headers.location,
          auth: signedInAs(),
          headers: {
            cookie:
              shown.headers['set-cookie']?.join('; ') ??
              headers['set-cookie'].join('; ')
          }
        })
        expect(
          new JSDOM(next.result).window.document.querySelector(
            '[data-testid="service-error-alert"]'
          )
        ).toBeNull()
      }
    )

    test('Should send the user back to check, when the outcome is unknown', async () => {
      clientSyncRespondsWith({
        rotate: { ok: false, status: 502, statusText: 'Bad Gateway' }
      })

      const { statusCode, headers } = await replaceSecret()

      expect(statusCode).toEqual(statusCodes.found)
      expect(headers.location).toEqual(`/software-providers/${clientId}`)
      // It may have been replaced, so it's recorded as unknown, not a failure
      expect(mockAuditWriteAction).toHaveBeenCalledWith(expect.anything(), {
        action: 'replaced software provider',
        outcome: 'unknown',
        client: { clientId, clientName: 'Skipflow_Test' }
      })
    })
  })
})
