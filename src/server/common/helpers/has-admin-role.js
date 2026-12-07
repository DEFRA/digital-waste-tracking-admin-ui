import { roles } from '#/server/common/constants/roles.js'

/**
 * @param {import('@hapi/hapi').Request} [request] - The request, if there is one
 * @returns {boolean} Whether they're signed in with the admin role
 */
export function hasAdminRole(request) {
  return request?.auth?.credentials?.scope?.includes(roles.admin) === true
}
