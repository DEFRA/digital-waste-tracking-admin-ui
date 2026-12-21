import { JSDOM } from 'jsdom'

import { createServer } from '#/server/server.js'
import { config } from '#/config/config.js'
import { getElementText } from '#/test-helpers/get-element-text.js'
import { expectServiceErrorAlert } from '#/test-helpers/service-error-alert.js'
import { signedInAs } from '#/test-helpers/signed-in.js'
import { withCrumb } from '#/test-helpers/crumb.js'

const { mockAuditWriteAction } = vi.hoisted(() => ({
  mockAuditWriteAction: vi.fn()
}))

vi.mock('#/server/common/helpers/audit-write-action.js', () => ({
  auditWriteAction: mockAuditWriteAction
}))

const auth = signedInAs()

const created = {
  clientId: 'new-client-id',
  clientName: 'Waste_Technologies_Software',
  clientSecret: 'new-client-secret',
  secretId: 'new-secret-id'
}

// Long enough for a view recorded after the page is sent to have been sent
const afterRecording = () => new Promise((resolve) => setTimeout(resolve, 20))

function documentOf(result) {
  return new JSDOM(result).window.document
}

/**
 * @param {Object} headers - A response's headers
 *
 * @returns {String} The cookies it sets, for the next request
 */
function cookiesFrom(headers) {
  return [headers['set-cookie']]
    .flat()
    .filter(Boolean)
    .map((cookie) => cookie.split(';')[0])
    .join('; ')
}

describe('Create new credentials', () => {
  let server
  let fetchMock

  function clientSyncRespondsWith(status, body) {
    fetchMock.mockResolvedValue({
      ok: status >= 200 && status < 300,
      status,
      statusText: 'Status text',
      json: () => Promise.resolve(body)
    })
  }

  function submitName(clientName) {
    return server.inject(
      withCrumb({
        method: 'POST',
        url: '/software-providers/create',
        auth,
        payload: { clientName }
      })
    )
  }

  beforeAll(async () => {
    server = await createServer()
    await server.initialize()
  })

  beforeEach(() => {
    fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    clientSyncRespondsWith(200, created)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  afterAll(async () => {
    await server.stop({ timeout: 0 })
  })

  describe('Software providers page', () => {
    test('Should have a "Create new credentials" button to the name page', async () => {
      clientSyncRespondsWith(200, [])

      const { result } = await server.inject({
        method: 'GET',
        url: '/software-providers',
        auth
      })
      const button = documentOf(result).querySelector(
        '[data-testid="create-credentials-button"]'
      )

      expect(button.textContent.trim()).toEqual('Create new credentials')
      expect(button.getAttribute('href')).toEqual('/software-providers/create')
    })
  })

  describe('Name page', () => {
    test('Should ask for the client name', async () => {
      const { statusCode, result } = await server.inject({
        method: 'GET',
        url: '/software-providers/create',
        auth
      })
      const document = documentOf(result)
      const input = document.querySelector('#clientName')

      expect(statusCode).toEqual(200)
      expect(document.title.trim()).toEqual(
        'What is the name of the software provider and package? - Local - DWT admin portal'
      )
      expect(getElementText(document, 'app-heading-caption')).toEqual(
        'Create local environment credentials'
      )
      expect(document.querySelector('.govuk-caption-l').tagName).toEqual('SPAN')
      expect(document.querySelectorAll('h1')).toHaveLength(1)
      expect(getElementText(document, 'app-heading-title')).toEqual(
        'What is the name of the software provider and package?'
      )
      expect(
        document.querySelector('label[for="clientName"]').textContent.trim()
      ).toEqual('Client name')
      expect(
        document.querySelector('#clientName-hint').textContent.trim()
      ).toEqual(
        'Enter the name of the software provider and software package using letters, numbers, hyphens, underscores and full stops only. For example, Waste1-Tech.com_Software'
      )
      expect(input.getAttribute('aria-describedby')).toEqual('clientName-hint')
      expect(input.getAttribute('autocomplete')).toEqual('off')
      expect(input.getAttribute('spellcheck')).toEqual('false')
      expect(getElementText(document, 'generate-credentials-button')).toEqual(
        'Generate credentials'
      )
      // A second submission would only show "already exists", losing the secret
      expect(
        document.querySelector('form').getAttribute('data-module')
      ).toEqual('app-single-submit')
      expect(
        document
          .querySelector('[data-testid="generate-credentials-button"]')
          .getAttribute('data-prevent-double-click')
      ).toEqual('true')
      expect(
        document
          .querySelector('[data-testid="cancel-link"]')
          .getAttribute('href')
      ).toEqual('/software-providers')
    })

    test('Should name the environment the portal is running in', async () => {
      const originalEnvironment = config.get('cdpEnvironment')
      config.set('cdpEnvironment', 'ext-test')

      try {
        const { result } = await server.inject({
          method: 'GET',
          url: '/software-providers/create',
          auth
        })

        expect(
          getElementText(documentOf(result), 'app-heading-caption')
        ).toEqual('Create external test environment credentials')
      } finally {
        config.set('cdpEnvironment', originalEnvironment)
      }
    })

    test.each([
      ['empty', '', 'Enter a client name'],
      ['blank', '   ', 'Enter a client name'],
      [
        'using other characters',
        'Waste Tech/2',
        'Client name must only include letters a to z, numbers, hyphens, underscores and full stops'
      ],
      [
        'using letters other than a to z, which Client Sync rejects',
        'Café_Software',
        'Client name must only include letters a to z, numbers, hyphens, underscores and full stops'
      ],
      [
        'too long',
        'a'.repeat(129),
        'Client name must be 128 characters or fewer'
      ]
    ])(
      'Should show an error, without creating anything, when the name is %s',
      async (_, clientName, message) => {
        const { statusCode, result } = await submitName(clientName)
        const document = documentOf(result)

        expect(statusCode).toEqual(400)
        expect(document.title.trim()).toEqual(
          'Error: What is the name of the software provider and package? - Local - DWT admin portal'
        )
        expect(
          document
            .querySelector('[data-testid="error-summary"]')
            .textContent.replace(/\s+/g, ' ')
            .trim()
        ).toEqual(`There is a problem ${message}`)
        expect(
          document
            .querySelector('[data-testid="error-summary"] a')
            .getAttribute('href')
        ).toEqual('#clientName')
        expect(
          document.querySelector('#clientName-error').textContent.trim()
        ).toEqual(`Error: ${message}`)
        expect(document.querySelector('#clientName').value).toEqual(clientName)
        expect(fetchMock).not.toHaveBeenCalled()
      }
    )

    test('Should show an error when a client with the name already exists', async () => {
      clientSyncRespondsWith(409, {})

      const { statusCode, result } = await submitName('Existing_Client')
      const document = documentOf(result)

      expect(statusCode).toEqual(409)
      expect(
        document.querySelector('#clientName-error').textContent.trim()
      ).toEqual(
        'Error: A client with this name already exists. Enter a different client name'
      )
      expect(document.querySelector('#clientName').value).toEqual(
        'Existing_Client'
      )
      expect(mockAuditWriteAction).toHaveBeenCalledWith(expect.anything(), {
        action: 'created new credentials',
        outcome: 'failure',
        client: { clientName: 'Existing_Client' }
      })
    })

    test.each([
      ['refuses the request', () => clientSyncRespondsWith(400, {})],
      [
        'says CDP refused',
        () => clientSyncRespondsWith(502, { outcome: 'failure' })
      ]
    ])(
      'Should show the page again with an alert, keeping the name, when Client Sync %s',
      async (_, clientSyncFails) => {
        clientSyncFails()

        const { statusCode, result } = await submitName(
          'Waste_Technologies_Software'
        )
        const document = documentOf(result)

        expect(statusCode).toEqual(502)
        expectServiceErrorAlert(
          document,
          'Try again. We have not created client credentials.'
        )
        expect(document.querySelector('#clientName').value).toEqual(
          'Waste_Technologies_Software'
        )
        // Not about what they entered, so no error summary or "Error:" title
        expect(document.title).toEqual(
          'What is the name of the software provider and package? - Local - DWT admin portal'
        )
        expect(
          document.querySelector('[data-testid="error-summary"]')
        ).toBeNull()
        expect(mockAuditWriteAction).toHaveBeenCalledWith(expect.anything(), {
          action: 'created new credentials',
          outcome: 'failure',
          client: { clientName: 'Waste_Technologies_Software' }
        })
      }
    )

    test('Should create the client when it is tried again after a refusal', async () => {
      clientSyncRespondsWith(502, { outcome: 'failure' })
      await submitName('Waste_Technologies_Software')

      clientSyncRespondsWith(200, created)
      const { statusCode, headers } = await submitName(
        'Waste_Technologies_Software'
      )

      expect(statusCode).toEqual(302)
      expect(headers.location).toMatch(/^\/software-providers\/credentials\//)
    })

    test('Should not show the alert for a name that is not valid', async () => {
      const { result } = await submitName('')
      const document = documentOf(result)

      expect(
        document.querySelector('[data-testid="service-error-alert"]')
      ).toBeNull()
      expect(
        document.querySelector('[data-testid="error-summary"]')
      ).not.toBeNull()
    })

    test.each([
      [
        'fails, so the client may exist',
        () => clientSyncRespondsWith(502, {}),
        'unknown'
      ],
      [
        'does not reply in time',
        () =>
          fetchMock.mockRejectedValue(
            new DOMException('The operation timed out', 'TimeoutError')
          ),
        'unknown'
      ]
    ])(
      'Should show the error page when Client Sync %s',
      async (_, clientSyncFails, outcome) => {
        clientSyncFails()

        const { statusCode } = await submitName('Waste_Technologies_Software')

        expect(statusCode).toEqual(500)
        expect(mockAuditWriteAction).toHaveBeenCalledWith(expect.anything(), {
          action: 'created new credentials',
          outcome,
          client: { clientName: 'Waste_Technologies_Software' }
        })
      }
    )

    test('Should record which client was created when Client Sync returns no secret', async () => {
      clientSyncRespondsWith(502, {
        outcome: 'success',
        clientId: 'new-client-id'
      })

      const { statusCode } = await submitName('Waste_Technologies_Software')

      expect(statusCode).toEqual(500)
      expect(mockAuditWriteAction).toHaveBeenCalledWith(expect.anything(), {
        action: 'created new credentials',
        outcome: 'success',
        client: {
          clientId: 'new-client-id',
          clientName: 'Waste_Technologies_Software'
        }
      })
    })

    test('Should not record an attempt the form rejects', async () => {
      await submitName('')

      expect(mockAuditWriteAction).not.toHaveBeenCalled()
    })
  })

  describe('Credentials page', () => {
    // The clock stays at this time for the rest of the test, so the stored
    // credentials don't expire before they're read
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(new Date('2026-10-15T15:49:00Z'))
    })

    afterEach(() => {
      vi.useRealTimers()
    })

    async function createCredentials() {
      const response = await submitName('Waste_Technologies_Software')

      return { response, cookie: cookiesFrom(response.headers) }
    }

    function getCredentialsPage(cookie, url) {
      return server.inject({
        method: 'GET',
        url,
        auth,
        headers: { cookie }
      })
    }

    test('Should create the client and go to the credentials page', async () => {
      const { response } = await createCredentials()

      expect(response.statusCode).toEqual(302)
      expect(response.headers.location).toMatch(
        /^\/software-providers\/credentials\/[0-9a-f-]{36}$/
      )
      expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
        clientName: 'Waste_Technologies_Software'
      })
    })

    test.each([
      ['numbers, hyphens and full stops', 'Waste1-Tech.com_Software'],
      // Client Sync doesn't allow spaces, so they're removed before it's sent
      ['spaces around it', '  Waste1-Tech.com_Software  ']
    ])('Should accept a name with %s', async (_, clientName) => {
      const response = await submitName(clientName)

      expect(response.statusCode).toEqual(302)
      expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
        clientName: 'Waste1-Tech.com_Software'
      })
    })

    test('Should not put the secret in a cookie', async () => {
      const { response } = await createCredentials()

      expect(JSON.stringify(response.headers)).not.toContain(
        created.clientSecret
      )
    })

    test('Should record who created which client, without the secret', async () => {
      await createCredentials()

      expect(mockAuditWriteAction).toHaveBeenCalledExactlyOnceWith(
        // The signed-in user, whom the log line names
        expect.objectContaining({
          auth: expect.objectContaining({
            credentials: expect.objectContaining({ username: 'test1' })
          })
        }),
        {
          action: 'created new credentials',
          outcome: 'success',
          client: {
            clientId: 'new-client-id',
            clientName: 'Waste_Technologies_Software'
          }
        }
      )
      expect(
        JSON.stringify(
          mockAuditWriteAction.mock.calls.map(([, options]) => options)
        )
      ).not.toContain(created.clientSecret)
    })

    test('Should show the new credentials, once, and not let them be cached', async () => {
      const { response, cookie } = await createCredentials()
      const url = response.headers.location

      const { statusCode, headers, result } = await getCredentialsPage(
        cookie,
        url
      )
      const document = documentOf(result)
      const credentials = document.querySelector('[data-copy-source]')

      expect(statusCode).toEqual(200)
      expect(headers['cache-control']).toEqual('no-store')
      expect(document.title.trim()).toEqual(
        'Copy the client credentials - Local - DWT admin portal'
      )
      expect(getElementText(document, 'app-heading-caption')).toEqual(
        'Waste_Technologies_Software'
      )
      expect(getElementText(document, 'app-heading-title')).toEqual(
        'Copy the client credentials'
      )
      expect(getElementText(document, 'alert-heading')).toEqual(
        'You must copy the credentials'
      )
      expect(getElementText(document, 'alert-text')).toEqual(
        'You cannot view the client secret after closing this page.'
      )
      // Its own id, not the client page's "Secret removed" alert
      expect(
        document.querySelector('[data-testid="copy-warning-alert"]')
      ).not.toBeNull()
      // So the browser's back/forward cache can't show the secret again
      const showOnce = document.querySelector('[data-module="app-show-once"]')
      expect(showOnce.getAttribute('data-leave-to')).toEqual(
        '/software-providers/new-client-id'
      )
      expect(
        [...showOnce.querySelectorAll('[data-show-once]')].map((value) =>
          value.getAttribute('data-testid')
        )
      ).toEqual(['client-id', 'client-secret'])
      expect(
        [...credentials.querySelectorAll('dt')].map((label) => [
          label.textContent.trim(),
          label.nextElementSibling.textContent.trim()
        ])
      ).toEqual([
        ['Client ID', 'new-client-id'],
        ['Client secret', 'new-client-secret'],
        ['Local environment', 'http://localhost:3001'],
        ['Generated on', '15 October 2026 at 4:49pm']
      ])
      const copyArea = document.querySelector('[data-module="app-copy"]')
      expect(copyArea.hasAttribute('hidden')).toBe(true)
      const copy = document.querySelector('[data-testid="copy-button"]')
      // Its name starts with the visible label, so speech users can say it
      expect(copy.querySelector('[data-copy-label]').textContent).toEqual(
        'Copy credentials'
      )
      expect(copy.textContent.replace(/\s+/g, ' ').trim()).toEqual(
        'Copy credentials client ID and client secret'
      )
      expect(copy.hasAttribute('aria-label')).toBe(false)
      const status = document.querySelector('[data-testid="copy-status"]')
      expect(status.getAttribute('role')).toEqual('status')
      expect(status.classList.contains('govuk-visually-hidden')).toBe(true)

      const close = document.querySelector('[data-testid="close-button"]')
      expect(close.textContent.trim()).toEqual('Close')
      expect(close.getAttribute('href')).toEqual(
        '/software-providers/new-client-id'
      )
      // Close stays available without JavaScript, so it's outside the hidden copy area
      expect(copyArea.contains(close)).toBe(false)
      expect(close.closest('[hidden]')).toBeNull()
      expect(document.querySelector('.govuk-back-link')).toBeNull()

      // Shown once: coming back goes to the client
      const again = await getCredentialsPage(cookie, url)
      expect(again.statusCode).toEqual(302)
      expect(again.headers.location).toEqual(
        '/software-providers/new-client-id'
      )
      expect(again.payload).not.toContain(created.clientSecret)
    })

    test("Should not show another user's new credentials", async () => {
      const { response } = await createCredentials()

      const otherUser = await server.inject({
        method: 'GET',
        url: response.headers.location,
        auth: signedInAs('test2')
      })

      expect(otherUser.statusCode).toEqual(302)
      expect(otherUser.headers.location).toEqual('/software-providers')
      expect(otherUser.payload).not.toContain(created.clientSecret)
    })

    const secretViews = () =>
      fetchMock.mock.calls.filter(
        ([url, options]) =>
          options.method === 'POST' &&
          String(url).endsWith(`/${created.clientId}/secret-viewed`)
      )

    test('Should record which secret the user was shown, once', async () => {
      const { response, cookie } = await createCredentials()

      await getCredentialsPage(cookie, response.headers.location)
      await getCredentialsPage(cookie, response.headers.location)
      await afterRecording()

      expect(secretViews()).toHaveLength(1)
      const [, { headers, body }] = secretViews()[0]
      expect(
        JSON.parse(Buffer.from(headers['x-dwt-actor'], 'base64url').toString())
      ).toMatchObject({ id: auth.credentials.username })
      expect(JSON.parse(body)).toStrictEqual({ secretId: created.secretId })
    })

    test("Should not record a view of another user's new credentials", async () => {
      const { response } = await createCredentials()

      await server.inject({
        method: 'GET',
        url: response.headers.location,
        auth: signedInAs('test2')
      })
      await afterRecording()

      expect(secretViews()).toHaveLength(0)
    })

    test('Should still show the new secret when the view cannot be recorded', async () => {
      const { response, cookie } = await createCredentials()
      fetchMock.mockRejectedValue(new Error('Client Sync is down'))

      const page = await getCredentialsPage(cookie, response.headers.location)

      await vi.waitFor(() => expect(secretViews()).toHaveLength(1))
      expect(page.statusCode).toEqual(200)
      expect(page.payload).toContain(created.clientSecret)
    })

    test('Should go to the Software providers page when there are no new credentials', async () => {
      const { statusCode, headers } = await getCredentialsPage(
        '',
        '/software-providers/credentials/unknown-id'
      )

      expect(statusCode).toEqual(302)
      expect(headers.location).toEqual('/software-providers')
    })

    test('Should show each of two creates its own credentials, as from two tabs', async () => {
      const first = await createCredentials()
      clientSyncRespondsWith(200, {
        clientId: 'second-client-id',
        clientName: 'Second_Client',
        clientSecret: 'second-client-secret'
      })
      const second = await server.inject(
        withCrumb({
          method: 'POST',
          url: '/software-providers/create',
          auth,
          headers: { cookie: first.cookie },
          payload: { clientName: 'Second_Client' }
        })
      )
      const cookie = cookiesFrom(second.headers) || first.cookie

      const secretOn = async (url) =>
        getElementText(
          documentOf((await getCredentialsPage(cookie, url)).result),
          'client-secret'
        )

      expect(await secretOn(first.response.headers.location)).toEqual(
        'new-client-secret'
      )
      expect(await secretOn(second.headers.location)).toEqual(
        'second-client-secret'
      )
    })

    test('Should show a New tag next to the date when closing to the client page, and hide it on subsequent visits', async () => {
      const newClientId = '1c847b529de64a03b7f852c96e1d4a37'
      clientSyncRespondsWith(200, {
        clientId: newClientId,
        clientName: 'Waste_Technologies_Software',
        clientSecret: 'new-client-secret'
      })

      const { response, cookie: createCookie } = await createCredentials()
      const credentialsResponse = await getCredentialsPage(
        createCookie,
        response.headers.location
      )
      const closeHref = documentOf(credentialsResponse.result)
        .querySelector('[data-testid="close-button"]')
        .getAttribute('href')
      const credentialsCookie =
        cookiesFrom(credentialsResponse.headers) || createCookie

      clientSyncRespondsWith(200, {
        clientId: newClientId,
        clientName: 'Waste_Technologies_Software',
        tenantServiceName: 'waste-movement-external-api',
        secrets: [{ createdAt: '2026-11-13T15:05:00.000Z' }]
      })

      const firstVisit = await server.inject({
        method: 'GET',
        url: closeHref,
        auth,
        headers: { cookie: credentialsCookie }
      })
      const firstDocument = documentOf(firstVisit.result)
      const firstDateCell = firstDocument.querySelector('tbody tr td')

      expect(firstDateCell.textContent.replace(/\s+/g, ' ').trim()).toEqual(
        '13 November 2026 at 3:05pm New'
      )
      expect(firstDateCell.querySelector('strong').textContent).toEqual('New')

      const secondVisitCookie =
        cookiesFrom(firstVisit.headers) || credentialsCookie
      const secondVisit = await server.inject({
        method: 'GET',
        url: closeHref,
        auth,
        headers: { cookie: secondVisitCookie }
      })
      const secondDocument = documentOf(secondVisit.result)
      const secondDateCell = secondDocument.querySelector('tbody tr td')

      expect(secondDateCell.textContent.replace(/\s+/g, ' ').trim()).toEqual(
        '13 November 2026 at 3:05pm'
      )
    })
  })

  describe('When creating is switched off, as in production', () => {
    let offServer

    beforeAll(async () => {
      config.set('clientCredentials.createEnabled', false)
      offServer = await createServer()
      await offServer.initialize()
    })

    afterAll(async () => {
      config.set('clientCredentials.createEnabled', true)
      await offServer.stop({ timeout: 0 })
    })

    test('Should not show the "Create new credentials" button', async () => {
      clientSyncRespondsWith(200, [])

      const { result } = await offServer.inject({
        method: 'GET',
        url: '/software-providers',
        auth
      })

      expect(
        documentOf(result).querySelector(
          '[data-testid="create-credentials-button"]'
        )
      ).toBeNull()
    })

    test.each([
      ['GET', '/software-providers/create'],
      ['POST', '/software-providers/create'],
      ['GET', '/software-providers/credentials/any-id']
    ])('Should not have %s %s', async (method, url) => {
      const { statusCode } = await offServer.inject({
        method,
        url,
        auth,
        payload: method === 'POST' ? { clientName: 'Any_Name' } : undefined
      })

      expect(statusCode).toEqual(404)
      expect(fetchMock).not.toHaveBeenCalled()
    })
  })

  test('Should ask anyone not signed in to sign in', async () => {
    const { statusCode, headers } = await server.inject({
      method: 'GET',
      url: '/software-providers/create'
    })

    expect(statusCode).toEqual(302)
    expect(headers.location).toEqual(
      '/sign-in?redirectTo=%2Fsoftware-providers%2Fcreate'
    )
  })
})
