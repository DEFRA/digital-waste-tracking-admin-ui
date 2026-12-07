import { crumbFieldName } from '#/server/common/constants/crumb.js'

const testCrumb = 'test-crumb'

/**
 * Adds a valid anti-CSRF crumb to a server.inject POST: the crumb cookie, and
 * the same crumb in the payload.
 * @param {object} options - server.inject options
 * @returns {object} The options, with the crumb
 */
export function withCrumb(options) {
  const cookie = [options.headers?.cookie, `${crumbFieldName}=${testCrumb}`]
    .filter(Boolean)
    .join('; ')

  return {
    ...options,
    headers: { ...options.headers, cookie },
    payload: { ...options.payload, [crumbFieldName]: testCrumb }
  }
}
