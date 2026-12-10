import Boom from '@hapi/boom'
import {
  hapiAuthOidcPlugin,
  WebIdentityTokenProvider
} from '@defra/hapi-auth-oidc'

import { config } from '#/config/config.js'
import { paths } from '#/server/common/constants/paths.js'
import { createStsClient } from '#/server/common/helpers/sts-client.js'

export const entraStrategy = 'entra'

// Who's signed in, in the session (yar, kept server-side)
export const signedInUserKey = 'signedInUser'

// Half an hour, long enough to sign in
const signInCookieTtlMs = 1800000

/**
 * Settings for the cookies that carry a sign-in from Entra ID's page back to
 * ours. Entra ID sends the user back with a cross-site form post, which
 * browsers only send `SameSite=None` cookies with, and those must be secure.
 * They're only sent to the callback, and last long enough to sign in. Locally
 * the cookies aren't secure, and floci-az sends the user back with a redirect,
 * which as a top-level GET brings `Lax` cookies back too
 * @returns {{ isSecure: boolean, isHttpOnly: true, isSameSite: 'None' | 'Lax', path: string, ttl: number }} The cookie settings
 */
export function signInCookieOptions() {
  const secure = config.get('session.cookie.secure')
  return {
    isSecure: secure,
    isHttpOnly: true,
    isSameSite: secure ? 'None' : 'Lax',
    path: paths.signInCallback,
    ttl: signInCookieTtlMs
  }
}

/**
 * Signs users in with Microsoft Entra ID, using CDP's `@defra/hapi-auth-oidc`.
 *
 * The admin UI proves who it is to Entra ID with a federated credential: a
 * short-lived token from AWS STS for its role, which Entra ID trusts, rather
 * than a client secret. Locally, Floci stands in for STS and floci-az for
 * Entra ID (see compose.yml).
 *
 * Once signed in, the user is kept in the session (server-side, see
 * session-cache.js), so Entra ID's tokens aren't kept or refreshed: the
 * sign-in lasts as long as the session does.
 * @satisfies {import('@hapi/hapi').Plugin}
 */
export const entraId = {
  plugin: {
    name: 'entra-id',
    async register(server) {
      const {
        clientId,
        discoveryUri,
        useHttp,
        externalBaseUrl,
        federatedCredentialAudience,
        localRoles
      } = config.get('entra')

      if (!clientId || !discoveryUri || !externalBaseUrl) {
        throw new Error(
          'ENTRA_CLIENT_ID, ENTRA_DISCOVERY_URI and APP_BASE_URL must be set'
        )
      }

      // Roles come from Entra ID everywhere but locally
      if (localRoles.length > 0 && config.get('cdpEnvironment') !== 'local') {
        throw new Error('ENTRA_LOCAL_ROLES can only be set locally')
      }

      const { password } = config.get('session.cookie')

      await server.register({
        plugin: hapiAuthOidcPlugin,
        options: {
          oidc: {
            clientId,
            discoveryUri,
            useHttp,
            externalBaseUrl,
            loginCallbackUri: paths.signInCallback,
            scope: 'openid profile email',
            // Entra ID sends the code back in a form post, not the address.
            // Its codes are long, and an address over CDP's WAF limit (2,048
            // characters) is refused before it reaches us
            responseMode: 'form_post',
            authProvider: new WebIdentityTokenProvider({
              audience: [federatedCredentialAudience],
              stsClient: createStsClient()
            })
          },
          // Holds the sign-in's PKCE verifier and state until the callback
          cookieOptions: { password, ...signInCookieOptions() }
        }
      })

      server.auth.scheme('entra-session', () => ({
        authenticate(request, h) {
          const user = request.yar.get(signedInUserKey)

          // Their roles as hapi's scope, which routes check (see server.js).
          // A session from before roles were kept has none, so they sign in
          // again to get them
          return user?.roles
            ? h.authenticated({ credentials: { ...user, scope: user.roles } })
            : h.unauthenticated(Boom.unauthorized())
        }
      }))

      server.auth.strategy(entraStrategy, 'entra-session')
    }
  }
}
