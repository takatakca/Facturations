'use strict';

// Read-only public production evidence. No credentials, writes, migrations,
// customer data, payment calls or bypass of TLS certificate verification.
// A 200 on /health is insufficient: /ready must also confirm PostgreSQL.
const https = require('node:https');

const ORIGIN = 'https://facturations.bolon.ca';
const SERVICE = 'takatak-wave'; // Current public response identifier; NOT a Wave dependency.
const PATHS = Object.freeze(['/health', '/ready']);
const MAX_BODY = 8192;
const TIMEOUT_MS = 8000;

class ProductionProbeError extends Error {
  constructor(code) {
    super(code);
    this.code = code;
    this.name = 'ProductionProbeError';
  }
}

function checkedResult({ path, status, body, tlsAuthorized, certificate, now = Date.now() }) {
  if (!PATHS.includes(path)) throw new ProductionProbeError('PATH_NOT_ALLOWED');
  if (!tlsAuthorized) throw new ProductionProbeError('TLS_UNTRUSTED');
  const expiry = Date.parse(certificate?.valid_to ?? '');
  if (!Number.isFinite(expiry) || expiry <= now + 24 * 60 * 60 * 1000) {
    throw new ProductionProbeError('TLS_CERT_MISSING_OR_EXPIRING');
  }
  if (status !== 200) throw new ProductionProbeError('HTTP_' + String(status || 'UNKNOWN'));
  if (!Buffer.isBuffer(body) || body.length > MAX_BODY) throw new ProductionProbeError('INVALID_RESPONSE_SIZE');
  let json;
  try { json = JSON.parse(body.toString('utf8')); }
  catch { throw new ProductionProbeError('INVALID_JSON'); }
  if (!json || Array.isArray(json) || typeof json !== 'object' ||
      json.ok !== true || json.service !== SERVICE) {
    throw new ProductionProbeError('WRONG_SERVICE_OR_NOT_READY');
  }
  // Public, non-secret build identifier (a Git SHA) when /health exposes one; anything else is 'unknown'.
  const build = path === '/health' && typeof json.build === 'string' && /^[0-9a-f]{7,40}$/.test(json.build) ? json.build : 'unknown';
  return Object.freeze({
    path,
    ...(path === '/health' ? { build } : {}),
    httpStatus: status,
    ok: true,
    tlsTrusted: true,
    tlsExpires: new Date(expiry).toISOString(),
  });
}

function probeEndpoint(path, { requestImpl = https.request, now = Date.now(), timeoutMs = TIMEOUT_MS } = {}) {
  if (!PATHS.includes(path)) return Promise.reject(new ProductionProbeError('PATH_NOT_ALLOWED'));
  return new Promise((resolve, reject) => {
    let settled = false;
    const fail = code => {
      if (settled) return;
      settled = true;
      reject(new ProductionProbeError(code));
    };
    let request;
    try {
      request = requestImpl(new URL(path, ORIGIN), {
        method: 'GET',
        rejectUnauthorized: true,
        timeout: timeoutMs,
        headers: { Accept: 'application/json', 'Cache-Control': 'no-store' },
      }, response => {
        const chunks = [];
        let size = 0;
        // Node verifies the full certificate chain and requested hostname by
        // default. We additionally record authorized and certificate expiry.
        const authorized = response.socket?.authorized === true;
        const cert = response.socket?.getPeerCertificate?.();
        response.on('data', chunk => {
          if (settled) return;
          size += chunk.length;
          if (size > MAX_BODY) {
            fail('RESPONSE_TOO_LARGE');
            request.destroy();
          } else {
            chunks.push(chunk);
          }
        });
        response.on('aborted', () => fail('RESPONSE_ABORTED'));
        response.on('error', () => fail('RESPONSE_ERROR'));
        response.on('end', () => {
          if (settled) return;
          try {
            const result = checkedResult({
              path, status: response.statusCode, body: Buffer.concat(chunks),
              tlsAuthorized: authorized, certificate: cert, now,
            });
            settled = true;
            resolve(result);
          } catch (error) {
            fail(error instanceof ProductionProbeError ? error.code : 'INVALID_RESPONSE');
          }
        });
      });
    } catch {
      fail('REQUEST_INIT_FAILED');
      return;
    }
    request.on('timeout', () => { fail('REQUEST_TIMEOUT'); request.destroy(); });
    request.on('error', error => {
      // No raw error strings: they can contain proxy hosts or connection info.
      const code = error?.code;
      fail(typeof code === 'string' && /^[A-Z0-9_]{2,50}$/.test(code) ? code : 'NETWORK_ERROR');
    });
    request.end();
  });
}

// True only when the operator supplies the expected SHA and /health reports a build that matches it
// (equal, or one is the abbreviated form of the other, at least 7 characters).
function shaMatches(build, expected) {
  if (typeof build !== 'string' || typeof expected !== 'string') return false;
  const a = build.toLowerCase(); const b = expected.trim().toLowerCase();
  if (!/^[0-9a-f]{7,40}$/.test(a) || !/^[0-9a-f]{7,40}$/.test(b)) return false;
  return a.startsWith(b) || b.startsWith(a);
}

async function run({ check = probeEndpoint, log = console.log, expectedSha = process.env.FACTURATIONS_EXPECTED_SHA } = {}) {
  const checkedAt = new Date().toISOString();
  // Deliberately sequential: /ready is meaningful only after /health.
  const health = await check('/health');
  const ready = await check('/ready');
  const proof = Object.freeze({
    checkedAt,
    origin: ORIGIN,
    live: true,
    evidence: [health, ready],
    servedBuild: health.build,
    releaseShaVerified: shaMatches(health.build, expectedSha),
    note: 'Public HTTPS and PostgreSQL-readiness; the served build is verified only when FACTURATIONS_EXPECTED_SHA is supplied and matches. Login, migrations and Stripe are not verified.',
  });
  log('PUBLIC_PRODUCTION_HTTPS_PROOF=' + JSON.stringify(proof));
  return proof;
}

if (require.main === module) {
  run().catch(error => {
    const code = error instanceof ProductionProbeError ? error.code : 'PROBE_FAILED';
    console.error('PUBLIC_PRODUCTION_HTTPS_PROOF_FAIL=' + code);
    process.exitCode = 1;
  });
}

module.exports = { ORIGIN, SERVICE, ProductionProbeError, checkedResult, probeEndpoint, run, shaMatches };
