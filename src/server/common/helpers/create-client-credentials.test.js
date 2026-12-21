import {
  createClientCredentials,
  CreateClientCredentialsError
} from './create-client-credentials.js'
import { config } from '#/config/config.js'

const mockGetCredentials = vi.hoisted(() => vi.fn())

vi.mock('@defra/hapi-auth-oidc', () => ({
  WebIdentityTokenProvider: vi.fn(function () {
    this.getCredentials = mockGetCredentials
  })
}))

describe('#createClientCredentials', () => {
  const created = {
    clientId: 'new-client-id',
    clientName: 'Waste_Technologies_Software',
    clientSecret: 'new-client-secret',
    secretId: 'new-secret-id'
  }

  let fetchMock

  function respondWith(status, body) {
    fetchMock.mockResolvedValue({
      ok: status >= 200 && status < 300,
      status,
      statusText: 'Status text',
      json: () => Promise.resolve(body)
    })
  }

  beforeEach(() => {
    fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    respondWith(200, created)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  test('Should ask Client Sync to create the client for the configured service', async () => {
    await createClientCredentials('Waste_Technologies_Software')

    const [url, options] = fetchMock.mock.calls[0]

    expect(url.toString()).toEqual(
      `${config.get('services.clientSync')}/clients/waste-movement-external-api`
    )
    expect(options.method).toEqual('POST')
    expect(JSON.parse(options.body)).toEqual({
      clientName: 'Waste_Technologies_Software'
    })
    expect(options.headers.Authorization).toMatch(/^Basic /)
    expect(options.signal).toBeInstanceOf(AbortSignal)
  })

  test('Should return the new credentials', async () => {
    expect(
      await createClientCredentials('Waste_Technologies_Software')
    ).toEqual({ isDuplicate: false, credentials: created })
  })

  test('Should say when a client with the name already exists', async () => {
    respondWith(409, { message: 'already exists' })

    expect(await createClientCredentials('Existing_Client')).toEqual({
      isDuplicate: true
    })
  })

  test('Should throw with only the status when Client Sync fails', async () => {
    respondWith(502, { message: 'CDP refused the create request' })

    await expect(
      createClientCredentials('Waste_Technologies_Software')
    ).rejects.toThrow('Failed to create client credentials: 502 Status text')
  })

  test.each([
    [400, {}, 'failure'],
    [404, {}, 'failure'],
    [500, {}, 'unknown'],
    [502, {}, 'unknown'],
    [502, { outcome: 'failure' }, 'failure'],
    [502, { outcome: 'unknown' }, 'unknown'],
    [502, { outcome: 'success' }, 'success'],
    [502, { outcome: 'something else' }, 'unknown']
  ])(
    'Should say whether the client was created when Client Sync replies %s with %j',
    async (status, body, outcome) => {
      respondWith(status, body)

      const error = await createClientCredentials(
        'Waste_Technologies_Software'
      ).catch((err) => err)

      expect(error.outcome).toBe(outcome)
    }
  )

  test('Should say which client was created when Client Sync names it', async () => {
    respondWith(502, { outcome: 'success', clientId: 'new-client-id' })

    const error = await createClientCredentials(
      'Waste_Technologies_Software'
    ).catch((err) => err)

    expect(error).toMatchObject({
      outcome: 'success',
      clientId: 'new-client-id'
    })
  })

  test('Should fall back to the status when the error response is empty', async () => {
    respondWith(502, null)

    const error = await createClientCredentials(
      'Waste_Technologies_Software'
    ).catch((err) => err)

    expect(error.outcome).toBe('unknown')
  })

  test('Should fall back to the status when the error response cannot be read', async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      status: 400,
      statusText: 'Status text',
      json: () => Promise.reject(new SyntaxError('Unexpected token'))
    })

    const error = await createClientCredentials(
      'Waste_Technologies_Software'
    ).catch((err) => err)

    expect(error.outcome).toBe('failure')
  })

  test('Should say the client may exist when Client Sync does not reply in time', async () => {
    const timeout = new DOMException('The operation timed out', 'TimeoutError')
    fetchMock.mockRejectedValue(timeout)

    const error = await createClientCredentials(
      'Waste_Technologies_Software'
    ).catch((err) => err)

    expect(error.message).toEqual(
      'Failed to create client credentials: The operation timed out'
    )
    expect(error.outcome).toBe('unknown')
    expect(error.cause).toBe(timeout)
  })

  test('Should throw without quoting a response it cannot read', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: () => JSON.parse('{"clientSecret": "new-client-secret", oops')
    })

    const error = await createClientCredentials(
      'Waste_Technologies_Software'
    ).catch((err) => err)

    expect(error.message).toEqual(
      'Client Sync returned client credentials that could not be read'
    )
    expect(error.message).not.toContain('new-client-secret')
    expect(error.outcome).toBe('unknown')
  })

  test('Should throw when the response has no secret', async () => {
    respondWith(200, { ...created, clientSecret: undefined })

    await expect(
      createClientCredentials('Waste_Technologies_Software')
    ).rejects.toMatchObject({
      message: 'Client Sync returned client credentials without a secret',
      outcome: 'success',
      clientId: 'new-client-id'
    })
  })

  test('Should throw when the response has no client id', async () => {
    respondWith(200, { ...created, clientId: undefined })

    await expect(
      createClientCredentials('Waste_Technologies_Software')
    ).rejects.toMatchObject({
      message: 'Client Sync returned client credentials without a client id',
      outcome: 'unknown'
    })
  })

  test("Should fail without sending, when there's no STS token", async () => {
    config.set('clientSyncAuth.stsAudience', 'dwt-client-sync')
    mockGetCredentials.mockResolvedValue(null)

    const error = await createClientCredentials(
      'Waste_Technologies_Software'
    ).catch((err) => err)
    config.set('clientSyncAuth.stsAudience', null)

    expect(error).toBeInstanceOf(CreateClientCredentialsError)
    // Nothing was sent, so it certainly wasn't created
    expect(error.outcome).toBe('failure')
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
