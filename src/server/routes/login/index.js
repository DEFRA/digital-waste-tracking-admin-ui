import {
  signInCallbackController,
  signInController,
  signInPageController,
  signInRedirectCookie,
  signOutController
} from './controller.js'
import { config } from '#/config/config.js'
import { paths } from '#/server/common/constants/paths.js'
import {
  entraStrategy,
  signInCookieOptions
} from '#/server/plugins/entra-id.js'

/**
 * Sets up the routes used to sign in with Entra ID.
 * These routes are registered in src/server/router.js.
 */
export const login = {
  plugin: {
    name: 'login',
    register(server) {
      // Where the user was going, while they sign in. Not in the session, as
      // Entra ID's form post back to us doesn't bring the session cookie
      server.state(signInRedirectCookie, {
        ...signInCookieOptions(),
        // Sealed, so it can only hold a path we put there
        encoding: 'iron',
        password: config.get('session.cookie.password'),
        // One that can't be read is ignored, so sign-in goes to the home page
        // rather than failing
        ignoreErrors: true,
        clearInvalid: true
      })

      server.route([
        {
          method: 'GET',
          path: paths.signIn,
          // Knows if they're already signed in, without asking them to
          options: {
            auth: {
              mode: 'try',
              strategy: entraStrategy,
              access: { scope: false }
            }
          },
          ...signInPageController
        },
        {
          method: 'GET',
          path: paths.startSignIn,
          options: { auth: false },
          ...signInController
        },
        {
          // Entra ID posts the code back. floci-az, locally, redirects with it
          // in the address instead
          method: ['GET', 'POST'],
          path: paths.signInCallback,
          // Entra ID's post can't carry our anti-CSRF token. The sign-in's
          // own state check does that job here
          options: { auth: false, plugins: { crumb: false } },
          ...signInCallbackController
        },
        {
          // A form post with the crumb, so another site can't sign them out
          method: 'POST',
          path: paths.signOut,
          // Still signs out, and goes to sign in, if the session has ended
          options: {
            auth: {
              mode: 'try',
              strategy: entraStrategy,
              access: { scope: false }
            }
          },
          ...signOutController
        }
      ])
    }
  }
}
