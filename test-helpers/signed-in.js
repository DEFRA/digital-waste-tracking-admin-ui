import { entraStrategy } from '#/server/plugins/entra-id.js'
import { roles as appRoles } from '#/server/common/constants/roles.js'

/**
 * Signs a request in, for server.inject, as Entra ID would have.
 * @param {string} [username] - The user to sign in as
 * @param {string[]} [roles] - Their app roles, the admin role unless given
 * @returns {{strategy: string, credentials: {id: string, username: string, name: string, roles: string[], scope: string[]}}}
 * What to give server.inject as `auth`
 */
export const signedInAs = (username = 'test1', roles = [appRoles.admin]) => ({
  strategy: entraStrategy,
  credentials: {
    id: `${username}-id`,
    username,
    name: username,
    roles,
    scope: roles
  }
})
