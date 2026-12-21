import { withTraceId } from '@defra/hapi-tracing'

import { config } from '#/config/config.js'
import { statusCodes } from '#/server/common/constants/status-codes.js'
import { actorHeader } from '#/server/common/helpers/client-sync-actor.js'
import { clientSyncAuthHeader } from '#/server/common/helpers/client-sync-auth-header.js'

// Long enough for a slow response, short enough not to leave the page hanging
const requestTimeoutMs = 10_000

/**
 * Gets one client of the configured service from the DWT Client Sync backend,
 * for the environment the portal is running in.
 * @param {string} clientId - The client to get
 * @param {import('#/server/common/helpers/client-sync-actor.js').ClientSyncActor} [actor]
 * - The signed-in user, for Client Sync's audit events
 * @returns {Promise<{clientId: string, clientName: string, secrets?: object[]} | undefined>}
 * The client and its secrets, or undefined if that client doesn't exist
 */
export async function getClient(clientId, actor) {
  const tenantServiceName = config.get('clientCredentials.tenantServiceName')
  const url = new URL(
    `/clients/${encodeURIComponent(tenantServiceName)}/${encodeURIComponent(clientId)}`,
    config.get('services.clientSync')
  )

  const response = await fetch(url, {
    method: 'GET',
    headers: withTraceId(config.get('tracing.header'), {
      'Content-Type': 'application/json',
      Authorization: await clientSyncAuthHeader(),
      ...actorHeader(actor)
    }),
    signal: AbortSignal.timeout(requestTimeoutMs)
  })

  if (response.status === statusCodes.notFound) {
    return undefined
  }

  if (!response.ok) {
    throw new Error(
      `Failed to get client ${clientId}: ${response.status} ${response.statusText}`
    )
  }

  return response.json()
}
