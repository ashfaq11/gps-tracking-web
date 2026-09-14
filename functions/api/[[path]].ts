/// <reference types="@cloudflare/workers-types" />

/**
 * Everything under /api, forwarded to the API server.
 *
 * On Vercel this is three lines of vercel.json -- a rewrite from
 * /api/:path* to the API's own URL. Cloudflare Pages cannot express that:
 * its _redirects file proxies only within the site itself ("you cannot
 * proxy external domains"), so the same job has to be actual code. This
 * file is that code, and it is the only reason the Pages deployment needs
 * Functions at all.
 *
 * Why proxy rather than let the browser call the API directly: the site is
 * served over HTTPS and the API answers plain HTTP, so a direct call is
 * mixed content and the browser blocks it outright. Going through the same
 * origin also means no CORS configuration on the API, and no API URL baked
 * into the bundle for anyone to read. This is the same reasoning as the
 * Vercel rewrite -- see vercel.json and the API's own deployment notes.
 *
 * Only paths under /api reach this, by _routes.json; everything else is
 * served straight from static assets without waking a Function.
 */

interface Env {
  /**
   * Where the API actually lives, origin only (scheme, host, port).
   *
   * Set it in the Pages project's environment variables to move the API --
   * to a hostname, to TLS, or to a Cloudflare Tunnel -- without touching
   * this code. The fallback is the address the Vercel deployment uses, so
   * a Pages project with nothing configured behaves the same as that one
   * rather than failing in a way nobody can explain.
   */
  API_ORIGIN?: string;
}

const DEFAULT_API_ORIGIN = 'http://13.205.155.148:8000';

export const onRequest: PagesFunction<Env> = async ({ request, env }) => {
  const incoming = new URL(request.url);
  const origin = env.API_ORIGIN?.trim() || DEFAULT_API_ORIGIN;

  // Path and query carried across as-is, against the API's own origin --
  // which is what supplies the port. The API mounts itself under /api/v1
  // too, so the incoming path needs no rewriting.
  const target = new URL(incoming.pathname + incoming.search, origin);

  // Carries the method, headers and body over untouched, Authorization
  // included: the API resolves the caller's token on every request, and
  // nothing here needs to understand it.
  const proxied = new Request(target, request);

  // The API is behind a proxy now and cannot see who asked. Standard
  // headers, so its logs and any absolute URL it builds stay truthful.
  proxied.headers.set('X-Forwarded-Host', incoming.host);
  proxied.headers.set('X-Forwarded-Proto', incoming.protocol.replace(':', ''));

  const response = await fetch(proxied);

  // The live map's WebSocket (/api/v1/ws/live) comes through here too, and
  // an upgrade is not an ordinary response: the socket arrives attached to
  // it and is lost if the response is copied or rebuilt. Hand that one
  // straight back, with the socket, rather than reading a body that a 101
  // does not have.
  if (response.webSocket) {
    return new Response(null, {
      status: 101,
      statusText: response.statusText,
      webSocket: response.webSocket,
    });
  }

  return response;
};
