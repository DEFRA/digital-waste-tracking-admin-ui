import path from 'node:path'
import { readFileSync } from 'node:fs'

import { config } from '#/config/config.js'
import { buildNavigation } from './build-navigation.js'
import { createLogger } from '#/server/common/helpers/logging/logger.js'
import { environmentName } from '#/server/common/helpers/environment.js'

const logger = createLogger()
const assetPath = config.get('assetPath')
const manifestPath = path.join(
  config.get('root'),
  '.public/.vite/manifest.json'
)

let viteManifest

/**
 * Who's signed in, as shown in the header: their name from Entra ID, or their
 * username when Entra ID didn't send one
 * @param {import('@hapi/hapi').Request} [request] - The request, if there is one
 * @returns {string | undefined} Their name, or undefined when no one is signed in
 */
function signedInUserName(request) {
  const user = request?.auth?.credentials
  return user?.name || user?.username
}

/**
 * The variables every template can use, along with the asset path, which
 * points at the built files in production.
 * @param {import('@hapi/hapi').Request} [request] - The request, if there is one
 * @returns {object} The template context
 */
export function context(request) {
  if (config.get('isProduction') && !viteManifest) {
    try {
      viteManifest = JSON.parse(readFileSync(manifestPath, 'utf-8'))
    } catch (error) {
      logger.error(`Vite ${path.basename(manifestPath)} not found`)
    }
  }

  const environment = environmentName()

  return {
    assetPath: `${assetPath}/assets`,
    serviceName: config.get('serviceName'),
    serviceUrl: '/',
    breadcrumbs: [],
    navigation: buildNavigation(request),
    environment,
    environmentName: environment,
    signedInUserName: signedInUserName(request),
    getAssetPath(asset) {
      if (!config.get('isProduction')) {
        return `${assetPath}/${asset}`
      }

      const viteAssetPath = viteManifest?.[asset]?.file
      return `${assetPath}/${viteAssetPath ?? asset}`
    }
  }
}
