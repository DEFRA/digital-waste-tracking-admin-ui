import { createServer } from 'node:net'

import { GetWebIdentityTokenCommand } from '@aws-sdk/client-sts'

import { createStsClient } from './sts-client.js'

describe('#createStsClient', () => {
  let server
  let sockets
  let endpoint

  beforeEach(async () => {
    // Accepts connections but never answers, like a hung STS
    sockets = []
    server = createServer((socket) => sockets.push(socket))
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
    endpoint = `http://127.0.0.1:${server.address().port}`
    vi.stubEnv('AWS_ENDPOINT_URL_STS', endpoint)
    vi.stubEnv('AWS_REGION', 'eu-west-2')
    vi.stubEnv('AWS_ACCESS_KEY_ID', 'test')
    vi.stubEnv('AWS_SECRET_ACCESS_KEY', 'test')
  })

  afterEach(async () => {
    vi.unstubAllEnvs()
    sockets.forEach((socket) => socket.destroy())
    await new Promise((resolve) => server.close(resolve))
  })

  test('Should give up on an STS that never answers after two attempts', async () => {
    const startedAt = Date.now()

    await expect(
      createStsClient().send(
        new GetWebIdentityTokenCommand({
          Audience: ['dwt-client-sync'],
          SigningAlgorithm: 'RS256'
        })
      )
    ).rejects.toThrow()

    expect(Date.now() - startedAt).toBeLessThan(8000)
    expect(sockets).toHaveLength(2)
  }, 15000)
})
