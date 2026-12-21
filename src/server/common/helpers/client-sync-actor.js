/**
 * Tells Client Sync which signed-in user is making a change, so its audit
 * events (DWTSPI-540) name the user rather than this service. Sent only on
 * the calls that change something and on recording views, as only those
 * are audited. Client Sync believes the header only from this service, which
 * it knows from the STS token, or the basic auth username until DWTSPI-551 is
 * rolled out.
 */

/** The header Client Sync reads the user from */
export const ACTOR_HEADER = 'x-dwt-actor'

// Client Sync ignores the whole header if a field is too long or a role is
// empty. The descriptive fields are cut to fit rather than lose the user, but
// never the id, which would then name someone else
const MAX_ID_LENGTH = 256
const MAX_NAME_LENGTH = 256
const MAX_ROLE_LENGTH = 128
const MAX_ROLES = 20
const MAX_USER_AGENT_LENGTH = 1024

/**
 * @typedef {object} ClientSyncActor - The signed-in user, as Client Sync wants it
 * @property {string} id - Who they are: their Entra username, or their email
 * or object id when Entra gives no username
 * @property {string} name - Their display name
 * @property {string[]} roles - Their app roles
 * @property {string | null} userAgent - Their browser
 */

/**
 * @param {import('@hapi/hapi').Request} request - The request
 * @returns {ClientSyncActor | undefined} The signed-in user, or undefined
 * when no one is signed in, or their id is too long to send whole
 */
export function clientSyncActor(request) {
  const { username, name, roles } = request.auth?.credentials ?? {}

  const id = typeof username === 'string' ? username : ''

  if (!id || id.length > MAX_ID_LENGTH) {
    return undefined
  }

  return {
    id,
    // An audit trail reads better with the username than with no name
    name: (typeof name === 'string' && name ? name : id).slice(
      0,
      MAX_NAME_LENGTH
    ),
    roles: (Array.isArray(roles) ? roles : [])
      .filter((role) => typeof role === 'string' && role)
      .slice(0, MAX_ROLES)
      .map((role) => role.slice(0, MAX_ROLE_LENGTH)),
    userAgent:
      request.headers?.['user-agent']?.slice(0, MAX_USER_AGENT_LENGTH) ?? null
  }
}

/**
 * @param {ClientSyncActor | undefined} actor - The signed-in user
 * @returns {Record<string, string>} The header naming them, as base64url JSON
 * as names can hold characters headers can't, or none without a user
 */
export function actorHeader(actor) {
  if (!actor) {
    return {}
  }

  return {
    [ACTOR_HEADER]: Buffer.from(JSON.stringify(actor)).toString('base64url')
  }
}
