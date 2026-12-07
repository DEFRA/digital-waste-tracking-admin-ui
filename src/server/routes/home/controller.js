import { hasAdminRole } from '#/server/common/helpers/has-admin-role.js'
import { accessEmail } from '#/server/common/constants/roles.js'

/**
 * The home page, which anyone signed in can see, with or without a role.
 */
export const homeController = {
  handler(request, h) {
    return h.view('home/index', {
      pageTitle: 'Home',
      heading: 'DWT admin portal',
      serviceName: 'DWT admin portal',
      hasAdminRole: hasAdminRole(request),
      accessEmail
    })
  }
}
