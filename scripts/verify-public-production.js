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
  constructor(code, path) {
    super(code);
    this.code = code;
    this.name = 'ProductionProbeError';
    if (PATHS.includes(path)) this.path = path;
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
  // Public, non-secret build identifier (a Git SHA) when the endpoint exposes one; anything else is 'unknown'.
  const build = typeof json.build === 'string' && /^[0-9a-f]{7,40}$/.test(json.build) ? json.build : 'unknown';
  return Object.freeze({
    path,
    build,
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

// Short hashes are useful for display, but do not uniquely identify a release.
function isFullSha(value) {
  return typeof value === 'string' && /^[0-9a-f]{40}$/.test(value);
}

function shaMatches(build, expected) {
  return isFullSha(expected) && build === expected;
}

function workflowOrLocalSha(env) {
  const expected = env.FACTURATIONS_EXPECTED_SHA;
  // A workflow regression must fail before the network call, even if both
  // endpoints happen to be healthy. A local availability check is still valid.
  if (env.GITHUB_ACTIONS === 'true' && !shaMatches(env.GITHUB_SHA, expected)) {
    throw new ProductionProbeError('WORKFLOW_SHA_INVALID');
  }
  return expected;
}

// Preserve the existing failure marker and report only an allowlisted path.
// Never emit raw exceptions, response bodies, headers or configured values.
function safeFailureCode(error) {
  return error instanceof ProductionProbeError && typeof error.code === 'string' &&
    /^[A-Z0-9_]{2,50}$/.test(error.code) ? error.code : 'PROBE_FAILED';
}

function formatProbeFailure(error) {
  const lines = ['PUBLIC_PRODUCTION_HTTPS_PROOF_FAIL=' + safeFailureCode(error)];
  if (error instanceof ProductionProbeError && PATHS.includes(error.path)) {
    lines.push('PUBLIC_PRODUCTION_HTTPS_PROOF_FAILED_PATH=' + error.path);
  }
  return lines;
}

async function checkAt(path, check) {
  try { return await check(path); }
  catch (error) { throw new ProductionProbeError(safeFailureCode(error), path); }
}

async function run(options = {}) {
  const { check = probeEndpoint, log = console.log } = options;
  const expectedSha = Object.hasOwn(options, 'expectedSha')
    ? options.expectedSha : workflowOrLocalSha(options.env ?? process.env);
  if (expectedSha !== undefined && !isFullSha(expectedSha)) {
    throw new ProductionProbeError('EXPECTED_SHA_INVALID');
  }
  const checkedAt = new Date().toISOString();
  // Deliberately sequential: /ready is meaningful only after /health.
  const health = await checkAt('/health', check);
  if (expectedSha !== undefined && !shaMatches(health.build, expectedSha)) {
    throw new ProductionProbeError('RELEASE_SHA_MISMATCH', '/health');
  }
  const ready = await checkAt('/ready', check);
  // During a rollout these requests can reach different containers.
  const servedBuild = health.build === ready.build ? health.build : 'unknown';
  const releaseShaVerified = shaMatches(servedBuild, expectedSha);
  if (expectedSha !== undefined && !releaseShaVerified) {
    throw new ProductionProbeError('RELEASE_SHA_MISMATCH', '/ready');
  }
  const proof = Object.freeze({
    checkedAt,
    origin: ORIGIN,
    live: true,
    evidence: [health, ready],
    servedBuild,
    releaseShaVerified,
    note: 'Public HTTPS and PostgreSQL readiness. Version verification requires both endpoints to match the full expected Git SHA. Login, migrations and Stripe are not verified.',
  });
  log('PUBLIC_PRODUCTION_HTTPS_PROOF=' + JSON.stringify(proof));
  return proof;
}

if (require.main === module) {
  run().catch(error => {
    for (const line of formatProbeFailure(error)) console.error(line);
    process.exitCode = 1;
  });
}

module.exports = { ORIGIN, SERVICE, ProductionProbeError, checkedResult, probeEndpoint, run, shaMatches, formatProbeFailure };
