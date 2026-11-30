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

// Cognito client ids have no hyphens: only [\w+], which the route validates
const clientId = '1c847b529de64a03b7f852c96e1d4a37'

const twoSecrets = {
  clientId,
  clientName: 'Skipflow_Test',
  tenantServiceName: 'waste-movement-external-api',
  secrets: [
    { createdAt: '2024-03-01T10:00:00.000Z' },
    { createdAt: '2020-01-01T10:00:00.000Z' }
  ]
}

const auth = signedInAs()

describe('#removeClientCredentialsController', () => {
  let server
  let fetchMock

  function clientSyncRespondsWith({ credentials = twoSecrets, purge }) {
    fetchMock.mockImplementation((url, options) =>
      Promise.resolve(
        options?.method === 'POST'
          ? purge
          : {
              ok: true,
              status: statusCodes.ok,
              json: () => Promise.resolve(credentials)
            }
      )
    )
  }

  function getRemovePage() {
    return server.inject({
      method: 'GET',
      url: `/software-providers/${clientId}/remove`,
      auth
    })
  }

  function removeSecret() {
    return server.inject(
      withCrumb({
        method: 'POST',
        url: `/software-providers/${clientId}/remove`,
        auth
      })
    )
  }

  beforeEach(() => {
    fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    clientSyncRespondsWith({
      purge: { ok: true, status: statusCodes.noContent }
    })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  beforeAll(async () => {
    server = await createServer()
    await server.initialize()
  })

  afterAll(async () => {
    await server.stop({ timeout: 0 })
  })

  test('Should ask before removing the older secret', async () => {
    const { result, statusCode } = await getRemovePage()
    const document = new JSDOM(result).window.document

    expect(statusCode).toEqual(statusCodes.ok)
    expect(document.title.trim()).toEqual(
      'Remove the client secret - Local - DWT admin portal'
    )
    expect(getElementText(document, 'app-heading-title')).toEqual(
      'Are you sure you want to remove this secret?'
    )
    expect(getElementText(document, 'interruption-card-text')).toContain(
      'Skipflow_Test'
    )
    expect(getElementText(document, 'confirm-button')).toEqual(
      'Yes, remove secret'
    )
  })

  test('Should name the date of the secret being removed, not the newest one', async () => {
    const { result } = await getRemovePage()
    const text = getElementText(
      new JSDOM(result).window.document,
      'interruption-card-text'
    )

    // The older secret is the one removed, so its own date is shown
    expect(text).toContain('generated on 1 January 2020 at 10:00am')
    expect(text).not.toContain('1 March 2024')
  })

  test('Should send a client with fewer than two secrets back to its page', async () => {
    clientSyncRespondsWith({
      credentials: {
        ...twoSecrets,
        secrets: [{ createdAt: '2024-03-01T10:00:00.000Z' }]
      }
    })

    const { statusCode, headers } = await getRemovePage()

    expect(statusCode).toEqual(statusCodes.found)
    expect(headers.location).toEqual(`/software-providers/${clientId}`)
  })

  test('Should purge the older secret, then go back to the client page', async () => {
    const { statusCode, headers } = await removeSecret()

    expect(statusCode).toEqual(statusCodes.found)
    expect(headers.location).toEqual(`/software-providers/${clientId}`)

    const [purgeUrl, purgeOptions] = fetchMock.mock.calls.find(
      ([, options]) => options?.method === 'POST'
    )
    expect(purgeUrl.pathname).toEqual(
      `/clients/waste-movement-external-api/${clientId}/purge`
    )
    expect(purgeOptions?.method).toEqual('POST')
    expect(mockAuditWriteAction).toHaveBeenCalledWith(expect.anything(), {
      action: 'removed old client secret',
      outcome: 'success',
      client: { clientId, clientName: 'Skipflow_Test' }
    })
  })

  test('Should record a failed removal when Client Sync refuses', async () => {
    clientSyncRespondsWith({
      purge: { ok: false, status: 400, statusText: 'Bad Request' }
    })

    await removeSecret()

    expect(mockAuditWriteAction).toHaveBeenCalledWith(expect.anything(), {
      action: 'removed old client secret',
      outcome: 'failure',
      client: { clientId, clientName: 'Skipflow_Test' }
    })
  })

  test.each([
    [
      'the client is gone',
      { ok: false, status: statusCodes.notFound },
      'failure'
    ],
    [
      'the client cannot be purged',
      { ok: false, status: statusCodes.conflict },
      'failure'
    ],
    ['the outcome is unknown', { ok: false, status: 502 }, 'unknown']
  ])('Should record the outcome when %s', async (_, purge, outcome) => {
    clientSyncRespondsWith({ purge: { ...purge, statusText: 'Status text' } })

    await removeSecret()

    expect(mockAuditWriteAction).toHaveBeenCalledWith(expect.anything(), {
      action: 'removed old client secret',
      outcome,
      client: { clientId, clientName: 'Skipflow_Test' }
    })
  })

  test('Should not audit a client it refuses to remove from', async () => {
    clientSyncRespondsWith({
      credentials: {
        ...twoSecrets,
        secrets: [{ createdAt: '2024-03-01T10:00:00.000Z' }]
      }
    })

    await removeSecret()

    expect(mockAuditWriteAction).not.toHaveBeenCalled()
  })

  test('Should show that the secret was removed, once', async () => {
    const { headers } = await removeSecret()
    const { result, statusCode } = await server.inject({
      method: 'GET',
      url: headers.location,
      auth,
      headers: { cookie: headers['set-cookie'].join('; ') }
    })
    const document = new JSDOM(result).window.document

    expect(statusCode).toEqual(statusCodes.ok)
    expect(getElementText(document, 'removed-secret-alert')).toContain(
      'The oldest secret for Skipflow_Test has been removed.'
    )
  })

  test('Should go to the list when the client has gone', async () => {
    clientSyncRespondsWith({
      purge: { ok: false, status: statusCodes.notFound }
    })

    const { statusCode, headers } = await removeSecret()

    expect(statusCode).toEqual(statusCodes.found)
    expect(headers.location).toEqual(paths.softwareProviders)
  })

  test('Should display an alert when Client Sync reports a conflict', async () => {
    clientSyncRespondsWith({
      purge: {
        ok: false,
        status: statusCodes.conflict,
        statusText: 'Conflict'
      }
    })

    const { statusCode, headers } = await removeSecret()

    expect(statusCode).toEqual(statusCodes.found)
    expect(headers.location).toEqual(`/software-providers/${clientId}`)

    const { result } = await server.inject({
      method: 'GET',
      url: headers.location,
      auth,
      headers: { cookie: headers['set-cookie'].join('; ') }
    })
    const alert = getElementText(
      new JSDOM(result).window.document,
      'conflicted-change-alert'
    )
    expect(alert).toContain('No secret was removed for Skipflow_Test')
    expect(alert).toContain('another client has its name')
  })

  test('Should show the error page, not the alert, when Client Sync says it happened', async () => {
    clientSyncRespondsWith({
      purge: {
        ok: false,
        status: 502,
        statusText: 'Bad Gateway',
        json: () => Promise.resolve({ outcome: 'success' }),
        clone() {
          return this
        }
      }
    })

    const { statusCode } = await removeSecret()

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
      clientSyncRespondsWith({ purge: refusal })

      const { statusCode, headers } = await removeSecret()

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
        'Try again. We have not removed the secret.'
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
      purge: { ok: false, status: 502, statusText: 'Bad Gateway' }
    })

    const { statusCode, headers } = await removeSecret()

    expect(statusCode).toEqual(statusCodes.found)
    expect(headers.location).toEqual(`/software-providers/${clientId}`)
  })
})
