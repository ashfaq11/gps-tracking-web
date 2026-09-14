/// <reference types="@cloudflare/workers-types" />

/**
 * The deployed site: static assets, plus everything under /api forwarded to
 * the API server.
 *
 * On Vercel the forwarding is three lines of vercel.json -- a rewrite from
 * /api/:path* to the API's own URL. Cloudflare has no equivalent for an
 * external origin in either of its static-file mechanisms, so the same job
 * has to be actual code, and this is it.
 *
 * Why proxy at all rather than let the browser call the API directly: the
 * site is served over HTTPS and the API answers plain HTTP, so a direct
 * call is mixed content and the browser blocks it outright. Going through
 * the same origin also means no CORS configuration on the API, and no API
 * address baked into the bundle. Same reasoning as the Vercel rewrite.
 *
 * Only /api/* reaches this Worker, by `run_worker_first` in the Wrangler
 * config. Everything else is served straight from the uploaded assets
 * without running any of this -- including the client-side routes, which
 * `not_found_handling = "single-page-application"` answers with index.html.
 */

interface Env {
  /** The uploaded static assets, bound by the `assets` config. */
  ASSETS: Fetcher;

  /**
   * Where the API actually lives, origin only (scheme, host, port).
   *
   * Set it in the Worker's environment variables to move the API -- to a
   * hostname, to TLS, or to a Cloudflare Tunnel -- without touching this
   * code. Must be a hostname, not an IP: see DEFAULT_API_ORIGIN below for
   * why, and the guard in fetch() that says so out loud if it is not.
   */
  API_ORIGIN?: string;
}

/**
 * Note the hostname where you would expect the API's bare IP.
 *
 * A Worker cannot fetch an IP address. Cloudflare's edge refuses the
 * subrequest with its own 403 and `error code: 1003`, "Direct IP access not
 * allowed" -- which the browser sees as a 403 on the API call, with nothing
 * to connect it to a DNS rule. Subrequests must name a host.
 *
 * sslip.io is a public wildcard resolver: it answers `<ip>.sslip.io` with
 * that same IP and nothing else. It is DNS only -- no traffic passes
 * through it -- so this is the smallest possible shim to satisfy the
 * hostname requirement without owning a domain.
 *
 * It is still a third party in the resolution path, and this is still plain
 * HTTP over the public internet. Both go away by setting API_ORIGIN to a
 * real hostname, which a Cloudflare Tunnel gives you along with TLS and a
 * closed port -- see the README.
 */
const DEFAULT_API_ORIGIN = 'http://13.205.155.148.sslip.io:8000';

/** An IPv4 literal, or anything in brackets, which is how a URL writes IPv6. */
const IP_LITERAL = /^(\d{1,3}(\.\d{1,3}){3}|\[.*\])$/;

export default {
  async fetch(request, env) {
    const incoming = new URL(request.url);

    // Defensive: `run_worker_first` should mean this only ever sees /api,
    // but if that config is ever loosened, hand anything else to the assets
    // rather than proxying the whole site to the API.
    if (!incoming.pathname.startsWith('/api/')) {
      return env.ASSETS.fetch(request);
    }

    const origin = env.API_ORIGIN?.trim() || DEFAULT_API_ORIGIN;

    // Caught here rather than left to Cloudflare, which answers a
    // subrequest to an IP with a bare "error code: 1003" that arrives at
    // the browser looking like the API rejected the request. Say what is
    // actually wrong instead.
    if (IP_LITERAL.test(new URL(origin).hostname)) {
      return new Response(
        `API_ORIGIN is set to an IP address (${origin}). Cloudflare Workers ` +
          'cannot make a subrequest to an IP -- it must be a hostname. Point ' +
          'API_ORIGIN at a DNS name for the API.',
        { status: 502, headers: { 'Content-Type': 'text/plain; charset=utf-8' } },
      );
    }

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
  },
} satisfies ExportedHandler<Env>;
