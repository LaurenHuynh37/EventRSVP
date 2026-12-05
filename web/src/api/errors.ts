// Every failure a screen can meet, as one type with a stable `code`.
//   the server's own codes:  BAD_REQUEST, UNAUTHORIZED, PERMISSION_DENIED,
//                            NOT_FOUND, METHOD_NOT_ALLOWED, SERVER_MISCONFIGURED,
//                            DATABASE_UNAVAILABLE (503), INTERNAL_ERROR (500)
//   ours:                    NETWORK (couldn't reach the server at all),
//                            SERVER_ERROR (it answered, but not with our JSON)

export class ApiError extends Error {
  code: string
  status: number

  constructor(code: string, message: string, status: number) {
    super(message)
    this.name = 'ApiError'
    this.code = code
    this.status = status
  }
}

export const GENERIC_ERROR = 'Something went wrong on our side. Try again in a moment.'

// What to tell the person. Says what happened and what to do, without
// apologising, and never shows a raw server message that might be a stack trace.
export function describeError(error: unknown): string {
  if (!(error instanceof ApiError)) return GENERIC_ERROR
  switch (error.code) {
    case 'NETWORK':
      return "Can't reach the server. Check your connection and try again."
    case 'NOT_FOUND':
      // Hidden and missing look identical on purpose; the message must not tell them apart.
      return "This page doesn't exist, or you don't have access to it."
    case 'UNAUTHORIZED':
    case 'PERMISSION_DENIED':
    case 'BAD_REQUEST':
      return error.message
    default:
      return GENERIC_ERROR
  }
}
