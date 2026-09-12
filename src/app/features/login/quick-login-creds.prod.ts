/**
 * Production swap-in for quick-login-creds.ts (see that file) -- no
 * credentials exist to ship, so none are compiled into this build at all.
 */
export const QUICK_LOGIN: Readonly<Record<'admin' | 'user', { username: string; password: string }>> | null =
  null;
