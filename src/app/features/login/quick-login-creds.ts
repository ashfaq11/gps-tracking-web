/**
 * Dev/demo-only quick-login credentials -- this repo's own seeded accounts,
 * for skipping the form while testing locally.
 *
 * Swapped out entirely for a production build via angular.json's
 * fileReplacements (see quick-login-creds.prod.ts) -- the same mechanism
 * environment.ts/environment.prod.ts already use. That matters here in a
 * way a runtime `if (isDev)` check would not: esbuild cannot tree-shake a
 * string literal out of a function body just because a guard around its
 * call site is false at runtime (this is exactly how ADMIN_PASSWORD/
 * USER_PASSWORD/INGEST_API_KEY ended up shipping in the bundle before --
 * see the fix in scripts/generate-env.mjs). A file swapped out of the
 * module graph, by contrast, is never compiled into the production bundle
 * at all -- there is no string left to find.
 */
export const QUICK_LOGIN: Readonly<Record<'admin' | 'user', { username: string; password: string }>> | null = {
  admin: { username: 'admin', password: 'password' },
  user: { username: 'user', password: 'userpass123' },
};
