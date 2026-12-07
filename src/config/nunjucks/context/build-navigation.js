import { paths } from '#/server/common/constants/paths.js'
import { hasAdminRole } from '#/server/common/helpers/has-admin-role.js'

/**
 * The navigation links on every page, with the one for the page being
 * requested marked as current. Only the home page, for someone without the
 * admin role.
 * @param {import('@hapi/hapi').Request} [request] - The request, if there is one
 * @returns {{ text: string, href: string, current: boolean }[]} The links
 */
export function buildNavigation(request) {
  const home = {
    text: 'DWT admin portal',
    href: '/',
    current: request?.path === '/'
  }

  if (!hasAdminRole(request)) {
    return [home]
  }

  return [
    home,
    {
      text: 'Software providers',
      href: paths.softwareProviders,
      // Including the pages under it, such as creating credentials
      current:
        request?.path === paths.softwareProviders ||
        request?.path?.startsWith(`${paths.softwareProviders}/`) === true
    },
    {
      text: 'Waste organisations',
      href: '/reporting/waste-organisations',
      current: request?.path === '/reporting/waste-organisations'
    }
  ]
}
