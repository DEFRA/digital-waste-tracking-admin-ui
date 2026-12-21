import { createServer } from '#/server/server.js'
import { config } from '#/config/config.js'
import { statusCodes } from '#/server/common/constants/status-codes.js'
import { signedInAs } from '#/test-helpers/signed-in.js'
import { withCrumb } from '#/test-helpers/crumb.js'

vi.mock('#/server/common/helpers/audit-write-action.js', () => ({
  auditWriteAction: vi.fn()
}))

// Cognito client ids have no hyphens: only [\w+], which the route validates
const clientId = '1c847b529de64a03b7f852c96e1d4a37'
const oneSecret = [{ id: 'old', createdAt: '2020-01-01T10:00:00.000Z' }]
const twoSecrets = [
  ...oneSecret,
  { id: 'new', createdAt: '2021-01-01T10:00:00.000Z' }
]
const clientWith = (secrets) => ({
  clientId,
  clientName: 'Skipflow_Test',
  tenantServiceName: 'waste-movement-external-api',
  secrets
})

// A display name unlike the username, so the test can tell them apart
const signedIn = signedInAs('jo.bloggs@defra.onmicrosoft.com')
const auth = {
  ...signedIn,
  credentials: { ...signedIn.credentials, name: 'Jo Bloggs' }
}
const userAgent = 'Mozilla/5.0 (Macintosh) Safari/605.1.15'

describe('Telling Client Sync who the user is', () => {
  let server
  let fetchMock

  beforeAll(async () => {
    server = await createServer()
    await server.initialize()
  })

  afterAll(async () => {
    await server.stop({ timeout: 0 })
  })

  // Client Sync has the client, with the secrets an action needs: adding one
  // needs room for another, removing one needs two
  function clientSyncHas(secrets) {
    const client = clientWith(secrets)

    fetchMock = vi.fn((url, options) => {
      const isList = new URL(url).pathname.split('/').length === 3
      const body =
        options?.method === 'GET'
          ? isList
            ? [client]
            : client
          : { ...client, clientSecret: 'a-new-secret' }

      return Promise.resolve({
        ok: true,
        status: statusCodes.ok,
        statusText: 'OK',
        json: () => Promise.resolve(body)
      })
    })
    vi.stubGlobal('fetch', fetchMock)
  }

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  const clientSyncCalls = () =>
    fetchMock.mock.calls.filter(([url]) =>
      String(url).startsWith(config.get('services.clientSync'))
    )

  const provider = `/software-providers/${clientId}`
  const pool = '/clients/waste-movement-external-api'
  const stored = `${pool}/${clientId}`

  // Each action, the Client Sync call it must make, and the secrets it
  // needs: adding a secret needs room for another, removing one needs two
  test.each([
    {
      name: 'creating a provider',
      url: '/software-providers/create',
      call: `POST ${pool}`,
      payload: { clientName: 'New_Provider' }
    },
    {
      name: 'adding a secret',
      url: `${provider}/add-secret`,
      call: `POST ${stored}/rotate`,
      secrets: oneSecret
    },
    {
      name: 'replacing a secret',
      url: `${provider}/replace`,
      call: `POST ${stored}/replace`,
      secrets: oneSecret
    },
    {
      name: 'removing a secret',
      url: `${provider}/remove`,
      call: `POST ${stored}/purge`
    },
    {
      name: 'deleting a provider',
      url: `${provider}/delete`,
      call: `DELETE ${stored}`
    }
  ])(
    'Should name the signed-in user when $name',
    async ({ url, call, payload, secrets = twoSecrets }) => {
      clientSyncHas(secrets)

      await server.inject(
        withCrumb({
          method: 'POST',
          url,
          auth,
          headers: { 'user-agent': userAgent },
          payload
        })
      )

      const change = clientSyncCalls().find(
        ([callUrl, options]) =>
          `${options.method} ${new URL(callUrl).pathname}` === call
      )
      expect(change).toBeDefined()

      const header = change[1].headers['x-dwt-actor']
      expect(
        JSON.parse(Buffer.from(header, 'base64url').toString())
      ).toStrictEqual({
        id: 'jo.bloggs@defra.onmicrosoft.com',
        name: 'Jo Bloggs',
        roles: auth.credentials.roles,
        userAgent
      })
    }
  )

  // Only changes and views are audited, so reading what to show doesn't need
  // to say who the user is
  test.each([
    { name: 'listing providers', url: '/software-providers' },
    { name: 'viewing a provider', url: provider },
    { name: 'confirming a replace', url: `${provider}/replace` },
    { name: 'confirming a removal', url: `${provider}/remove` },
    { name: 'confirming a delete', url: `${provider}/delete` }
  ])('Should not name the user when reading for $name', async ({ url }) => {
    clientSyncHas(twoSecrets)

    await server.inject({ method: 'GET', url, auth })

    const reads = clientSyncCalls().filter(
      ([, options]) => options.method === 'GET'
    )
    expect(reads.length).toBeGreaterThan(0)
    for (const [, options] of reads) {
      expect(options.headers).not.toHaveProperty('x-dwt-actor')
    }
  })

  test('Should record that the signed-in user viewed a provider', async () => {
    clientSyncHas(twoSecrets)

    await server.inject({
      method: 'GET',
      url: provider,
      auth,
      headers: { 'user-agent': userAgent }
    })

    const views = () =>
      clientSyncCalls().filter(
        ([url, options]) =>
          `${options.method} ${new URL(url).pathname}` ===
          `POST ${pool}/${clientId}/viewed`
      )
    await vi.waitFor(() => expect(views()).toHaveLength(1))
    expect(
      JSON.parse(
        Buffer.from(
          views()[0][1].headers['x-dwt-actor'],
          'base64url'
        ).toString()
      )
    ).toStrictEqual({
      id: 'jo.bloggs@defra.onmicrosoft.com',
      name: 'Jo Bloggs',
      roles: auth.credentials.roles,
      userAgent
    })
  })

  test.each([
    { name: 'listing providers', url: '/software-providers' },
    { name: 'confirming a replace', url: `${provider}/replace` },
    { name: 'confirming a removal', url: `${provider}/remove` },
    { name: 'confirming a delete', url: `${provider}/delete` }
  ])('Should not record a view when $name', async ({ url }) => {
    clientSyncHas(twoSecrets)

    await server.inject({ method: 'GET', url, auth })
    // Long enough for a view recorded after the page is sent to have been sent
    await new Promise((resolve) => setTimeout(resolve, 20))

    expect(
      clientSyncCalls().filter(([, options]) => options.method === 'POST')
    ).toHaveLength(0)
  })
})
