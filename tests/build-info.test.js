'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { buildIdentifier } = require('../src/build-info');
const { createServer } = require('../src/server');
const { checkedResult, run, shaMatches } = require('../scripts/verify-public-production');

const SHA = 'd3a46476b69afb02f2207b497c34de2fd9927238';

test('buildIdentifier accepts only a lowercase hex Git SHA; absence or junk is null', () => {
  assert.equal(buildIdentifier({ FACTURATIONS_BUILD_ID: SHA }), SHA);
  assert.equal(buildIdentifier({ SOURCE_COMMIT: ` ${SHA.toUpperCase()} ` }), SHA);
  assert.equal(buildIdentifier({ FACTURATIONS_BUILD_ID: 'abcdef1', SOURCE_COMMIT: SHA }), 'abcdef1');
  assert.equal(buildIdentifier({ FACTURATIONS_BUILD_ID: 'not-a-sha', SOURCE_COMMIT: SHA }), SHA);
  for (const bad of ['', 'abc', 'g'.repeat(40), `${SHA}0`, 'secret-token-value', '<script>', 'a'.repeat(41)]) {
    assert.equal(buildIdentifier({ FACTURATIONS_BUILD_ID: bad }), null, bad);
  }
  assert.equal(buildIdentifier({}), null);
  assert.equal(buildIdentifier(undefined) === null || /^[0-9a-f]{7,40}$/.test(buildIdentifier(undefined)), true);
});

async function health(buildId) {
  const server = createServer({ config: { adminKey: 'k'.repeat(32), waveToken: 'hidden-token' }, buildId });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/health`);
    return { status: response.status, cache: response.headers.get('cache-control'), body: await response.json() };
  } finally { await new Promise((resolve) => server.close(resolve)); }
}

test('/health exposes the build when known and "unknown" when absent, and nothing else new', async () => {
  const known = await health(SHA);
  assert.equal(known.status, 200);
  assert.equal(known.cache, 'no-store');
  assert.deepEqual(known.body, { ok: true, service: 'takatak-wave', phase: 3, build: SHA });
  assert.deepEqual((await health(null)).body, { ok: true, service: 'takatak-wave', phase: 3, build: 'unknown' });
  assert.equal(JSON.stringify(known.body).includes('hidden-token'), false);
});

const CERT = { valid_to: 'Jan 15 00:00:00 2027 GMT' };
const NOW = Date.parse('2026-12-05T00:00:00Z');
const healthBody = (extra) => Buffer.from(JSON.stringify({ ok: true, service: 'takatak-wave', phase: 3, ...extra }));
const probe = (build) => checkedResult({ path: '/health', status: 200, body: healthBody(build === undefined ? {} : { build }), tlsAuthorized: true, certificate: CERT, now: NOW });

test('the public probe reports the served build only when it is a valid SHA', () => {
  assert.equal(probe(SHA).build, SHA);
  assert.equal(probe(undefined).build, 'unknown');
  assert.equal(probe('<script>alert(1)</script>').build, 'unknown');
  assert.equal(probe('unknown').build, 'unknown');
});

test('releaseShaVerified is true only when an expected SHA is supplied and matches', async () => {
  const checks = (build) => async (path) => (path === '/health' ? probe(build) : checkedResult({ path, status: 200, body: Buffer.from('{"ok":true,"service":"takatak-wave"}'), tlsAuthorized: true, certificate: CERT, now: NOW }));
  const out = [];
  const go = (build, expectedSha) => run({ check: checks(build), log: (line) => out.push(line), expectedSha });
  assert.equal((await go(SHA, SHA)).releaseShaVerified, true);
  assert.equal((await go(SHA, SHA.slice(0, 7))).releaseShaVerified, true);
  assert.equal((await go(SHA, 'a'.repeat(40))).releaseShaVerified, false);
  assert.equal((await go(SHA, undefined)).releaseShaVerified, false);
  assert.equal((await go(undefined, SHA)).releaseShaVerified, false);
  assert.equal((await go('abcdef1', 'abc')).releaseShaVerified, false); // expected too short
  assert.equal(shaMatches(SHA, ''), false);
  assert.equal((await go(SHA, SHA)).servedBuild, SHA);
});
