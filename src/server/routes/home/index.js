import { homeController } from './controller.js'
import { entraStrategy } from '#/server/plugins/entra-id.js'

/**
 * Sets up the routes used in the home page.
 * These routes are registered in src/server/router.js.
 */
export const home = {
  plugin: {
    name: 'home',
    register(server) {
      server.route([
        {
          method: 'GET',
          path: '/',
          // Anyone signed in, whatever their roles
          options: {
            auth: { strategy: entraStrategy, access: { scope: false } }
          },
          ...homeController
        }
      ])
    }
  }
}
