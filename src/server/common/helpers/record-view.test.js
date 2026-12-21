import { recordView, ViewOf } from './record-view.js'
import { config } from '#/config/config.js'

const mockGetCredentials = vi.hoisted(() => vi.fn())

vi.mock('@defra/hapi-auth-oidc', () => ({
  WebIdentityTokenProvider: vi.fn(function () {
    this.getCredentials = mockGetCredentials
  })
}))

vi.mock('#/server/common/helpers/client-sync-auth-header.js', () => ({
  clientSyncAuthHeader: vi.fn().mockResolvedValue('Bearer a-token')
}))

describe('#recordView', () => {
  const clientId = '1c847b529de64a03b7f852c96e1d4a37'

  let fetchMock
  let request

  beforeEach(() => {
    fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 204,
      statusText: 'No Content'
    })
    vi.stubGlobal('fetch', fetchMock)
    request = {
      auth: {
        credentials: {
          username: 'jo.bloggs@defra.onmicrosoft.com',
          name: 'Jo Bloggs',
          roles: ['admin']
        }
      },
      headers: { 'user-agent': 'Mozilla/5.0' },
      logger: { error: vi.fn() }
    }
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  test.each([
    { viewOf: ViewOf.CLIENT, path: 'viewed' },
    { viewOf: ViewOf.SECRET, path: 'secret-viewed' }
  ])(
    'Should tell Client Sync who saw what, at $path',
    async ({ viewOf, path }) => {
      await recordView(request, clientId, viewOf)

      const [url, options] = fetchMock.mock.calls[0]
      expect(url.toString()).toEqual(
        `${config.get('services.clientSync')}/clients/waste-movement-external-api/${clientId}/${path}`
      )
      expect(options.method).toEqual('POST')
      expect(options.headers.Authorization).toEqual('Bearer a-token')
      expect(
        JSON.parse(
          Buffer.from(options.headers['x-dwt-actor'], 'base64url').toString()
        )
      ).toStrictEqual({
        id: 'jo.bloggs@defra.onmicrosoft.com',
        name: 'Jo Bloggs',
        roles: ['admin'],
        userAgent: 'Mozilla/5.0'
      })
      expect(request.logger.error).not.toHaveBeenCalled()
    }
  )

  test('Should log who saw which secret, without throwing, when Client Sync refuses', async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      status: 400,
      statusText: 'Bad Request'
    })

    await expect(
      recordView(request, clientId, ViewOf.SECRET)
    ).resolves.toBeUndefined()

    expect(request.logger.error).toHaveBeenCalledWith(
      `Failed to record that 'jo.bloggs@defra.onmicrosoft.com' was shown 'the new secret of ${clientId}': 400 Bad Request`
    )
  })

  test("Should log who saw which client, without throwing, when Client Sync can't be reached", async () => {
    fetchMock.mockRejectedValue(new Error('connect ECONNREFUSED'))

    await expect(
      recordView(request, clientId, ViewOf.CLIENT)
    ).resolves.toBeUndefined()

    expect(request.logger.error).toHaveBeenCalledWith(
      `Failed to record that 'jo.bloggs@defra.onmicrosoft.com' was shown '${clientId}': connect ECONNREFUSED`
    )
  })
})
