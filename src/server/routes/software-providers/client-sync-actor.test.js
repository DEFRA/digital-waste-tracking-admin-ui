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

const auth = signedInAs('jo.bloggs@defra.onmicrosoft.com')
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

  // Each page, a Client Sync call it must make, and the secrets it needs:
  // adding a secret needs room for another, removing one needs two
  test.each([
    {
      name: 'listing providers',
      method: 'GET',
      url: '/software-providers',
      call: `GET ${pool}`
    },
    {
      name: 'viewing a provider',
      method: 'GET',
      url: provider,
      call: `GET ${stored}`
    },
    {
      name: 'creating a provider',
      method: 'POST',
      url: '/software-providers/create',
      call: `POST ${pool}`,
      payload: { clientName: 'New_Provider' }
    },
    {
      name: 'adding a secret',
      method: 'POST',
      url: `${provider}/add-secret`,
      call: `POST ${stored}/rotate`,
      secrets: oneSecret
    },
    {
      name: 'confirming a replace',
      method: 'GET',
      url: `${provider}/replace`,
      call: `GET ${stored}`
    },
    {
      name: 'replacing a secret',
      method: 'POST',
      url: `${provider}/replace`,
      call: `POST ${stored}/replace`,
      secrets: oneSecret
    },
    {
      name: 'confirming a removal',
      method: 'GET',
      url: `${provider}/remove`,
      call: `GET ${stored}`
    },
    {
      name: 'removing a secret',
      method: 'POST',
      url: `${provider}/remove`,
      call: `POST ${stored}/purge`
    },
    {
      name: 'confirming a delete',
      method: 'GET',
      url: `${provider}/delete`,
      call: `GET ${stored}`
    },
    {
      name: 'deleting a provider',
      method: 'POST',
      url: `${provider}/delete`,
      call: `DELETE ${stored}`
    }
  ])(
    'Should name the signed-in user on every Client Sync call when $name',
    async ({ method, url, call, payload, secrets = twoSecrets }) => {
      clientSyncHas(secrets)
      const request = {
        method,
        url,
        auth,
        headers: { 'user-agent': userAgent }
      }

      await server.inject(
        method === 'POST' ? withCrumb({ ...request, payload }) : request
      )

      const calls = clientSyncCalls()
      expect(
        calls.map(
          ([callUrl, options]) =>
            `${options.method} ${new URL(callUrl).pathname}`
        )
      ).toContain(call)

      for (const [, options] of calls) {
        const header = options.headers['x-dwt-actor']
        expect(
          JSON.parse(Buffer.from(header, 'base64url').toString())
        ).toStrictEqual({
          id: 'jo.bloggs@defra.onmicrosoft.com',
          name: 'jo.bloggs@defra.onmicrosoft.com',
          roles: auth.credentials.roles,
          userAgent
        })
      }
    }
  )
})
