'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const {
  checkedResult, probeEndpoint, run, ProductionProbeError, formatProbeFailure,
} = require('../scripts/verify-public-production');

const NOW = Date.parse('2026-12-05T00:00:00Z');
const CERT = { valid_to: 'Jan 15 00:00:00 2027 GMT' };
const HEALTH = Buffer.from(JSON.stringify({ ok: true, service: 'takatak-wave', phase: 3 }));
const READY = Buffer.from(JSON.stringify({ ok: true, service: 'takatak-wave' }));
const invalid = code => error => error instanceof ProductionProbeError && error.code === code;

function fakeRequest({ statusCode = 200, body = HEALTH, cert = CERT, authorized = true,
                       timeout = false, abort = false } = {}) {
  return (url, options, callback) => {
    assert.equal(url.protocol, 'https:');
    assert.equal(url.hostname, 'facturations.bolon.ca');
    assert.equal(options.rejectUnauthorized, true);
    assert.equal(options.method, 'GET');
    const request = new EventEmitter();
    request.destroy = () => {};
    request.end = () => {
      queueMicrotask(() => {
        if (timeout) return request.emit('timeout');
        const response = new EventEmitter();
        response.statusCode = statusCode;
        response.socket = {
          authorized,
          getPeerCertificate: () => cert,
        };
        callback(response);
        response.emit('data', body);
        response.emit(abort ? 'aborted' : 'end');
      });
    };
    return request;
  };
}

test('positive public proof requires correct HTTPS service, trusted certificate and ready DB', async () => {
  const health = await probeEndpoint('/health', { requestImpl: fakeRequest(), now: NOW });
  const ready = await probeEndpoint('/ready', { requestImpl: fakeRequest({ body: READY }), now: NOW });
  assert.equal(health.httpStatus, 200);
  assert.equal(ready.ok, true);
  assert.equal(health.tlsTrusted, true);
  assert.equal(ready.tlsExpires, '2027-01-15T00:00:00.000Z');
});

test('rejects HTTP 503, redirect, wrong service or false readiness despite 200', () => {
  for (const status of [301, 302, 404, 503]) {
    assert.throws(() => checkedResult({ path: '/ready', status,
      body: READY, tlsAuthorized: true, certificate: CERT, now: NOW }), invalid('HTTP_' + status));
  }
  for (const body of [
    Buffer.from('not-json'),
    Buffer.from('{"ok":false,"service":"takatak-wave"}'),
    Buffer.from('{"ok":true,"service":"foreign-service"}'),
  ]) {
    assert.throws(() => checkedResult({ path: '/ready', status: 200,
      body, tlsAuthorized: true, certificate: CERT, now: NOW }), error => {
      return error instanceof ProductionProbeError &&
        ['INVALID_JSON', 'WRONG_SERVICE_OR_NOT_READY'].includes(error.code);
    });
  }
});

test('rejects untrusted, missing or expiring TLS certificates', () => {
  assert.throws(() => checkedResult({ path: '/health', status: 200, body: HEALTH,
    tlsAuthorized: false, certificate: CERT, now: NOW }), invalid('TLS_UNTRUSTED'));
  assert.throws(() => checkedResult({ path: '/health', status: 200, body: HEALTH,
    tlsAuthorized: true, certificate: {}, now: NOW }), invalid('TLS_CERT_MISSING_OR_EXPIRING'));
  assert.throws(() => checkedResult({ path: '/health', status: 200, body: HEALTH,
    tlsAuthorized: true, certificate: { valid_to: new Date(NOW + 1000).toUTCString() }, now: NOW }),
  invalid('TLS_CERT_MISSING_OR_EXPIRING'));
});

test('read-only probe refuses unexpected paths, oversized bodies and interrupted requests', async () => {
  await assert.rejects(probeEndpoint('/internal/login', {
    requestImpl() { throw new Error('should not be called'); },
  }), invalid('PATH_NOT_ALLOWED'));
  await assert.rejects(probeEndpoint('/ready', {
    requestImpl: fakeRequest({ body: Buffer.alloc(8193) }), now: NOW,
  }), invalid('RESPONSE_TOO_LARGE'));
  await assert.rejects(probeEndpoint('/ready', {
    requestImpl: fakeRequest({ abort: true }), now: NOW,
  }), invalid('RESPONSE_ABORTED'));
  await assert.rejects(probeEndpoint('/ready', {
    requestImpl: fakeRequest({ timeout: true }), now: NOW,
  }), invalid('REQUEST_TIMEOUT'));
});

test('an invalid configured SHA fails before any request without logging its value', async () => {
  const calls = [];
  for (const expectedSha of ['', ' ', 'deadbee', 'a'.repeat(39), 'a'.repeat(41), 'a'.repeat(40) + '\n',
    'A'.repeat(40), 'secret-value\nINJECTED=1', null, ['a'.repeat(40)]]) {
    await assert.rejects(run({ expectedSha, check: path => calls.push(path), log: line => calls.push(line) }),
      error => invalid('EXPECTED_SHA_INVALID')(error) && error.message === 'EXPECTED_SHA_INVALID');
  }
  assert.deepEqual(calls, []);
});

test('an Actions job cannot silently downgrade a release check to availability only', async () => {
  const sha = 'a'.repeat(40);
  const github = { GITHUB_ACTIONS: 'true', GITHUB_SHA: sha };
  const calls = [];
  const check = async path => { calls.push(path); return { build: sha }; };
  const log = line => calls.push(line);
  for (const env of [
    github,
    { ...github, FACTURATIONS_EXPECTED_SHA: '' },
    { ...github, FACTURATIONS_EXPECTED_SHA: 'b'.repeat(40) },
    { ...github, FACTURATIONS_EXPECTED_SHA: sha, GITHUB_SHA: undefined },
    { ...github, FACTURATIONS_EXPECTED_SHA: 'abc1234', GITHUB_SHA: 'abc1234' },
  ]) {
    await assert.rejects(run({ env, check, log }), invalid('WORKFLOW_SHA_INVALID'));
  }
  assert.deepEqual(calls, []);

  const env = { ...github, FACTURATIONS_EXPECTED_SHA: sha };
  const proof = await run({ env, check, log });
  assert.equal(proof.releaseShaVerified, true);
  assert.equal(proof.servedBuild, sha);
  assert.deepEqual(calls.slice(0, 2), ['/health', '/ready']);
  await assert.rejects(run({ env, check: async () => ({ build: 'unknown' }), log }),
    invalid('RELEASE_SHA_MISMATCH'));
  assert.equal(calls.length, 3);
  const local = await run({ env: {}, check, log });
  assert.equal(local.releaseShaVerified, false);
});

test('a failed readiness check still blocks proof when the full SHA matches', async () => {
  const expectedSha = 'a'.repeat(40);
  const seen = [], logs = [];
  await assert.rejects(run({ expectedSha, check: async path => {
    seen.push(path);
    if (path === '/health') return { build: expectedSha };
    throw new ProductionProbeError('HTTP_503');
  }, log: line => logs.push(line) }), invalid('HTTP_503'));
  assert.deepEqual(seen, ['/health', '/ready']);
  assert.deepEqual(logs, []);
});

test('without a requested release the proof covers HTTPS and readiness only', async () => {
  const seen = [], logs = [];
  const evidence = {
    '/health': checkedResult({ path: '/health', status: 200, body: HEALTH,
      tlsAuthorized: true, certificate: CERT, now: NOW }),
    '/ready': checkedResult({ path: '/ready', status: 200, body: READY,
      tlsAuthorized: true, certificate: CERT, now: NOW }),
  };
  const proof = await run({ expectedSha: undefined, check: async path => { seen.push(path); return evidence[path]; },
    log: line => logs.push(line) });
  assert.deepEqual(seen, ['/health', '/ready']);
  assert.equal(proof.live, true);
  assert.equal(proof.releaseShaVerified, false);
  assert.match(proof.note, /not verified/);
  assert.match(logs[0], /^PUBLIC_PRODUCTION_HTTPS_PROOF=/);
  assert.doesNotMatch(logs[0], /token|password|whsec_/i);
});

test('both successful endpoints must identify the same full release during a rollout', async () => {
  const sha = 'a'.repeat(40);
  const checkPair = (readyBuild) => async path => checkedResult({
    path, status: 200, tlsAuthorized: true, certificate: CERT, now: NOW,
    body: Buffer.from(JSON.stringify({ ok: true, service: 'takatak-wave', build: path === '/health' ? sha : readyBuild })),
  });
  const logs = [];
  for (const readyBuild of [undefined, 'unknown', 'private value', sha.slice(0, 39), 'b'.repeat(40)]) {
    await assert.rejects(run({ check: checkPair(readyBuild), expectedSha: sha, log: line => logs.push(line) }),
      invalid('RELEASE_SHA_MISMATCH'));
  }
  assert.deepEqual(logs, []);
  const mixed = await run({ check: checkPair('b'.repeat(40)), expectedSha: undefined, log: () => {} });
  assert.equal(mixed.releaseShaVerified, false);
  assert.equal(mixed.servedBuild, 'unknown');
  const same = await run({ check: checkPair(sha), expectedSha: sha, log: () => {} });
  assert.equal(same.releaseShaVerified, true);
  assert.equal(same.servedBuild, sha);
  assert.deepEqual(same.evidence.map(item => item.build), [sha, sha]);
});

test('503 diagnostics identify the failing endpoint without a success proof or extra request', async () => {
  const sha = 'a'.repeat(40);
  for (const path of ['/health', '/ready']) {
    const calls = [], logs = [];
    await assert.rejects(run({ expectedSha: sha, check: async current => {
      calls.push(current);
      if (current === path) throw new ProductionProbeError('HTTP_503');
      return { build: sha };
    }, log: line => logs.push(line) }), error => {
      assert.equal(error.code, 'HTTP_503');
      assert.equal(error.path, path);
      assert.deepEqual(formatProbeFailure(error), [
        'PUBLIC_PRODUCTION_HTTPS_PROOF_FAIL=HTTP_503',
        'PUBLIC_PRODUCTION_HTTPS_PROOF_FAILED_PATH=' + path,
      ]);
      return true;
    });
    assert.deepEqual(calls, path === '/health' ? ['/health'] : ['/health', '/ready']);
    assert.deepEqual(logs, []);
  }
});

test('TLS and release SHA failures keep their codes and identify only the failing check', async () => {
  const sha = 'a'.repeat(40);
  for (const path of ['/health', '/ready']) {
    const calls = [];
    await assert.rejects(run({ expectedSha: sha, check: async current => {
      calls.push(current);
      if (current === path) throw new ProductionProbeError('TLS_UNTRUSTED');
      return { build: sha };
    }, log: () => assert.fail('must not log success') }),
    error => error.code === 'TLS_UNTRUSTED' && error.path === path);
    assert.deepEqual(calls, path === '/health' ? ['/health'] : ['/health', '/ready']);
    await assert.rejects(run({ expectedSha: sha, check: async current => ({
      build: current === path ? 'b'.repeat(40) : sha,
    }), log: () => assert.fail('must not log success') }),
    error => error.code === 'RELEASE_SHA_MISMATCH' && error.path === path);
  }
});

test('failure diagnostics never log raw errors or paths outside the public allowlist', async () => {
  const sha = 'a'.repeat(40);
  const unsafe = new ProductionProbeError('private\nINJECTED=1', '/private?token=hidden');
  assert.deepEqual(formatProbeFailure(unsafe), ['PUBLIC_PRODUCTION_HTTPS_PROOF_FAIL=PROBE_FAILED']);
  assert.deepEqual(formatProbeFailure(new Error('private message')), ['PUBLIC_PRODUCTION_HTTPS_PROOF_FAIL=PROBE_FAILED']);
  await assert.rejects(run({ expectedSha: sha, check: async () => { throw unsafe; },
    log: () => assert.fail('must not log success') }), error => {
    assert.deepEqual(formatProbeFailure(error), [
      'PUBLIC_PRODUCTION_HTTPS_PROOF_FAIL=PROBE_FAILED',
      'PUBLIC_PRODUCTION_HTTPS_PROOF_FAILED_PATH=/health',
    ]);
    return true;
  });
  await assert.rejects(run({ expectedSha: 'bad', check: () => assert.fail('no network') }), error => {
    assert.deepEqual(formatProbeFailure(error), ['PUBLIC_PRODUCTION_HTTPS_PROOF_FAIL=EXPECTED_SHA_INVALID']);
    return true;
  });
});
