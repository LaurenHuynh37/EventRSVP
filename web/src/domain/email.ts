// Deliberately loose: something@something.tld. The server checks too; real
// proof an address works is the invite actually arriving.
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/

export function isValidEmail(email: string): boolean {
  return EMAIL.test(email.trim())
}
