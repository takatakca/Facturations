'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const {
  checkedResult, probeEndpoint, run, ProductionProbeError,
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

test('final proof never claims deployed SHA, Stripe or migrations', async () => {
  const seen = [], logs = [];
  const evidence = {
    '/health': checkedResult({ path: '/health', status: 200, body: HEALTH,
      tlsAuthorized: true, certificate: CERT, now: NOW }),
    '/ready': checkedResult({ path: '/ready', status: 200, body: READY,
      tlsAuthorized: true, certificate: CERT, now: NOW }),
  };
  const proof = await run({ check: async path => { seen.push(path); return evidence[path]; },
    log: line => logs.push(line) });
  assert.deepEqual(seen, ['/health', '/ready']);
  assert.equal(proof.live, true);
  assert.equal(proof.releaseShaVerified, false);
  assert.match(proof.note, /not verified/);
  assert.match(logs[0], /^PUBLIC_PRODUCTION_HTTPS_PROOF=/);
  assert.doesNotMatch(logs[0], /token|password|whsec_/i);
});
