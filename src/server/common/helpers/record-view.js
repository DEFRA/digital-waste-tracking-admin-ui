import { AsyncResource } from 'node:async_hooks'

import { withTraceId } from '@defra/hapi-tracing'

import { config } from '#/config/config.js'
import {
  actorHeader,
  clientSyncActor
} from '#/server/common/helpers/client-sync-actor.js'
import { clientSyncAuthHeader } from '#/server/common/helpers/client-sync-auth-header.js'
import { statusCodes } from '#/server/common/constants/status-codes.js'

// Nothing waits for this, but a hung call shouldn't be held open for long
const requestTimeoutMs = 5_000

/** What the user was shown, as Client Sync's path for recording it */
export const ViewOf = Object.freeze({
  CLIENT: 'viewed',
  SECRET: 'secret-viewed'
})

// As Client Sync's audit events name them
const actions = {
  [ViewOf.CLIENT]: 'credential.viewed',
  [ViewOf.SECRET]: 'credential.secret_viewed'
}

/**
 * The id Client Sync returns with a new secret, for saying which secret was
 * shown. Null when Client Sync doesn't know it.
 * @param {object} [body] - Client Sync's response with the new secret
 * @returns {string | null} The secret's id
 */
export function secretIdOf(body) {
  return typeof body?.secretId === 'string' ? body.secretId : null
}

/**
 * Tells Client Sync that the signed-in user has been shown a client, or its
 * new secret, for its audit events: once the page has been sent, so only a
 * page that reached them counts, and the page never waits for it. A HEAD
 * request, or an error page sent instead, shows nothing, so records nothing.
 * @param {import('@hapi/hapi').Request} request - The request for the page
 * @param {string} clientId - The client shown
 * @param {string} viewOf - One of ViewOf
 * @param {string | null} [secretId] - The secret shown, for ViewOf.SECRET
 */
export function recordViewOnceSent(request, clientId, viewOf, secretId) {
  if (request.method === 'head') {
    return
  }

  // Bound to the request's async context, which node's finish event fires
  // outside, so the view keeps the request's trace id
  request.raw.res.once(
    'finish',
    AsyncResource.bind(() => {
      if (request.raw.res.statusCode !== statusCodes.ok) {
        return
      }

      // Nothing waits for it. It logs its own failures, so never rejects
      recordView(request, clientId, viewOf, secretId).catch(() => {})
    })
  )
}

/**
 * Never throws: a view that may not have been recorded is logged as an
 * audit line instead, with who saw what, so it's still on record.
 * @param {import('@hapi/hapi').Request} request - The request for the page
 * @param {string} clientId - The client shown
 * @param {string} viewOf - One of ViewOf
 * @param {string | null} [secretId] - The secret shown, for ViewOf.SECRET
 * @returns {Promise<void>}
 */
export async function recordView(request, clientId, viewOf, secretId) {
  try {
    const tenantServiceName = config.get('clientCredentials.tenantServiceName')
    const url = new URL(
      `/clients/${encodeURIComponent(tenantServiceName)}/${encodeURIComponent(clientId)}/${viewOf}`,
      config.get('services.clientSync')
    )
    const isSecret = viewOf === ViewOf.SECRET

    const response = await fetch(url, {
      method: 'POST',
      headers: withTraceId(config.get('tracing.header'), {
        Authorization: await clientSyncAuthHeader(),
        ...actorHeader(clientSyncActor(request)),
        ...(isSecret && { 'Content-Type': 'application/json' })
      }),
      ...(isSecret && { body: JSON.stringify({ secretId: secretId ?? null }) }),
      signal: AbortSignal.timeout(requestTimeoutMs)
    })

    if (!response.ok) {
      throw new Error(`${response.status} ${response.statusText}`)
    }
  } catch (err) {
    const { username } = request.auth.credentials ?? {}
    const user = typeof username === 'string' ? username : 'unknown'
    const action = actions[viewOf]

    // As auditWriteAction logs, so it can be found the same way. A timeout
    // may still have been recorded, so the outcome is unknown
    request.logger.error(
      {
        event: { action, outcome: 'unknown' },
        tenant: { id: clientId },
        error: { message: err.message }
      },
      `[AdminServiceUIAudit] '${user}' took action '${action}' on '${clientId}', which may not have been recorded: ${err.message}`
    )
  }
}
