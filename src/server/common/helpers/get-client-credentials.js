import { withTraceId } from '@defra/hapi-tracing'

import { config } from '#/config/config.js'
import { statusCodes } from '#/server/common/constants/status-codes.js'
import { actorHeader } from '#/server/common/helpers/client-sync-actor.js'
import { clientSyncAuthHeader } from '#/server/common/helpers/client-sync-auth-header.js'
import { createLogger } from '#/server/common/helpers/logging/logger.js'

const logger = createLogger()

// Long enough for a slow response, short enough not to leave the page hanging
const requestTimeoutMs = 10_000

/**
 * Gets the client credentials for the configured service from the DWT Client
 * Sync backend, for the environment the portal is running in.
 * @param {import('#/server/common/helpers/client-sync-actor.js').ClientSyncActor} [actor]
 * - The signed-in user, for Client Sync's audit events
 * @returns {Promise<[{clientId: string, clientName: string, tenantServiceName: string}]>} The client credentials
 */
export async function getClientCredentials(actor) {
  const tenantServiceName = config.get('clientCredentials.tenantServiceName')
  const url = new URL(
    `/clients/${encodeURIComponent(tenantServiceName)}`,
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

  // Client Sync answers 404 when the service has no client credentials. A
  // wrong service name or URL also gives a 404, so log it to make that visible
  if (response.status === statusCodes.notFound) {
    logger.warn(
      `No client credentials found for ${tenantServiceName} at ${url}, showing none`
    )
    return []
  }

  if (!response.ok) {
    throw new Error(
      `Failed to get client credentials: ${response.status} ${response.statusText}`
    )
  }

  return response.json()
}

/**
 * Gets the client credentials for a client of the configured service from the
 * DWT Client Sync backend, for the environment the portal is running in.
 * @param {string} clientId - The client's ID
 * @param {import('#/server/common/helpers/client-sync-actor.js').ClientSyncActor} [actor]
 * - The signed-in user, for Client Sync's audit events
 * @returns {Promise<[{clientId: string, clientName: string, tenantServiceName: string}]> | undefined} The client credentials, or undefined when the client has none
 */
export async function getClientCredentialsById(clientId, actor) {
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

  // Client Sync answers 404 when the client has no credentials. A wrong client
  // ID also gives a 404, so log it to make that visible
  if (response.status === statusCodes.notFound) {
    logger.warn(
      `Client '${clientId}' not found for tenant service '${tenantServiceName}' at ${url}, showing none`
    )
    return undefined
  }

  if (!response.ok) {
    throw new Error(
      `Failed to get client credentials: ${response.status} ${response.statusText}`
    )
  }

  return response.json()
}
