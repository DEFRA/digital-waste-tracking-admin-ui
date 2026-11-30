import inert from '@hapi/inert'

import { home } from '../routes/home/index.js'
import { health } from '../routes/health/index.js'
import {
  noContentTypeSniffing,
  serveStaticFiles
} from './serve-static-files.js'
import { config } from '#/config/config.js'
import { reporting } from '../routes/reporting/index.js'
import { wasteOrganisationsReporting } from '../routes/reporting/waste-organisations/index.js'
import { login } from '#/server/routes/login/index.js'
import { softwareProviders } from '#/server/routes/software-providers/index.js'
import { softwareProvider } from '#/server/routes/software-providers/client/index.js'
import { replaceSecret } from '#/server/routes/software-providers/client/replace/index.js'
import { removeSecret } from '#/server/routes/software-providers/client/remove/index.js'
import { addSecret } from '#/server/routes/software-providers/client/add/index.js'

export const router = {
  plugin: {
    name: 'router',
    async register(server) {
      await server.register([inert])

      // Health-check route. Used by platform to check if service is running, do not remove!
      await server.register([health])

      // Application specific routes, add your own routes here
      await server.register([
        home,
        reporting,
        wasteOrganisationsReporting,
        softwareProviders,
        softwareProvider,
        replaceSecret,
        removeSecret,
        addSecret,
        login
      ])

      // Static assets
      if (!config.get('isProduction') && !config.get('isTest')) {
        await (async () => {
          const createViteServer = (await import('vite')).createServer
          const vite = await createViteServer({
            server: { middlewareMode: true },
            appType: 'custom'
          })

          server.ext('onPreAuth', (request, h) => {
            // Assets don't need the user to be signed in
            if (request.path.startsWith('/public/')) {
              request.route.settings.auth = {
                mode: 'try',
                strategies: []
              }
            }
            return h.continue
          })

          await server.register({
            plugin: (await import('@defra/hapi-connect')).default,
            options: {
              path: '/public',
              middleware: [noContentTypeSniffing, vite.middlewares]
            }
          })
        })()
      } else {
        server.register(serveStaticFiles)
      }
    }
  }
}
