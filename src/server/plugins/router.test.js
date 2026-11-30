import hapi from '@hapi/hapi'

import { config } from '#/config/config.js'
import { router } from '#/server/plugins/router.js'
import { sessionCache } from '#/server/plugins/session-cache.js'
import { entraId, entraStrategy } from '#/server/plugins/entra-id.js'
import { getCacheEngine } from '#/server/common/helpers/session-cache/cache-engine.js'

// The assets Vite serves when the UI runs in development. Vite's own
// middleware answers them, so they never reach hapi's security headers
describe('#router', () => {
  let server

  beforeEach(async () => {
    config.set('isTest', false)
    config.set('isProduction', false)

    server = hapi.server({
      port: 0,
      cache: [
        {
          name: config.get('session.cache.name'),
          engine: getCacheEngine(config.get('session.cache.engine'))
        }
      ]
    })
    await server.register([sessionCache, entraId, router])
    server.auth.default(entraStrategy)
    await server.initialize()
  })

  afterEach(async () => {
    await server.stop({ timeout: 0 })
    config.set('isTest', true)
  })

  const get = (url) =>
    server.inject({
      method: 'GET',
      url,
      headers: { host: 'digital-waste-tracking-admin-ui' }
    })

  test('Should not let an asset Vite serves have its content type sniffed', async () => {
    const { headers, statusCode } = await get(
      '/public/src/client/javascripts/components/copy.js'
    )

    expect(statusCode).toBe(200)
    expect(headers['x-content-type-options']).toBe('nosniff')
  })

  test('Should not let an asset Vite cannot find have its content type sniffed', async () => {
    const { headers, statusCode } = await get('/public/not-there.js')

    expect(statusCode).toBe(404)
    expect(headers['x-content-type-options']).toBe('nosniff')
  })
})
