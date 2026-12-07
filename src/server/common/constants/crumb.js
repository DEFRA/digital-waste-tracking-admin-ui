/**
 * Name of the anti-CSRF field, and of the cookie that `@hapi/crumb` stores it
 * in. `csrf_token` is one ZAP recognises by name, so its "Absence of Anti-CSRF
 * Tokens" rule (10202) sees our forms as protected. Renaming it here would
 * reintroduce that false positive unless ZAP is told about the new name.
 */
export const crumbFieldName = 'csrf_token'
