import { withTraceId } from '@defra/hapi-tracing'

import { config } from '#/config/config.js'
import { statusCodes } from '#/server/common/constants/status-codes.js'
import { actorHeader } from '#/server/common/helpers/client-sync-actor.js'
import { clientSyncAuthHeader } from '#/server/common/helpers/client-sync-auth-header.js'
import { outcomeOf } from '#/server/common/helpers/client-sync-outcome.js'
import { secretIdOf } from '#/server/common/helpers/record-view.js'

// Client Sync checks for a duplicate name, asks CDP to create the client and
// saves it before replying. It allows CDP up to 120 seconds for each call, as
// CDP's docs advise, so a slow CDP can outlast this and lose the secret
const requestTimeoutMs = 30_000

/**
 * A failed create. `outcome` says whether the client was created, as ECS's
 * event.outcome: `failure` when it wasn't, `success` when it was but its
 * secret wasn't returned, and `unknown` when it may have been. `clientId` is
 * set when the client is known to exist.
 */
export class CreateClientCredentialsError extends Error {
  constructor(message, { outcome, clientId, cause }) {
    super(message, { cause })
    this.name = 'CreateClientCredentialsError'
    this.outcome = outcome
    this.clientId = clientId
  }
}

/**
 * Creates client credentials for the configured service with the DWT Client
 * Sync backend, for the environment the portal is running in.
 *
 * The response holds the client secret, which is only available now, so it's
 * never logged, including when the request fails.
 * @param {string} clientName - The new client's name
 * @param {import('#/server/common/helpers/client-sync-actor.js').ClientSyncActor} [actor]
 * - The signed-in user, for Client Sync's audit events
 * @returns {Promise<{isDuplicate: true} | {isDuplicate: false, credentials: {clientId: string, clientName: string, clientSecret: string, secretId: string | null}}>}
 * The new credentials, or isDuplicate when a client with the name already exists
 */
export async function createClientCredentials(clientName, actor) {
  const tenantServiceName = config.get('clientCredentials.tenantServiceName')
  const url = new URL(
    `/clients/${encodeURIComponent(tenantServiceName)}`,
    config.get('services.clientSync')
  )

  // Nothing has been sent if this fails, so the change certainly didn't happen
  let authorization
  try {
    authorization = await clientSyncAuthHeader()
  } catch (err) {
    throw new CreateClientCredentialsError(
      `Failed to create client credentials: ${err.message}`,
      {
        outcome: 'failure',
        cause: err
      }
    )
  }

  const headers = withTraceId(config.get('tracing.header'), {
    'Content-Type': 'application/json',
    Authorization: authorization,
    ...actorHeader(actor)
  })

  // Built first, so only fetch's errors are caught: once it's called, the
  // request may have been sent
  let response
  try {
    response = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify({ clientName }),
      signal: AbortSignal.timeout(requestTimeoutMs)
    })
  } catch (err) {
    throw new CreateClientCredentialsError(
      `Failed to create client credentials: ${err.message}`,
      { outcome: 'unknown', cause: err }
    )
  }

  // Client Sync compares names ignoring case
  if (response.status === statusCodes.conflict) {
    return { isDuplicate: true }
  }

  if (!response.ok) {
    throw new CreateClientCredentialsError(
      `Failed to create client credentials: ${response.status} ${response.statusText}`,
      await outcomeOf(response)
    )
  }

  return {
    isDuplicate: false,
    credentials: await credentialsOf(response, clientName)
  }
}

/**
 * The new credentials from Client Sync's response to a create, without ever
 * quoting the body, which holds the secret
 * @param {Response} response - A successful response
 * @param {string} clientName - The client's name
 * @returns {Promise<{clientId: string, clientName: string, clientSecret: string, secretId: string | null}>}
 * The credentials
 */
async function credentialsOf(response, clientName) {
  // A parse error would quote part of the body, which holds the secret
  let body
  try {
    body = await response.json()
  } catch {
    throw new CreateClientCredentialsError(
      'Client Sync returned client credentials that could not be read',
      { outcome: 'unknown' }
    )
  }

  const { clientId, clientSecret } = body ?? {}

  if (!clientId) {
    throw new CreateClientCredentialsError(
      'Client Sync returned client credentials without a client id',
      { outcome: 'unknown' }
    )
  }

  // The client was created, as Client Sync says when CDP returns no secret
  if (!clientSecret) {
    throw new CreateClientCredentialsError(
      'Client Sync returned client credentials without a secret',
      { outcome: 'success', clientId }
    )
  }

  return { clientId, clientName, clientSecret, secretId: secretIdOf(body) }
}
