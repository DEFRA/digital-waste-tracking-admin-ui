import { EventEmitter } from 'node:events'

import {
  recordView,
  recordViewOnceSent,
  secretIdOf,
  ViewOf
} from './record-view.js'
import { config } from '#/config/config.js'

vi.mock('#/server/common/helpers/client-sync-auth-header.js', () => ({
  clientSyncAuthHeader: vi.fn().mockResolvedValue('Bearer a-token')
}))

const clientId = '1c847b529de64a03b7f852c96e1d4a37'
const username = 'jo.bloggs@defra.onmicrosoft.com'

describe('Recording views', () => {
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
      method: 'get',
      raw: { res: Object.assign(new EventEmitter(), { statusCode: 200 }) },
      auth: {
        credentials: { username, name: 'Jo Bloggs', roles: ['admin'] }
      },
      headers: { 'user-agent': 'Mozilla/5.0' },
      logger: { error: vi.fn() }
    }
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  const decodedActor = (options) =>
    JSON.parse(
      Buffer.from(options.headers['x-dwt-actor'], 'base64url').toString()
    )

  describe('#recordView', () => {
    test('Should tell Client Sync who viewed which client', async () => {
      await recordView(request, clientId, ViewOf.CLIENT)

      const [url, options] = fetchMock.mock.calls[0]
      expect(url.toString()).toEqual(
        `${config.get('services.clientSync')}/clients/waste-movement-external-api/${clientId}/viewed`
      )
      expect(options.method).toEqual('POST')
      expect(options.headers.Authorization).toEqual('Bearer a-token')
      expect(options.body).toBeUndefined()
      expect(decodedActor(options)).toStrictEqual({
        id: username,
        name: 'Jo Bloggs',
        roles: ['admin'],
        userAgent: 'Mozilla/5.0'
      })
      expect(request.logger.error).not.toHaveBeenCalled()
    })

    test.each([
      { secretId: 'secret-1', sent: 'secret-1' },
      { secretId: null, sent: null },
      { secretId: undefined, sent: null }
    ])(
      'Should tell Client Sync which secret was shown, as $sent',
      async ({ secretId, sent }) => {
        await recordView(request, clientId, ViewOf.SECRET, secretId)

        const [url, options] = fetchMock.mock.calls[0]
        expect(url.toString()).toMatch(
          new RegExp(`/${clientId}/secret-viewed$`)
        )
        expect(options.headers['Content-Type']).toEqual('application/json')
        expect(JSON.parse(options.body)).toStrictEqual({ secretId: sent })
        expect(decodedActor(options)).toMatchObject({ id: username })
      }
    )

    test.each([
      {
        name: 'Client Sync refuses',
        fails: () =>
          fetchMock.mockResolvedValue({
            ok: false,
            status: 400,
            statusText: 'Bad Request'
          }),
        message: '400 Bad Request'
      },
      {
        name: "Client Sync can't be reached",
        fails: () =>
          fetchMock.mockRejectedValue(new Error('connect ECONNREFUSED')),
        message: 'connect ECONNREFUSED'
      }
    ])(
      'Should log who saw what as an audit line, without throwing, when $name',
      async ({ fails, message }) => {
        fails()

        await expect(
          recordView(request, clientId, ViewOf.SECRET, 'secret-1')
        ).resolves.toBeUndefined()

        expect(request.logger.error).toHaveBeenCalledWith(
          {
            event: { action: 'credential.secret_viewed', outcome: 'unknown' },
            tenant: { id: clientId },
            error: { message }
          },
          `[AdminServiceUIAudit] '${username}' took action 'credential.secret_viewed' on '${clientId}', which may not have been recorded: ${message}`
        )
      }
    )
  })

  describe('#recordViewOnceSent', () => {
    test('Should record the view only once the page has been sent', async () => {
      recordViewOnceSent(request, clientId, ViewOf.CLIENT)
      await new Promise((resolve) => setTimeout(resolve, 20))
      expect(fetchMock).not.toHaveBeenCalled()

      request.raw.res.emit('finish')

      await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
      expect(String(fetchMock.mock.calls[0][0])).toMatch(/\/viewed$/)
    })

    test('Should not record a view when an error page was sent instead', async () => {
      request.raw.res.statusCode = 500

      recordViewOnceSent(request, clientId, ViewOf.SECRET, 'secret-1')
      request.raw.res.emit('finish')
      await new Promise((resolve) => setTimeout(resolve, 20))

      expect(fetchMock).not.toHaveBeenCalled()
    })

    test('Should not record a view for a HEAD request, which shows nothing', async () => {
      request.method = 'head'

      recordViewOnceSent(request, clientId, ViewOf.CLIENT)
      request.raw.res.emit('finish')
      await new Promise((resolve) => setTimeout(resolve, 20))

      expect(fetchMock).not.toHaveBeenCalled()
    })
  })

  describe('#secretIdOf', () => {
    test.each([
      { body: { secretId: 'secret-1' }, secretId: 'secret-1' },
      { body: { secretId: null }, secretId: null },
      { body: { secretId: 42 }, secretId: null },
      { body: {}, secretId: null },
      { body: undefined, secretId: null }
    ])('Should take $secretId from $body', ({ body, secretId }) => {
      expect(secretIdOf(body)).toEqual(secretId)
    })
  })
})
