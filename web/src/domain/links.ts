// The address a guest opens. It is a PAGE (/invite/<token>), not the API
// route (/api/invites/<token>), and the token is the guest's whole credential.

export function inviteUrl(token: string, origin: string = window.location.origin): string {
  return `${origin.replace(/\/$/, '')}/invite/${encodeURIComponent(token)}`
}
