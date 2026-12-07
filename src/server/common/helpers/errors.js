import { statusCodes } from '../constants/status-codes.js'
import { config } from '#/config/config.js'

/**
 * The message for a status code, as the page says it.
 * @param {number} statusCode - The HTTP status code
 * @returns {string} The message
 */
function statusCodeMessage(statusCode) {
  switch (statusCode) {
    case statusCodes.notFound:
      return 'Page not found'
    case statusCodes.forbidden:
      return 'Forbidden'
    case statusCodes.unauthorized:
      return 'Unauthorized'
    case statusCodes.badRequest:
      return 'Bad Request'
    default:
      return 'Something went wrong'
  }
}

/**
 * Shows an error page for a Boom response, such as one hapi makes, and carries
 * on for any other response.
 * @param {import('@hapi/hapi').Request} request - The request
 * @param {import('@hapi/hapi').ResponseToolkit} h - The response toolkit
 * @returns {import('@hapi/hapi').ResponseObject} The error page, or h.continue
 */
export function catchAll(request, h) {
  const { response } = request

  if (!('isBoom' in response)) {
    return h.continue
  }

  const statusCode = response.output.statusCode

  // Signed in, but without the role the page needs (see server.js)
  if (
    statusCode === statusCodes.forbidden &&
    response.message === 'Insufficient scope'
  ) {
    // The user, as the request logger only adds them once roles have passed
    const user = request.auth.credentials?.username
    request.logger.info(
      { user: { id: user, name: user } },
      `Does not have the role for ${request.path}`
    )
    return h
      .view('error/no-access', {
        pageTitle: 'You do not have access to this service',
        accessEmail: config.get('accessEmail'),
        // As signed out: no navigation, and a green line under the header
        signedOut: true
      })
      .code(statusCode)
  }

  const errorMessage = statusCodeMessage(statusCode)

  if (statusCode >= statusCodes.internalServerError) {
    request.logger.error(response?.stack)
  }

  return h
    .view('error/index', {
      pageTitle: errorMessage,
      heading: statusCode,
      message: errorMessage
    })
    .code(statusCode)
}
