'use strict';

// Diagnostic only: public GET requests, strict TLS, no credentials or writes.
// Never logs response bodies, raw headers, server versions, IPs or raw errors.
const https = require('node:https');

const ORIGIN = 'https://facturations.bolon.ca';
const SERVICE = 'takatak-wave';
const PATHS = Object.freeze(['/health', '/ready']);
const MAX_BODY = 8192;
const TIMEOUT_MS = 10000;
const FULL_SHA = /^[0-9a-f]{40}$/;

function isFullSha(value) {
  return typeof value === 'string' && FULL_SHA.test(value);
}

function classifyServerFamily(value) {
  if (typeof value !== 'string') return 'unknown';
  const header = value.toLowerCase();
  const families = [
    ['cloudflare', /\bcloudflare\b/],
    ['nginx', /\bnginx\b/],
    ['openresty', /\bopenresty\b/],
    ['traefik', /\btraefik\b/],
    ['envoy', /\benvoy\b/],
    ['caddy', /\bcaddy\b/],
    ['apache', /\bapache\b/],
    ['haproxy', /\bhaproxy\b/],
  ];
  return families.find(([, pattern]) => pattern.test(header))?.[0] ?? 'unknown';
}

function classifyContentType(value) {
  if (typeof value !== 'string') return 'missing';
  const type = value.split(';', 1)[0].trim().toLowerCase();
  if (type === 'application/json' || type.endsWith('+json')) return 'json';
  if (type === 'text/html' || type === 'application/xhtml+xml') return 'html';
  if (type.startsWith('text/')) return 'text';
  return 'other';
}

function parseJson(body) {
  if (!Buffer.isBuffer(body)) return null;
  try {
    const value = JSON.parse(body.toString('utf8'));
    return value && typeof value === 'object' && !Array.isArray(value) ? value : null;
  } catch {
    return null;
  }
}

function classifyBody(body, contentType, status) {
  const text = Buffer.isBuffer(body) ? body.toString('utf8').slice(0, MAX_BODY) : '';
  const lower = text.toLowerCase();

  if (!text.trim()) return status === 503 ? 'EMPTY_503' : 'EMPTY_BODY';
  if (/no healthy upstream/.test(lower)) return 'NO_HEALTHY_UPSTREAM';
  if (/upstream connect error|upstream reset|connection refused|reset before headers/.test(lower)) {
    return 'UPSTREAM_CONNECTION_ERROR';
  }
  if (/site not available/.test(lower)) return 'HOSTING_SITE_NOT_AVAILABLE';
  if (/no application is currently deployed/.test(lower)) return 'HOSTING_NO_ACTIVE_DEPLOYMENT';
  if (/application not found/.test(lower)) return 'HOSTING_APPLICATION_NOT_FOUND';
  if (/database (connection|unavailable|timeout|error)|postgres(?:ql)?[\s\S]{0,80}(connection|unavailable|timeout|refused)/.test(lower)) {
    return 'DATABASE_ERROR_TEXT';
  }

  const json = contentType === 'json' ? parseJson(body) : null;
  if (json) {
    if (json.service === SERVICE && json.ok === true) return 'APPLICATION_HEALTHY_JSON';
    if (json.service === SERVICE && json.ok === false) return 'APPLICATION_NOT_READY_JSON';
    if (json.service === SERVICE) return 'APPLICATION_JSON';
    return 'FOREIGN_OR_ERROR_JSON';
  }
  if (contentType === 'html' || /<!doctype\s+html|<html[\s>]/i.test(text)) return 'HTML_ERROR_PAGE';
  if (status === 503) return 'HTTP_503_UNCLASSIFIED';
  return 'TEXT_RESPONSE';
}

function summarizeResponse({ path, status, headers = {}, body, tlsAuthorized, certificate, expectedSha, now = Date.now() }) {
  const contentType = classifyContentType(headers['content-type']);
  const json = contentType === 'json' ? parseJson(body) : null;
  const expected = isFullSha(expectedSha) ? expectedSha : null;
  const build = json?.service === SERVICE && isFullSha(json.build) ? json.build : 'unknown';
  const expiresAt = Date.parse(certificate?.valid_to ?? '');
  const hasExpiry = Number.isFinite(expiresAt);
  return Object.freeze({
    path,
    httpStatus: Number.isInteger(status) ? status : null,
    tlsAuthorized: tlsAuthorized === true,
    tlsCertificateValid: tlsAuthorized === true && hasExpiry && expiresAt > now + 24 * 60 * 60 * 1000,
    certificateExpires: hasExpiry ? new Date(expiresAt).toISOString() : null,
    serverFamily: classifyServerFamily(headers.server),
    viaPresent: typeof headers.via === 'string' && headers.via.length > 0,
    retryAfterPresent: typeof headers['retry-after'] === 'string',
    locationPresent: typeof headers.location === 'string' && headers.location.length > 0,
    contentType,
    bodyClass: classifyBody(body, contentType, status),
    service: json?.service === SERVICE ? SERVICE : 'unknown',
    ok: json?.service === SERVICE && typeof json.ok === 'boolean' ? json.ok : null,
    build,
    releaseMatchesExpectedSha: expected && build !== 'unknown' ? build === expected : null,
  });
}

function safeNetworkErrorCode(error) {
  const value = error && typeof error.code === 'string' ? error.code : '';
  return /^[A-Z0-9_]{2,50}$/.test(value) ? value : 'NETWORK_ERROR';
}

function probeRoute(path, expectedSha, { requestImpl = https.request, deadlineMs = TIMEOUT_MS } = {}) {
  if (!PATHS.includes(path)) return Promise.resolve({ path: 'not-allowed', errorCode: 'PATH_NOT_ALLOWED' });
  return new Promise(resolve => {
    let settled = false;
    const started = performance.now();
    const elapsed = () => Math.round(performance.now() - started);
    const timingMs = { lookup: null, tcp: null, tls: null, headers: null };
    let waitingFor = 'socket';
    const finish = result => {
      if (settled) return;
      settled = true;
      clearTimeout(deadline);
      resolve({ ...result, waitingFor: result.errorCode ? waitingFor : null,
        timingMs: { ...timingMs, total: elapsed() } });
    };
    let request;
    const timeout = () => {
      if (settled) return;
      finish({ path, errorCode: 'REQUEST_TIMEOUT' });
      request.destroy();
    };
    // A socket idle timeout alone does not bound name resolution or the handshake.
    const deadline = setTimeout(timeout, deadlineMs);
    try {
      request = requestImpl(new URL(path, ORIGIN), {
        method: 'GET',
        rejectUnauthorized: true,
        agent: false,
        timeout: TIMEOUT_MS,
        headers: { Accept: 'application/json', 'Cache-Control': 'no-store' },
      }, response => {
        timingMs.headers = elapsed();
        waitingFor = 'body';
        const chunks = [];
        let size = 0;
        const tlsAuthorized = response.socket?.authorized === true;
        const certificate = response.socket?.getPeerCertificate?.();
        const headers = response.headers ?? {};
        response.on('data', chunk => {
          size += chunk.length;
          if (size > MAX_BODY) {
            finish({ path, errorCode: 'RESPONSE_TOO_LARGE', tlsAuthorized });
            response.destroy();
            return;
          }
          chunks.push(chunk);
        });
        response.on('aborted', () => finish({ path, errorCode: 'RESPONSE_ABORTED', tlsAuthorized }));
        response.on('error', () => finish({ path, errorCode: 'RESPONSE_ERROR', tlsAuthorized }));
        response.on('end', () => finish(summarizeResponse({
          path,
          status: response.statusCode,
          headers,
          body: Buffer.concat(chunks),
          tlsAuthorized,
          certificate,
          expectedSha,
        })));
      });
    } catch {
      finish({ path, errorCode: 'REQUEST_INIT_FAILED' });
      return;
    }
    request.once('socket', socket => {
      waitingFor = 'lookup';
      socket.on('lookup', error => {
        if (!error && timingMs.lookup === null) {
          timingMs.lookup = elapsed();
          waitingFor = 'tcp';
        }
      });
      socket.once('connect', () => {
        timingMs.tcp = elapsed();
        waitingFor = 'tls';
      });
      socket.once('secureConnect', () => {
        timingMs.tls = elapsed();
        waitingFor = 'headers';
      });
    });
    request.on('timeout', timeout);
    request.on('error', error => finish({ path, errorCode: safeNetworkErrorCode(error) }));
    request.end();
  });
}

async function run(options = {}) {
  const expectedSha = isFullSha(options.expectedSha ?? process.env.FACTURATIONS_EXPECTED_SHA)
    ? (options.expectedSha ?? process.env.FACTURATIONS_EXPECTED_SHA) : null;
  const checkedAt = new Date().toISOString();
  const routes = [];
  // Always collect both routes; one failure must not hide the other.
  for (const path of PATHS) routes.push(await probeRoute(path, expectedSha));
  const summary = {
    checkedAt,
    origin: ORIGIN,
    expectedMainSha: expectedSha ?? 'not-configured',
    diagnosticOnly: true,
    liveCertified: false,
    routes,
    note: 'GET-only route fingerprint. This run never certifies LIVE; full SHA, migration ledger, database privileges, backup/restore and authenticated journeys require separate evidence.',
  };
  return summary;
}

if (require.main === module) {
  run().then(result => {
    process.stdout.write('PUBLIC_PRODUCTION_ROUTE_DIAGNOSTIC=' + JSON.stringify(result) + '\n');
  }).catch(() => {
    process.stdout.write('PUBLIC_PRODUCTION_ROUTE_DIAGNOSTIC_ERROR=DIAGNOSTIC_FAILED\n');
    process.exitCode = 1;
  });
}

module.exports = {
  ORIGIN,
  SERVICE,
  PATHS,
  isFullSha,
  classifyServerFamily,
  classifyContentType,
  classifyBody,
  summarizeResponse,
  safeNetworkErrorCode,
  probeRoute,
  run,
};
