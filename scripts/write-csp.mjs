#!/usr/bin/env node
/**
 * Writes the site's script Content-Security-Policy into the built _headers.
 *
 * Runs after `ng build` (npm's `postbuild`). index.html carries two inline
 * scripts -- the theme bootstrap in src/index.html, and the stylesheet
 * media switch the build itself adds -- so a policy has to name each by
 * hash. Hashing the built file here, rather than pasting hashes into
 * public/_headers, means editing either script can never silently break
 * the site: the hash always matches what is actually served.
 *
 * Scripts only, on purpose. img-src/connect-src are left open because the
 * basemap provider is configurable (see public/_headers); script-src is the
 * part that stops injected code from running.
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const DIR = 'dist/web/browser';
const html = readFileSync(`${DIR}/index.html`, 'utf8');

if (/\son[a-z]+=["']/i.test(html)) {
  throw new Error('index.html has an inline event handler (onload=...); the CSP would block it.');
}

const hashes = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)].map(
  ([, body]) => `'sha256-${createHash('sha256').update(body, 'utf8').digest('base64')}'`,
);

const policy = [
  "frame-ancestors 'none'",
  `script-src 'self' ${hashes.join(' ')}`.trim(),
  // MapLibre's worker is a same-origin file; blob: covers its fallback.
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

const PLACEHOLDER = "Content-Security-Policy: frame-ancestors 'none'";
const headers = readFileSync(`${DIR}/_headers`, 'utf8');
if (!headers.includes(PLACEHOLDER)) {
  throw new Error(`_headers no longer contains "${PLACEHOLDER}"; update scripts/write-csp.mjs.`);
}
writeFileSync(`${DIR}/_headers`, headers.replace(PLACEHOLDER, `Content-Security-Policy: ${policy}`));
console.log(`CSP written: ${hashes.length} inline script hash(es).`);
