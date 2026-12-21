import { withTraceId } from '@defra/hapi-tracing'

import { config } from '#/config/config.js'
import { statusCodes } from '#/server/common/constants/status-codes.js'
import { actorHeader } from '#/server/common/helpers/client-sync-actor.js'
import { clientSyncAuthHeader } from '#/server/common/helpers/client-sync-auth-header.js'
import { outcomeOf } from '#/server/common/helpers/client-sync-outcome.js'
import { secretIdOf } from '#/server/common/helpers/record-view.js'

// Client Sync allows CDP up to 120 seconds, as CDP's docs advise. Giving up
// sooner leaves the outcome unknown, so a retry could replace twice
const requestTimeoutMs = 30_000

/**
 * A failed replacement. `outcome` says whether the secret was replaced, as
 * ECS's event.outcome: `failure` when it wasn't, `success` when it was but its
 * secret wasn't returned, and `unknown` when it may have been.
 */
export class ReplaceClientCredentialError extends Error {
  constructor(message, { outcome, cause }) {
    super(message, { cause })
    this.name = 'ReplaceClientCredentialError'
    this.outcome = outcome
  }
}

/**
 * Replace is used when the client only has one secret.
 * It calls the /replace endpoint in the dwt-client-sync service,
 * which creates a new secret then deletes the old one.
 *
 * If dwt-client-sync successfully creates a new secret but fails to remove the old one
 * 502 is returned.
 * Since the secret value is only ever returned at creation and can't be fetched again,
 * dwt-client-sync returns the secret value in the body of the 502 error
 *
 * This response is never logged, as it contains the secret value.
 * @param {string} clientId - The client whose secret to replace
 * @param {import('#/server/common/helpers/client-sync-actor.js').ClientSyncActor} [actor]
 * - The signed-in user, for Client Sync's audit events
 * @returns {Promise<{isNotFound: boolean, isConflict?: boolean, credentials?: {clientId: string, clientSecret: string, secretId: string | null}}>}
 * isNotFound when Client Sync doesn't have the client, as when it's since been
 * deleted, and isConflict when it can't replace this client's secret
 */
export async function replaceClientCredential(clientId, actor) {
  const tenantServiceName = config.get('clientCredentials.tenantServiceName')
  const url = new URL(
    `/clients/${encodeURIComponent(tenantServiceName)}/${encodeURIComponent(clientId)}/replace`,
    config.get('services.clientSync')
  )

  // Nothing has been sent if this fails, so the change certainly didn't happen
  let authorization
  try {
    authorization = await clientSyncAuthHeader()
  } catch (err) {
    throw new ReplaceClientCredentialError(
      `Failed to replace client credential: ${err.message}`,
      {
        outcome: 'failure',
        cause: err
      }
    )
  }

  const headers = withTraceId(config.get('tracing.header'), {
    Authorization: authorization,
    ...actorHeader(actor)
  })

  let response
  try {
    response = await fetch(url, {
      method: 'POST',
      headers,
      signal: AbortSignal.timeout(requestTimeoutMs)
    })
  } catch (err) {
    throw new ReplaceClientCredentialError(
      `Failed to replace client credential: ${err.message}`,
      { outcome: 'unknown', cause: err }
    )
  }

  if (response.status === statusCodes.notFound) {
    return { isNotFound: true }
  }

  // Nothing changed: another client has the name, or the stored client is out of date
  if (response.status === statusCodes.conflict) {
    return { isNotFound: false, isConflict: true }
  }

  if (!response.ok) {
    // A 502 may still hold the new secret, which is the only chance to keep it.
    // Cloned, as outcomeOf reads the body again. Without a clone, the body is
    // read once here, and outcomeOf falls back to the status
    const errorBody = await bodyOf(response.clone?.() ?? response)
    const keptCredentials = credentialsOf(errorBody, clientId)

    if (keptCredentials) {
      return {
        isNotFound: false,
        credentials: keptCredentials,
        outcome: errorBody.outcome ?? 'unknown'
      }
    }

    throw new ReplaceClientCredentialError(
      `Failed to replace client credential: ${response.status} ${response.statusText}`,
      errorBody?.outcome
        ? { outcome: errorBody.outcome }
        : await outcomeOf(response)
    )
  }

  // A parse error would quote part of the body, which holds the secret
  const body = await bodyOf(response)
  const credentials = credentialsOf(body, clientId)

  // The secret was replaced, as Client Sync says when CDP returns no secret
  if (!credentials) {
    throw new ReplaceClientCredentialError(
      'Client Sync returned replaced credentials without a secret',
      { outcome: 'success' }
    )
  }

  return { isNotFound: false, credentials }
}

/**
 * @param {Response} response - The response whose body to read
 * @returns {Promise<object | undefined>} The body, or undefined when it isn't JSON
 */
async function bodyOf(response) {
  try {
    return await response.json()
  } catch {
    return undefined
  }
}

/**
 * @param {object} [body] - The body of a failed replace
 * @param {string} clientId - The client the secret should be for
 * @returns {{clientId: string, clientSecret: string, secretId: string | null} | undefined} The new
 * secret, or undefined when the body doesn't have one for this client
 */
function credentialsOf(body, clientId) {
  const { clientSecret } = body ?? {}

  if (!clientSecret) {
    return undefined
  }

  // The body's client id, when it says which client it is, must be this one
  if (typeof body.clientId === 'string' && body.clientId !== clientId) {
    return undefined
  }

  return { clientId, clientSecret, secretId: secretIdOf(body) }
}
