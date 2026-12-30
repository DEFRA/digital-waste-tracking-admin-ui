import { renderTemplate } from '#/test-helpers/component-helpers.js'

describe('Page Layout', () => {
  describe('Page title', () => {
    test('Should name the page, the environment and the service', () => {
      const $page = renderTemplate('layouts/page.njk', {
        pageTitle: 'Software providers',
        environmentName: 'Production',
        serviceName: 'DWT admin portal',
        getAssetPath: () => 'assets'
      })

      expect($page('title').text().trim()).toEqual(
        'Software providers - Production - DWT admin portal'
      )
    })
  })

  describe('Header environment tag', () => {
    test('Should have the red tag for Local environment', () => {
      const $page = renderTemplate('layouts/page.njk', {
        environmentName: 'Local',
        getAssetPath: () => 'assets'
      })

      const $tag = $page('.defra-header__environment strong')

      expect($tag.attr('class').trim()).toEqual('govuk-tag govuk-tag--red')
      expect($tag.text().trim()).toEqual('Local')
    })

    test('Should have the teal tag for External test environment', () => {
      const $page = renderTemplate('layouts/page.njk', {
        environmentName: 'External test',
        getAssetPath: () => 'assets'
      })

      expect(
        $page('.defra-header__environment strong').attr('class').trim()
      ).toContain('govuk-tag--teal')
    })

    test('Should have the purple tag for Production environment', () => {
      const $page = renderTemplate('layouts/page.njk', {
        environmentName: 'Production',
        getAssetPath: () => 'assets'
      })

      expect(
        $page('.defra-header__environment strong').attr('class').trim()
      ).toContain('govuk-tag--purple')
    })

    test('Should have no tag class for unknown environment', () => {
      const $page = renderTemplate('layouts/page.njk', {
        environmentName: 'Dev',
        getAssetPath: () => 'assets'
      })

      expect(
        $page('.defra-header__environment strong').attr('class').trim()
      ).toBe('govuk-tag')
    })

    test('Should take its text and its colour from the same environment name', () => {
      const $page = renderTemplate('layouts/page.njk', {
        // A page that names another environment, as the Software provider page
        // does, must not take its tag colour from it
        environment: 'local',
        environmentName: 'External test',
        getAssetPath: () => 'assets'
      })

      const $tag = $page('.defra-header__environment strong')

      expect($tag.text().trim()).toEqual('External test')
      expect($tag.attr('class').trim()).toEqual('govuk-tag govuk-tag--teal')
    })
  })

  describe('Signed in user', () => {
    test('Should show who is signed in, at the end of the navigation bar', () => {
      const $page = renderTemplate('layouts/page.njk', {
        signedInUserName: 'Jo Bloggs',
        getAssetPath: () => 'assets'
      })

      const $user = $page(
        '.govuk-service-navigation__list > li.app-signed-in-user'
      )

      expect($user.text().replace(/\s+/g, ' ').trim()).toBe(
        'Signed in as Jo Bloggs'
      )
    })

    test('Should have a sign out button after it, posting the crumb', () => {
      const $page = renderTemplate('layouts/page.njk', {
        signedInUserName: 'Jo Bloggs',
        signOutPath: '/sign-out',
        csrf_token: 'a-crumb',
        getAssetPath: () => 'assets'
      })

      const $form = $page(
        '.govuk-service-navigation__list > li.app-sign-out:last-child form'
      )

      expect($form.attr('method')).toBe('post')
      expect($form.attr('action')).toBe('/sign-out')
      expect($form.find('input[name="csrf_token"]').attr('value')).toBe(
        'a-crumb'
      )
      expect($form.find('button').text().trim()).toBe('Sign out')
    })

    test('Should escape the name', () => {
      const $page = renderTemplate('layouts/page.njk', {
        signedInUserName: '<script>alert(1)</script>',
        getAssetPath: () => 'assets'
      })

      expect($page('.app-signed-in-user script')).toHaveLength(0)
      expect($page('.app-signed-in-user strong').text()).toBe(
        '<script>alert(1)</script>'
      )
    })

    test('Should show no one when no one is signed in', () => {
      const $page = renderTemplate('layouts/page.njk', {
        getAssetPath: () => 'assets'
      })

      expect($page('.govuk-service-navigation')).toHaveLength(1)
      expect($page('.app-signed-in-user')).toHaveLength(0)
      expect($page('.app-sign-out')).toHaveLength(0)
    })

    test('Should show no one on signed out pages', () => {
      const $page = renderTemplate('layouts/page.njk', {
        signedOut: true,
        signedInUserName: 'Jo Bloggs',
        getAssetPath: () => 'assets'
      })

      expect($page('.app-signed-in-user')).toHaveLength(0)
      expect($page('.app-sign-out')).toHaveLength(0)
    })
  })
})
