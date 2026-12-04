import { readFile } from 'node:fs/promises'

import { createServer } from '#/server/server.js'
import { statusCodes } from '#/server/common/constants/status-codes.js'
import { noContentTypeSniffing } from '#/server/plugins/serve-static-files.js'

describe('#serveStaticFiles', () => {
  let server

  describe('When secure context is disabled', () => {
    // Initialised, not started, so it doesn't need port 3000, which a local
    // admin UI may be using
    beforeEach(async () => {
      server = await createServer()
      await server.initialize()
    })

    afterEach(async () => {
      await server.stop({ timeout: 0 })
    })

    test('Should serve favicon as expected', async () => {
      const { statusCode } = await server.inject({
        method: 'GET',
        url: '/favicon.ico'
      })

      expect(statusCode).toBe(statusCodes.noContent)
    })

    test('Should not let a public asset have its content type sniffed', async () => {
      const manifest = JSON.parse(
        await readFile('.public/.vite/manifest.json', 'utf8')
      )
      const favicon =
        manifest[
          'node_modules/govuk-frontend/dist/govuk/assets/images/favicon.ico'
        ]

      const { headers, statusCode } = await server.inject({
        method: 'GET',
        url: `/public/${favicon.file}`
      })

      expect(statusCode).toBe(statusCodes.ok)
      expect(headers['x-content-type-options']).toBe('nosniff')
    })
  })
})

describe('#noContentTypeSniffing', () => {
  const setHeaders = vi.fn()

  beforeEach(() => {
    setHeaders.mockClear()
  })

  test('Should not let the content type be sniffed', () => {
    noContentTypeSniffing({}, { setHeader: setHeaders }, () => {})

    expect(setHeaders).toHaveBeenCalledWith('X-Content-Type-Options', 'nosniff')
  })

  test('Should carry on to the next middleware', () => {
    const next = vi.fn()

    noContentTypeSniffing({}, { setHeader: setHeaders }, next)

    expect(next).toHaveBeenCalledOnce()
  })
})
