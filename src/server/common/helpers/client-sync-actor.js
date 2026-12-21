/**
 * Tells Client Sync which signed-in user it's acting for, so its audit events
 * (DWTSPI-540) name the user rather than this service. Client Sync believes
 * the header only from this service, which it knows from the STS token.
 */

/** The header Client Sync reads the user from */
export const ACTOR_HEADER = 'x-dwt-actor'

// Client Sync ignores the whole header if a field is longer than it allows,
// so fields are cut to fit rather than lose the user
const MAX_NAME_LENGTH = 256
const MAX_ROLE_LENGTH = 128
const MAX_ROLES = 20
const MAX_USER_AGENT_LENGTH = 1024

/**
 * @typedef {object} ClientSyncActor - The signed-in user, as Client Sync wants it
 * @property {string} id - Their Entra username
 * @property {string} name - Their display name
 * @property {string[]} roles - Their app roles
 * @property {string | null} userAgent - Their browser
 */

/**
 * @param {import('@hapi/hapi').Request} request - The request
 * @returns {ClientSyncActor | undefined} The signed-in user, or undefined
 * when no one is signed in
 */
export function clientSyncActor(request) {
  const { username, name, roles } = request.auth?.credentials ?? {}

  if (!username) {
    return undefined
  }

  return {
    id: String(username).slice(0, MAX_NAME_LENGTH),
    name: String(name ?? '').slice(0, MAX_NAME_LENGTH),
    roles: (Array.isArray(roles) ? roles : [])
      .slice(0, MAX_ROLES)
      .map((role) => String(role).slice(0, MAX_ROLE_LENGTH)),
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
