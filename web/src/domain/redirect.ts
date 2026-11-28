// Where to send someone after they log in.

// Only a page on THIS site is acceptable. A "next" taken from the address bar
// is attacker-controlled, so //evil.example.com, https://..., and javascript:
// links must never be followed after a login.
export function safeNext(next: string | null): string {
  if (!next || !next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\')) return '/'
  return next
}

// The login page address that remembers where you were headed.
export function loginUrl(pathname: string, search: string): string {
  const wanted = pathname + search
  return wanted === '/' ? '/login' : `/login?next=${encodeURIComponent(wanted)}`
}
