'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  SERVICE,
  isFullSha,
  classifyServerFamily,
  classifyContentType,
  classifyBody,
  summarizeResponse,
  safeNetworkErrorCode,
} = require('../scripts/diagnose-public-production-routes');

const SHA = 'f5d6f0302686dcbcd67dbb57a150359bf9735703';
const NOW = Date.parse('2026-12-14T12:00:00Z');
const CERT = { valid_to: new Date(NOW + 60 * 24 * 60 * 60 * 1000).toUTCString() };

test('normalizes only known public server families', () => {
  assert.equal(classifyServerFamily('nginx/1.27.0'), 'nginx');
  assert.equal(classifyServerFamily('cloudflare'), 'cloudflare');
  assert.equal(classifyServerFamily('Caddy'), 'caddy');
  assert.equal(classifyServerFamily('private-host.internal:8443'), 'unknown');
  assert.equal(classifyServerFamily(undefined), 'unknown');
});

test('normalizes content types without preserving parameters', () => {
  assert.equal(classifyContentType('application/json; charset=utf-8'), 'json');
  assert.equal(classifyContentType('application/problem+json'), 'json');
  assert.equal(classifyContentType('text/html; charset=UTF-8'), 'html');
  assert.equal(classifyContentType('text/plain'), 'text');
  assert.equal(classifyContentType(undefined), 'missing');
});

test('classifies standard proxy and hosting failure pages without logging their text', () => {
  assert.equal(classifyBody(Buffer.from('no healthy upstream'), 'text/plain', 503), 'NO_HEALTHY_UPSTREAM');
  assert.equal(classifyBody(Buffer.from('upstream connect error or disconnect/reset before headers'), 'text/plain', 503), 'UPSTREAM_CONNECTION_ERROR');
  assert.equal(classifyBody(Buffer.from('Site not available'), 'text/html', 503), 'HOSTING_SITE_NOT_AVAILABLE');
  assert.equal(classifyBody(Buffer.from('No application is currently deployed'), 'text/html', 503), 'HOSTING_NO_ACTIVE_DEPLOYMENT');
  assert.equal(classifyBody(Buffer.from('Application not found'), 'text/html', 503), 'HOSTING_APPLICATION_NOT_FOUND');
  assert.equal(classifyBody(Buffer.from('<html><body>private diagnostics</body></html>'), 'html', 503), 'HTML_ERROR_PAGE');
  assert.equal(classifyBody(Buffer.from(''), 'text/plain', 503), 'EMPTY_503');
  assert.equal(classifyBody(Buffer.from('unclassified proxy response'), 'text/plain', 503), 'HTTP_503_UNCLASSIFIED');
});

test('classifies expected application health JSON and rejects foreign service identity', () => {
  const ok = Buffer.from(JSON.stringify({ ok: true, service: SERVICE, build: SHA }));
  const notReady = Buffer.from(JSON.stringify({ ok: false, service: SERVICE, build: SHA, error: 'private detail' }));
  const foreign = Buffer.from(JSON.stringify({ ok: true, service: 'other-service', token: 'must-not-leak' }));
  assert.equal(classifyBody(ok, 'json', 200), 'APPLICATION_HEALTHY_JSON');
  assert.equal(classifyBody(notReady, 'json', 503), 'APPLICATION_NOT_READY_JSON');
  assert.equal(classifyBody(foreign, 'json', 503), 'FOREIGN_OR_ERROR_JSON');
});

test('summary contains only allowlisted evidence and never response text or raw headers', () => {
  const secret = 'private-database-url-and-token';
  const body = Buffer.from(JSON.stringify({
    ok: false,
    service: SERVICE,
    build: SHA,
    error: secret,
    customer: 'example.test',
  }));
  const result = summarizeResponse({
    path: '/ready',
    status: 503,
    headers: {
      server: 'nginx/1.27.0 private-host',
      via: 'edge',
      'retry-after': '5',
      location: 'https://private.invalid/secret',
      'content-type': 'application/json; charset=utf-8',
      'x-private-header': secret,
    },
    body,
    tlsAuthorized: true,
    certificate: CERT,
    expectedSha: SHA,
    now: NOW,
  });
  assert.deepEqual(result, {
    path: '/ready',
    httpStatus: 503,
    tlsAuthorized: true,
    tlsCertificateValid: true,
    certificateExpires: new Date(Date.parse(CERT.valid_to)).toISOString(),
    serverFamily: 'nginx',
    viaPresent: true,
    retryAfterPresent: true,
    locationPresent: true,
    contentType: 'json',
    bodyClass: 'APPLICATION_NOT_READY_JSON',
    service: SERVICE,
    ok: false,
    build: SHA,
    releaseMatchesExpectedSha: true,
  });
  const serialized = JSON.stringify(result);
  assert.doesNotMatch(serialized, /private-database|token|example\.test|private\.invalid|x-private-header/i);
});

test('does not claim a certificate is valid or a release matched without exact evidence', () => {
  const body = Buffer.from(JSON.stringify({ ok: true, service: SERVICE, build: 'f5d6f030' }));
  const result = summarizeResponse({
    path: '/health',
    status: 200,
    headers: { server: 'unknown-host/version', 'content-type': 'application/json' },
    body,
    tlsAuthorized: false,
    certificate: {},
    expectedSha: SHA,
    now: NOW,
  });
  assert.equal(result.tlsCertificateValid, false);
  assert.equal(result.certificateExpires, null);
  assert.equal(result.build, 'unknown');
  assert.equal(result.releaseMatchesExpectedSha, null);
  assert.equal(result.serverFamily, 'unknown');
});

test('only safe transport error codes are returned', () => {
  assert.equal(safeNetworkErrorCode({ code: 'ENOTFOUND' }), 'ENOTFOUND');
  assert.equal(safeNetworkErrorCode({ code: 'ERR_TLS_CERT_ALTNAME_INVALID' }), 'ERR_TLS_CERT_ALTNAME_INVALID');
  assert.equal(safeNetworkErrorCode(new Error('private host and credentials')), 'NETWORK_ERROR');
  assert.equal(safeNetworkErrorCode({ code: 'PRIVATE\nINJECTED=1' }), 'NETWORK_ERROR');
});

test('accepts only exact lowercase full release SHAs', () => {
  assert.equal(isFullSha(SHA), true);
  assert.equal(isFullSha(SHA.toUpperCase()), false);
  assert.equal(isFullSha(SHA.slice(0, 39)), false);
  assert.equal(isFullSha('private-token'), false);
});

const { EventEmitter } = require('node:events');
const { probeRoute } = require('../scripts/diagnose-public-production-routes');

test('route timings distinguish last completed phase without exposing network details', async () => {
  for (const [events, phase] of [
    [[], 'lookup'],
    [['lookup'], 'tcp'],
    [['lookup', 'connect'], 'tls'],
    [['lookup', 'connect', 'secureConnect'], 'headers'],
    [['lookup', 'connect', 'secureConnect', 'response'], 'body'],
  ]) {
    let closed = false;
    const result = await probeRoute('/ready', SHA, { requestImpl(url, options, onResponse) {
      assert.equal(url.href, 'https://facturations.bolon.ca/ready');
      assert.equal(options.rejectUnauthorized, true);
      assert.equal(options.agent, false);
      assert.equal(options.method, 'GET');
      const request = new EventEmitter();
      const socket = new EventEmitter();
      request.destroy = () => { closed = true; };
      request.end = () => {
        request.emit('socket', socket);
        for (const event of events) {
          if (event === 'response') onResponse(new EventEmitter());
          else socket.emit(event, null, 'private-value');
        }
        request.emit('timeout');
      };
      return request;
    } });
    assert.equal(closed, true);
    assert.equal(result.waitingFor, phase);
    assert.equal(result.errorCode, 'REQUEST_TIMEOUT');
    assert.doesNotMatch(JSON.stringify(result), /private-value/);
  }
});

test('wall clock deadline closes a stalled request even without a socket timeout event', async () => {
  const result = await probeRoute('/health', SHA, { deadlineMs: 15, requestImpl() {
    const request = new EventEmitter();
    request.end = () => {};
    request.destroy = () => {};
    return request;
  } });
  assert.equal(result.errorCode, 'REQUEST_TIMEOUT');
  assert.equal(result.waitingFor, 'socket');
  assert.equal(result.timingMs.tls, null);
});

test('no client is constructed outside the two fixed public paths', async () => {
  let invoked = false;
  const result = await probeRoute('/other', SHA, { requestImpl() { invoked = true; } });
  assert.equal(invoked, false);
  assert.equal(result.errorCode, 'PATH_NOT_ALLOWED');
});
