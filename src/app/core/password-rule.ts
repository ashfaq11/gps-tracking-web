/**
 * The password rule the API enforces wherever a password is set (accounts,
 * signup, changing one's own -- api/security.py `password_problem`): at
 * least MIN_PASSWORD_LENGTH characters, with an upper-case letter, a
 * lower-case letter, a digit and a symbol. Checked here first so a form can
 * say so before sending. Never applied at sign-in -- an older, weaker
 * password keeps working until it is next changed.
 */
export const MIN_PASSWORD_LENGTH = 8;

export function isStrongPassword(password: string): boolean {
  return (
    password.length >= MIN_PASSWORD_LENGTH &&
    /\p{Ll}/u.test(password) &&
    /\p{Lu}/u.test(password) &&
    /\p{Nd}/u.test(password) &&
    /[^\p{L}\p{N}\s]/u.test(password)
  );
}
