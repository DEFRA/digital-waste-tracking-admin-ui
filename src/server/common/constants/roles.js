// Who to email for access, for anyone without a role
export const accessEmail = 'wastetracking_developers@defra.gov.uk'

// App roles on the admin UI's app registration in Entra ID. Each is the role's
// value, which Entra ID sends in the token's roles claim
export const roles = {
  // Everything but the home page. Its display name is Administrator
  admin: 'Admin'
}
