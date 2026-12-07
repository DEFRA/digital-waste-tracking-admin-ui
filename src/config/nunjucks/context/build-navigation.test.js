import { buildNavigation } from './build-navigation.js'

// Signed in with the admin role, unless given other credentials
function mockRequest(options) {
  return { auth: { credentials: { scope: ['Admin'] } }, ...options }
}

describe('#buildNavigation', () => {
  test('Should provide expected navigation details', () => {
    expect(
      buildNavigation(mockRequest({ path: '/non-existent-path' }))
    ).toEqual([
      {
        current: false,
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
    ])
  })

  test('Should provide expected highlighted navigation details', () => {
    expect(buildNavigation(mockRequest({ path: '/' }))).toEqual([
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
    ])
  })

  test.each([
    ['/software-providers', true],
    ['/software-providers/create', true],
    ['/software-providers/credentials/an-id', true],
    ['/software-providers-elsewhere', false]
  ])('Should highlight Software providers for %s: %s', (path, current) => {
    const softwareProviders = buildNavigation(mockRequest({ path })).find(
      ({ text }) => text === 'Software providers'
    )

    expect(softwareProviders.current).toBe(current)
  })

  test.each([
    ['other roles', { scope: ['other'] }],
    ['no roles', { scope: [] }],
    ['no scope at all', {}]
  ])(
    'Should only link to the home page for someone with %s',
    (_, credentials) => {
      expect(
        buildNavigation(mockRequest({ path: '/', auth: { credentials } }))
      ).toEqual([{ current: true, text: 'DWT admin portal', href: '/' }])
    }
  )

  test('Should only link to the home page with no request', () => {
    expect(buildNavigation()).toEqual([
      { current: false, text: 'DWT admin portal', href: '/' }
    ])
  })
})
