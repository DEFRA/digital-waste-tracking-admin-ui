import { vi } from 'vitest'

const mockReadFileSync = vi.fn()
const mockLoggerError = vi.fn()
const mockEnvironmentName = vi.fn()

vi.mock('node:fs', async () => {
  const nodeFs = await import('node:fs')

  return {
    ...nodeFs,
    readFileSync: () => mockReadFileSync()
  }
})
vi.mock('../../../server/common/helpers/logging/logger.js', () => ({
  createLogger: () => ({ error: (...args) => mockLoggerError(...args) })
}))
vi.mock(import('#/config/config.js'), async (importOriginal) => {
  const originalModule = await importOriginal()
  return {
    config: {
      get(key) {
        if (key === 'isProduction') return true
        return originalModule.config.get(key)
      }
    }
  }
})
vi.mock('../../../server/common/helpers/environment.js', () => ({
  environmentName: mockEnvironmentName
}))

describe('context and cache', () => {
  beforeEach(() => {
    mockReadFileSync.mockReset()
    mockLoggerError.mockReset()
    mockEnvironmentName.mockReset()
    vi.resetModules()
    mockEnvironmentName.mockReturnValue('ENVIRONMENT_NAME')
  })

  describe('#context', () => {
    const mockRequest = { path: '/' }

    describe('When Vite manifest file read succeeds', () => {
      let contextImport
      let contextResult

      beforeAll(async () => {
        contextImport = await import('./context.js')
      })

      beforeEach(() => {
        // Return JSON string
        mockReadFileSync.mockReturnValue(`{
        "application.js": { "file": "assets/application-abc123.js" },
        "stylesheets/application.scss": { "file": "assets/application-def456.css" },
        "src/client/images/defra-logo.svg": { "file": "assets/defra-logo-xyz789.svg" },
        "src/client/images/favicon.ico": { "file": "assets/favicon-ghi012.ico" },
        "src/client/images/favicon.svg": { "file": "assets/favicon-jkl345.svg" }
      }`)

        contextResult = contextImport.context(mockRequest)
      })

      test('Should provide expected context', () => {
        expect(contextResult).toEqual({
          assetPath: '/public/assets',
          breadcrumbs: [],
          getAssetPath: expect.any(Function),
          environment: 'ENVIRONMENT_NAME',
          environmentName: 'ENVIRONMENT_NAME',
          navigation: [
            {
              current: true,
              text: 'DWT admin portal',
              href: '/'
            },
            {
              current: false,
              href: '/software-providers',
              text: 'Software providers'
            },
            {
              current: false,
              href: '/reporting/waste-organisations',
              text: 'Waste organisations'
            }
          ],
          serviceName: 'DWT admin portal',
          serviceUrl: '/',
          signOutPath: '/sign-out'
        })
      })

      describe('With valid asset path', () => {
        test('Should provide expected asset path', () => {
          expect(contextResult.getAssetPath('application.js')).toBe(
            '/public/assets/application-abc123.js'
          )
        })
      })

      describe('With app image assets', () => {
        test('Should resolve logo and favicon paths from Vite manifest', () => {
          expect(
            contextResult.getAssetPath('src/client/images/defra-logo.svg')
          ).toBe('/public/assets/defra-logo-xyz789.svg')
          expect(
            contextResult.getAssetPath('src/client/images/favicon.ico')
          ).toBe('/public/assets/favicon-ghi012.ico')
          expect(
            contextResult.getAssetPath('src/client/images/favicon.svg')
          ).toBe('/public/assets/favicon-jkl345.svg')
        })
      })

      describe('With invalid asset path', () => {
        test('Should provide expected asset', () => {
          expect(contextResult.getAssetPath('an-image.png')).toBe(
            '/public/an-image.png'
          )
        })
      })
    })

    describe('When Vite manifest file read fails', () => {
      let contextImport

      beforeAll(async () => {
        contextImport = await import('./context.js')
      })

      beforeEach(() => {
        mockReadFileSync.mockReturnValue(new Error('File not found'))

        contextImport.context(mockRequest)
      })

      test('Should log that the Vite Manifest file is not available', () => {
        expect(mockLoggerError).toHaveBeenCalledWith(
          'Vite manifest.json not found'
        )
      })
    })
  })

  describe('#context cache', () => {
    const mockRequest = { path: '/' }
    let contextResult

    describe('Vite manifest file cache', () => {
      let contextImport

      beforeAll(async () => {
        contextImport = await import('./context.js')
      })

      beforeEach(() => {
        // Return JSON string
        mockReadFileSync.mockReturnValue(`{
        "application.js": { "file": "assets/application-abc123.js" },
        "stylesheets/application.scss": { "file": "assets/application-def456.css" }
      }`)

        contextResult = contextImport.context(mockRequest)
      })

      test('Should read file', () => {
        expect(mockReadFileSync).toHaveBeenCalled()
      })

      test('Should use cache', () => {
        expect(mockReadFileSync).not.toHaveBeenCalled()
      })

      test('Should provide expected context', () => {
        expect(contextResult).toEqual({
          assetPath: '/public/assets',
          breadcrumbs: [],
          getAssetPath: expect.any(Function),
          environment: 'ENVIRONMENT_NAME',
          environmentName: 'ENVIRONMENT_NAME',
          navigation: [
            {
              current: true,
              text: 'DWT admin portal',
              href: '/'
            },
            {
              current: false,
              href: '/software-providers',
              text: 'Software providers'
            },
            {
              current: false,
              href: '/reporting/waste-organisations',
              text: 'Waste organisations'
            }
          ],
          serviceName: 'DWT admin portal',
          serviceUrl: '/',
          signOutPath: '/sign-out'
        })
      })
    })
  })

  describe('#context signed in user', () => {
    let context

    beforeAll(async () => {
      ;({ context } = await import('./context.js'))
    })

    const withCredentials = (credentials) => ({
      path: '/',
      auth: { credentials }
    })

    test("Should give the signed in user's name", () => {
      expect(
        context(
          withCredentials({ name: 'Jo Bloggs', username: 'jo@example.com' })
        ).signedInUserName
      ).toBe('Jo Bloggs')
    })

    test('Should give their username when Entra ID sent no name', () => {
      expect(
        context(withCredentials({ username: 'jo@example.com' }))
          .signedInUserName
      ).toBe('jo@example.com')
    })

    test('Should give no name when no one is signed in', () => {
      expect(
        context({ path: '/', auth: { credentials: null } }).signedInUserName
      ).toBeUndefined()
      expect(context().signedInUserName).toBeUndefined()
    })
  })
})
