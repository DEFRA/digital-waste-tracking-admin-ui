import { withTraceId } from '@defra/hapi-tracing'

import { config } from '#/config/config.js'
import {
  actorHeader,
  clientSyncActor
} from '#/server/common/helpers/client-sync-actor.js'
import { clientSyncAuthHeader } from '#/server/common/helpers/client-sync-auth-header.js'

// The page waits for this, so it gives up quickly
const requestTimeoutMs = 5_000

/** What the user was shown, as Client Sync's path for recording it */
export const ViewOf = Object.freeze({
  CLIENT: 'viewed',
  SECRET: 'secret-viewed'
})

/**
 * Tells Client Sync that the signed-in user has been shown a client, or its
 * new secret, for its audit events. Never throws: the page is shown either
 * way, and a view that isn't recorded is logged as an error instead, with who
 * saw what, so it's still on record.
 * @param {import('@hapi/hapi').Request} request - The request, whose user saw it
 * @param {string} clientId - The client they were shown
 * @param {string} viewOf - One of ViewOf
 * @returns {Promise<void>}
 */
export async function recordView(request, clientId, viewOf) {
  const tenantServiceName = config.get('clientCredentials.tenantServiceName')
  const url = new URL(
    `/clients/${encodeURIComponent(tenantServiceName)}/${encodeURIComponent(clientId)}/${viewOf}`,
    config.get('services.clientSync')
  )

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: withTraceId(config.get('tracing.header'), {
        Authorization: await clientSyncAuthHeader(),
        ...actorHeader(clientSyncActor(request))
      }),
      signal: AbortSignal.timeout(requestTimeoutMs)
    })

    if (!response.ok) {
      throw new Error(`${response.status} ${response.statusText}`)
    }
  } catch (err) {
    const user = request.auth.credentials?.username
    request.logger.error(
      `Failed to record that '${user}' was shown '${viewOf === ViewOf.SECRET ? 'the new secret of ' : ''}${clientId}': ${err.message}`
    )
  }
}
