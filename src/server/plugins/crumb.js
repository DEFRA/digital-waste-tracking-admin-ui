import Crumb from '@hapi/crumb'

import { config } from '#/config/config.js'

/**
 * Anti-CSRF tokens. Every POST must send the crumb from its cookie back in
 * its payload, which forms do with a hidden `crumb` field
 */
export const crumb = {
  plugin: Crumb,
  options: {
    cookieOptions: {
      isSecure: config.get('session.cookie.secure'),
      isHttpOnly: true,
      isSameSite: 'Strict',
      path: '/'
    }
  }
}
