import { config } from '#/config/config.js'
import { flashKeys } from '#/server/common/constants/flash-keys.js'
import { clientPath, paths } from '#/server/common/constants/paths.js'
import { environmentName } from '#/server/common/helpers/environment.js'
import { formatGeneratedOn } from '#/server/common/helpers/format-generated-on.js'
import {
  recordViewOnceSent,
  ViewOf
} from '#/server/common/helpers/record-view.js'

// The panel capitalises the environment, e.g. "Local environment"
const capitalise = (text) => text.charAt(0).toUpperCase() + text.slice(1)

/**
 * Shows new credentials once, then sends anyone who comes back to the client.
 * @param {import('#/server/common/helpers/new-client-credentials-store.js').NewClientCredentialsStore} store - The store the new credentials are taken from
 * @returns {{ handler: (request: import('@hapi/hapi').Request, h: import('@hapi/hapi').ResponseToolkit) => Promise<import('@hapi/hapi').ResponseObject> }} The page's handler
 */
export function newClientCredentialsController(store) {
  return {
    options: {
      // The page shows a client secret
      cache: {
        otherwise: 'no-store'
      }
    },
    async handler(request, h) {
      const credentials = await store.take(request, request.params.id)

      // Shown once: coming back to the page goes to the client, or to the
      // Software providers page if it's not known which client
      if (!credentials) {
        const clientId = await store.shownClientId(request, request.params.id)

        return h.redirect(
          clientId
            ? clientPath(paths.softwareProvider, clientId)
            : paths.softwareProviders
        )
      }

      request.yar.flash(flashKeys.newSecretClientId, credentials.clientId)

      recordViewOnceSent(
        request,
        credentials.clientId,
        ViewOf.SECRET,
        credentials.secretId
      )

      return h.view('software-providers/credentials/index', {
        pageTitle: 'Copy the client credentials',
        generatedOn: formatGeneratedOn(new Date(credentials.generatedOn)),
        environment: capitalise(`${environmentName()} environment`),
        apiUrl: config.get('clientCredentials.apiUrl'),
        clientId: credentials.clientId,
        clientSecret: credentials.clientSecret,
        clientName: credentials.clientName,
        // Close goes to the client, where its new secret is listed
        softwareProviderPath: clientPath(
          paths.softwareProvider,
          credentials.clientId
        ),
        // Set when replacing a secret whose old one may still work
        removeOldSecretPath: credentials.isPartialReplace
          ? clientPath(paths.removeClientCredentials, credentials.clientId)
          : null
      })
    }
  }
}
