import { config } from '#/config/config.js'
import { statusCodes } from '../common/constants/status-codes.js'

/**
 * Asks the browser to trust an asset's content type, rather than work it out
 * from the file's contents.
 *
 * Used with the assets Vite serves, as those responses come from its middleware
 * and never reach hapi's security headers.
 * @param {import('http').IncomingMessage} _req - The request
 * @param {import('http').ServerResponse} res - The response
 * @param {() => void} next - Calls the next middleware
 */
export const noContentTypeSniffing = (_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  next()
}

export const serveStaticFiles = {
  plugin: {
    name: 'staticFiles',
    register(server) {
      server.route([
        {
          options: {
            auth: false,
            cache: {
              expiresIn: config.get('staticCacheTimeout'),
              privacy: 'private'
            }
          },
          method: 'GET',
          path: '/favicon.ico',
          handler(_request, h) {
            return h.response().code(statusCodes.noContent).type('image/x-icon')
          }
        },
        {
          options: {
            auth: false,
            cache: {
              expiresIn: config.get('staticCacheTimeout'),
              privacy: 'private'
            }
          },
          method: 'GET',
          path: `${config.get('assetPath')}/{param*}`,
          handler: {
            directory: {
              path: '.',
              redirectToSlash: true
            }
          }
        }
      ])
    }
  }
}
