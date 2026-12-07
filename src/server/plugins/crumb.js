import Crumb from '@hapi/crumb'

import { config } from '#/config/config.js'
import { crumbFieldName } from '#/server/common/constants/crumb.js'

/**
 * Anti-CSRF tokens. Every POST must send the crumb from its cookie back in
 * its payload, which forms do with a hidden `csrf_token` field. The field is
 * named after a token ZAP recognises, so its scans do not report it missing
 */
export const crumb = {
  plugin: Crumb,
  options: {
    key: crumbFieldName,
    cookieOptions: {
      isSecure: config.get('session.cookie.secure'),
      isHttpOnly: true,
      isSameSite: 'Lax',
      path: '/'
    }
  }
}
