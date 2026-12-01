const oauthErrorMessages = new Map<string, string>([
  [
    'oauth_denied',
    '42 login was cancelled. You can try again when you are ready.',
  ],
  [
    'state_mismatch',
    'Your 42 login session expired or could not be verified. Please try again.',
  ],
  [
    'provider_error',
    '42 could not complete the login. Please try again later.',
  ],
  [
    'email_taken',
    'That 42 email is already used by a password account. Sign in with email and password.',
  ],
  [
    'email_missing',
    'Your 42 account does not provide a valid email address, so it cannot be used to sign in.',
  ],
  [
    'account_deleted',
    'This account has been deleted and cannot be used to sign in.',
  ],
])

export function getOAuthErrorMessage(search: string) {
  const errorCode = new URLSearchParams(search).get('error')

  if (!errorCode) {
    return ''
  }

  const message = oauthErrorMessages.get(errorCode)

  if (message) {
    return message
  }

  return 'We could not complete the 42 login. Please try again.'
}
