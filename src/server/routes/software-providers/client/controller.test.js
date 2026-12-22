import { createServer } from '#/server/server.js'
import { config } from '#/config/config.js'
import { statusCodes } from '#/server/common/constants/status-codes.js'
import { getElementText } from '#/test-helpers/get-element-text.js'
import { JSDOM } from 'jsdom'
import { signedInAs } from '#/test-helpers/signed-in.js'

const clientId = '1c847b529de64a03b7f852c96e1d4a37'

const clientCredentials = {
  clientId,
  clientName: 'Skipflow_Test',
  tenantServiceName: 'waste-movement-external-api',
  secrets: [
    { createdAt: '2024-03-01T10:00:00.000Z' },
    { createdAt: '2020-01-01T10:00:00.000Z' }
  ]
}

async function getPage(server) {
  const { result, statusCode } = await server.inject({
    method: 'GET',
    url: `/software-providers/${clientId}`,
    auth: signedInAs()
  })

  return { statusCode, document: new JSDOM(result).window.document }
}

// Long enough for a view recorded after the page is sent to have been sent
const afterRecording = () => new Promise((resolve) => setTimeout(resolve, 20))

function tableRows(document) {
  return [...document.querySelectorAll('tbody tr')].map((row) =>
    [...row.querySelectorAll('td')].map((cell) => cell.textContent.trim())
  )
}

describe('#softwareProviderController', () => {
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

  const views = () =>
    fetchMock.mock.calls.filter(
      ([url, options]) =>
        options?.method === 'POST' &&
        String(url).endsWith(`/${clientId}/viewed`)
    )

  afterAll(async () => {
    await server.stop({ timeout: 0 })
  })

  test('Should show the page title', async () => {
    const { statusCode, document } = await getPage(server)

    expect(statusCode).toBe(statusCodes.ok)
    expect(document.title.trim()).toEqual(
      'Skipflow_Test - Local - DWT admin portal'
    )
    expect(getElementText(document, 'app-heading-title')).toContain(
      'Skipflow_Test'
    )
  })

  test('Should list the secrets youngest first', async () => {
    const { statusCode, document } = await getPage(server)

    expect(statusCode).toBe(statusCodes.ok)
    expect(tableRows(document).map(([generatedOn]) => generatedOn)).toEqual([
      '1 March 2024 at 10:00am',
      '1 January 2020 at 10:00am'
    ])
    expect(document.querySelector('tbody .govuk-tag')).toBeNull()
  })

  test('Should name the table with a visually hidden caption', async () => {
    const { document } = await getPage(server)
    const caption = document.querySelector('table caption')

    expect(caption.textContent.trim()).toEqual(
      'Client secrets for local environment'
    )
    expect(caption.classList).toContain('govuk-visually-hidden')
  })

  test('Should give each column heading a column scope', async () => {
    const { document } = await getPage(server)

    expect(
      [...document.querySelectorAll('thead th')].map((heading) => ({
        text: heading.textContent.trim(),
        scope: heading.getAttribute('scope')
      }))
    ).toEqual([
      { text: 'Generated on', scope: 'col' },
      { text: 'Client secret', scope: 'col' },
      { text: 'Actions', scope: 'col' }
    ])
  })

  describe('With two secrets', () => {
    test('Should only let the older secret be removed, and offer no replacement', async () => {
      const { document } = await getPage(server)
      const [newest, older] = [...document.querySelectorAll('tbody tr')]
      const links = [...document.querySelectorAll('tbody a')]

      expect(links).toHaveLength(1)
      // The hidden date makes the accessible name say which secret it acts on
      expect(links[0].textContent.replace(/\s+/g, ' ').trim()).toEqual(
        'Remove secret generated on 1 January 2020 at 10:00am'
      )
      expect(links[0].getAttribute('href')).toEqual(
        `/software-providers/${clientId}/remove`
      )
      expect(newest.textContent).toContain('1 March 2024')
      expect(older.textContent).toContain('1 January 2020')
      expect(older.querySelectorAll('a')).toHaveLength(1)
      expect(newest.querySelectorAll('a')).toHaveLength(0)
      expect(
        document.querySelector('[data-testid="add-another-secret"]')
      ).toBeNull()
    })
  })

  describe('With one secret', () => {
    beforeEach(() => {
      fetchMock.mockResolvedValue({
        ok: true,
        status: statusCodes.ok,
        json: () =>
          Promise.resolve({
            ...clientCredentials,
            secrets: [{ createdAt: '2020-01-01T10:00:00.000Z' }]
          })
      })
    })

    test('Should let the secret be replaced, and offer another', async () => {
      const { document } = await getPage(server)
      const links = [...document.querySelectorAll('tbody a')]

      expect(links).toHaveLength(1)
      // The hidden date makes the accessible name say which secret it acts on
      expect(links[0].textContent.replace(/\s+/g, ' ').trim()).toEqual(
        'Replace secret generated on 1 January 2020 at 10:00am'
      )
      expect(links[0].getAttribute('href')).toEqual(
        `/software-providers/${clientId}/replace`
      )

      const addAnother = document.querySelector(
        '[data-testid="add-another-secret"]'
      )
      expect(addAnother.textContent.trim()).toEqual('Add another secret')
      // It submits straight to the new secret, as there's nothing to confirm
      expect(addAnother.tagName).toEqual('BUTTON')
      expect(addAnother.closest('form').getAttribute('action')).toEqual(
        `/software-providers/${clientId}/add-secret`
      )
      expect(addAnother.closest('form').getAttribute('method')).toEqual('post')
    })
  })

  describe('Deleting the software provider', () => {
    test('Should link to the delete page', async () => {
      const { document } = await getPage(server)
      const link = document.querySelector(
        '[data-testid="delete-software-provider"]'
      )

      expect(link.textContent.trim()).toEqual('Delete software provider')
      expect(link.getAttribute('href')).toEqual(
        `/software-providers/${clientId}/delete`
      )
    })

    test('Should not offer deleting when it is switched off', async () => {
      const original = config.get('clientCredentials.deleteEnabled')
      config.set('clientCredentials.deleteEnabled', false)

      try {
        const { document } = await getPage(server)

        expect(
          document.querySelector('[data-testid="delete-software-provider"]')
        ).toBeNull()
      } finally {
        config.set('clientCredentials.deleteEnabled', original)
      }
    })
  })

  test('Should not offer a removal when there are no secrets', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      status: statusCodes.ok,
      json: () => Promise.resolve({ ...clientCredentials, secrets: [] })
    })

    const { statusCode, document } = await getPage(server)

    expect(statusCode).toBe(statusCodes.ok)
    expect(document.querySelectorAll('tbody a')).toHaveLength(0)
    expect(
      document.querySelector('[data-testid="add-another-secret"]')
    ).toBeNull()
  })

  test('Should go to the list when the client has gone', async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      status: statusCodes.notFound,
      statusText: 'Not Found'
    })

    const { statusCode, headers } = await server.inject({
      method: 'GET',
      url: `/software-providers/${clientId}`,
      auth: signedInAs()
    })

    expect(statusCode).toEqual(statusCodes.found)
    expect(headers.location).toEqual('/software-providers')
    await afterRecording()
    expect(views()).toHaveLength(0)
  })

  test('Should record each view of the page', async () => {
    await getPage(server)
    await getPage(server)

    await vi.waitFor(() => expect(views()).toHaveLength(2))
  })

  test("Should record the view with the request's trace id", async () => {
    const tracingHeader = config.get('tracing.header')

    await server.inject({
      method: 'GET',
      url: `/software-providers/${clientId}`,
      auth: signedInAs(),
      headers: { [tracingHeader]: 'trace-123' }
    })

    await vi.waitFor(() => expect(views()).toHaveLength(1))
    expect(views()[0][1].headers[tracingHeader]).toEqual('trace-123')
  })

  test('Should still show the page when the view cannot be recorded', async () => {
    fetchMock.mockImplementation((_url, options) =>
      options.method === 'POST'
        ? Promise.reject(new Error('Client Sync is down'))
        : Promise.resolve({
            ok: true,
            status: statusCodes.ok,
            json: () => Promise.resolve(clientCredentials)
          })
    )

    const { statusCode, document } = await getPage(server)

    expect(statusCode).toEqual(statusCodes.ok)
    expect(getElementText(document, 'app-heading-title')).toContain(
      'Skipflow_Test'
    )
    await vi.waitFor(() => expect(views()).toHaveLength(1))
  })

  test.each([
    ['not a client id', 'not-a-client-id'],
    ['using other characters', 'client%20id']
  ])('Should go to the list when the id is %s', async (_, id) => {
    const { statusCode, headers } = await server.inject({
      method: 'GET',
      url: `/software-providers/${id}`,
      auth: signedInAs()
    })

    expect(statusCode).toEqual(statusCodes.found)
    expect(headers.location).toEqual('/software-providers')
    expect(fetchMock).not.toHaveBeenCalled()
  })
  test('Should show the error page when the client credentials cannot be fetched', async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      status: statusCodes.internalServerError,
      statusText: 'Internal Server Error'
    })

    const { statusCode } = await getPage(server)

    expect(statusCode).toBe(statusCodes.internalServerError)
  })

  test('Should show the environment the portal is running in', async () => {
    const originalEnvironment = config.get('cdpEnvironment')
    config.set('cdpEnvironment', 'ext-test')

    try {
      const { document } = await getPage(server)

      expect(
        document.querySelector('.govuk-heading-m').textContent.trim()
      ).toEqual('Client secrets for external test environment')
    } finally {
      config.set('cdpEnvironment', originalEnvironment)
    }
  })

  test('Should keep its environment tag colour when it names the environment itself', async () => {
    const originalEnvironment = config.get('cdpEnvironment')
    config.set('cdpEnvironment', 'local')

    try {
      const { document } = await getPage(server)
      const tag = document.querySelector('.defra-header__environment strong')

      // The page names the environment in lower case, for its own headings
      expect(tag.textContent.trim()).toEqual('Local')
      expect(tag.classList).toContain('govuk-tag--red')
    } finally {
      config.set('cdpEnvironment', originalEnvironment)
    }
  })

  describe('When changing secrets is switched off, as in production', () => {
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

    test.each([
      ['one secret', [{ createdAt: '2020-01-01T10:00:00.000Z' }]],
      [
        'two secrets',
        [
          { createdAt: '2024-03-01T10:00:00.000Z' },
          { createdAt: '2020-01-01T10:00:00.000Z' }
        ]
      ]
    ])(
      'Should show no controls for changing secrets, with %s',
      async (_, secrets) => {
        fetchMock.mockResolvedValue({
          ok: true,
          status: statusCodes.ok,
          json: () => Promise.resolve({ ...clientCredentials, secrets })
        })

        const { statusCode, document } = await getPage(offServer)

        expect(statusCode).toEqual(statusCodes.ok)
        expect(document.querySelectorAll('tbody a')).toHaveLength(0)
        expect(
          document.querySelector('[data-testid="add-another-secret"]')
        ).toBeNull()
        expect(document.body.textContent).not.toContain('Replace secret')
        expect(document.body.textContent).not.toContain('Remove secret')
      }
    )

    test.each([
      ['GET', `/software-providers/${clientId}/replace`],
      ['POST', `/software-providers/${clientId}/replace`],
      ['GET', `/software-providers/${clientId}/remove`],
      ['POST', `/software-providers/${clientId}/remove`],
      ['POST', `/software-providers/${clientId}/add-secret`]
    ])('Should not have %s %s', async (method, url) => {
      const { statusCode } = await offServer.inject({
        method,
        url,
        auth: signedInAs()
      })

      expect(statusCode).toEqual(statusCodes.notFound)
    })
  })
})
