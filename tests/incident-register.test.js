'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { once } = require('node:events');
const { validateIncident, validateEvent, IncidentError } = require('../src/incident-register-store');
const { attachBrowserIncidentRegister, renderRegister, csrfFor } = require('../src/browser-incident-register');

const ORIGIN = 'https://facturations.example.test';
const BUSINESS = 'fictional-incident-business';
const TOKEN = 'T'.repeat(43);
const OWNER = '11111111-1111-4111-8111-111111111111';
const INCIDENT = '22222222-2222-4222-8222-222222222222';
const KEY_HEX = 'ab'.repeat(32);
const input = (changes = {}) => ({
  circumstances: 'Synthetic example.test incident', categories: ['CONTACT', 'BILLING'], affectedCount: 3,
  detectedOn: '2026-12-01', occurredFrom: '2026-11-28', occurredTo: '2026-11-30', ...changes,
});

test('incident validation accepts a bounded record and rejects unsafe input', () => {
  const ok = validateIncident(input({ categories: ['CONTACT', 'BILLING'] }));
  assert.deepEqual(ok.categories, ['BILLING', 'CONTACT']);
  assert.ok(Object.isFrozen(ok));
  for (const bad of [
    { circumstances: '' }, { circumstances: 'x'.repeat(4001) }, { circumstances: 'a\u0000b' },
    { categories: [] }, { categories: ['CONTACT', 'CONTACT'] }, { categories: ['SECRET'] },
    { affectedCount: -1 }, { affectedCount: 1.5 }, { affectedCount: 'many' },
    { detectedOn: '2026-02-30' }, { detectedOn: '2999-01-01' }, { detectedOn: '12/01/2026' },
    { occurredFrom: '2026-12-02', occurredTo: '2026-12-01' },
  ]) assert.throws(() => validateIncident(input(bad)), IncidentError, JSON.stringify(bad));
  assert.throws(() => validateIncident({ ...input(), extra: 1 }), IncidentError);
  assert.equal(validateIncident(input({ affectedCount: null, occurredFrom: null, occurredTo: null })).affectedCount, null);
});

test('incident events require a risk assessment only for RISK_ASSESSED', () => {
  const base = { note: '', happenedOn: '2026-12-02' };
  assert.equal(validateEvent({ ...base, kind: 'RISK_ASSESSED', seriousInjuryRisk: true }).seriousInjuryRisk, true);
  assert.throws(() => validateEvent({ ...base, kind: 'RISK_ASSESSED', seriousInjuryRisk: null }), IncidentError);
  assert.throws(() => validateEvent({ ...base, kind: 'CLOSED', seriousInjuryRisk: false }), IncidentError);
  assert.throws(() => validateEvent({ ...base, kind: 'UNKNOWN', seriousInjuryRisk: null }), IncidentError);
  assert.throws(() => validateEvent({ ...base, kind: 'CLOSED', seriousInjuryRisk: null, note: 'x'.repeat(2001) }), IncidentError);
});

test('register page escapes stored text, is trilingual and states that nothing is sent', () => {
  const csrf = 'A'.repeat(43);
  const incident = { id: INCIDENT, circumstances: '<script>x</script>\nline', categories: ['CONTACT'], affectedCount: 2,
    detectedOn: '2026-12-01', occurredFrom: null, occurredTo: null,
    events: [{ kind: 'RISK_ASSESSED', seriousInjuryRisk: true, note: '<b>n</b>', happenedOn: '2026-12-02' }] };
  for (const [lang, title, nothing] of [['fr', /Registre des incidents/, /n’envoie aucun avis/], ['en', /incident register/, /sends no notice/], ['es', /Registro de incidentes/, /no envía ningún aviso/]]) {
    const html = renderRegister({ incidents: [{ ...incident, closed: false }], incident, lang, csrf });
    assert.match(html, title);
    assert.match(html, nothing);
    assert.match(html, new RegExp(`<html lang="${lang}"`));
    assert.ok(!html.includes('<script>x'));
    assert.ok(!html.includes('<b>n</b>'));
    assert.match(html, /ADD_EVENT/);
  }
  assert.match(renderRegister({ incidents: [], lang: 'fr', csrf }), /RECORD_INCIDENT/);
  assert.throws(() => renderRegister({ incidents: [], lang: 'de', csrf }), TypeError);
});

async function withServer({ role = 'OWNER', calls = [] } = {}, run) {
  const server = http.createServer((req, res) => { res.writeHead(404); res.end('previous'); });
  attachBrowserIncidentRegister(server, {
    origin: ORIGIN, businessId: BUSINESS, encryptionKeyHex: KEY_HEX,
    staffAuthStore: { async getSession(token) { return token === TOKEN ? { id: OWNER, businessId: BUSINESS, role } : null; } },
    incidentStore: {
      async listIncidents() { calls.push('list'); return []; },
      async getIncident({ id }) { calls.push('get'); return { id, circumstances: 'c', categories: ['CONTACT'], affectedCount: null, detectedOn: '2026-12-01', occurredFrom: null, occurredTo: null, events: [] }; },
      async recordIncident({ input: value }) { calls.push(['record', value]); return { id: INCIDENT }; },
      async addEvent(value) { calls.push(['event', value]); return { ok: true }; },
    },
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try { return await run(`http://127.0.0.1:${server.address().port}`, calls); } finally { server.close(); }
}


function request(base, path, { method = 'GET', headers = {}, body } = {}) {
  const url = new URL(base + path);
  return new Promise((resolve, reject) => {
    const req = http.request({ hostname: url.hostname, port: url.port, path: url.pathname + url.search, method, headers }, res => {
      res.resume();
      res.on('end', () => resolve({ status: res.statusCode, headers: { get: name => res.headers[name.toLowerCase()] ?? null } }));
    });
    req.on('error', reject);
    req.end(body);
  });
}

const cookie = { Cookie: `__Host-facturations-session=${TOKEN}` };
const key = Buffer.from(require('node:crypto').createHmac('sha256', Buffer.from(KEY_HEX, 'hex'))
  .update('facturations-incident-csrf-key-v1').digest());
const post = (base, path, body, headers = {}) => request(base, path, {
  method: 'POST',
  headers: { ...cookie, Origin: ORIGIN, Host: new URL(ORIGIN).host, 'Content-Type': 'application/x-www-form-urlencoded', ...headers },
  body: new URLSearchParams(body).toString(),
});

test('routes deny unauthenticated, non-OWNER and admin-key access, and send nothing on GET', async () => {
  await withServer({}, async (base, calls) => {
    assert.equal((await request(base, '/internal/incidents')).status, 401);
    assert.equal((await request(base, '/internal/incidents', { headers: { ...cookie, 'X-Admin-Key': 'k' } })).status, 401);
    assert.equal((await request(base, '/internal/incidents?lang=de', { headers: cookie })).status, 422);
    const ok = await request(base, '/internal/incidents?lang=fr', { headers: cookie });
    assert.equal(ok.status, 200);
    assert.equal(ok.headers.get('cache-control'), 'private, no-store');
    assert.deepEqual(calls, ['list']);
  });
  await withServer({ role: 'STAFF' }, async base => {
    assert.equal((await request(base, '/internal/incidents', { headers: cookie })).status, 403);
  });
});

test('POST needs same origin and CSRF, and records only a strict form', async () => {
  await withServer({}, async (base, calls) => {
    const csrf = csrfFor(key, TOKEN, null);
    const form = { csrf, intent: 'RECORD_INCIDENT', circumstances: 'Synthetic', affected: '4', detected: '2026-12-01', from: '', to: '' };
    const body = new URLSearchParams(form);
    body.append('cat', 'CONTACT');
    const send = (extra = {}, params = body) => request(base, '/internal/incidents?lang=en', {
      method: 'POST',
      headers: { ...cookie, Origin: ORIGIN, Host: new URL(ORIGIN).host, 'Content-Type': 'application/x-www-form-urlencoded', ...extra },
      body: params.toString(),
    });
    assert.equal((await send({ Origin: 'https://evil.example.test' })).status, 403);
    const badCsrf = new URLSearchParams(body); badCsrf.set('csrf', 'B'.repeat(43));
    assert.equal((await send({}, badCsrf)).status, 403);
    const extra = new URLSearchParams(body); extra.append('surprise', '1');
    assert.equal((await send({}, extra)).status, 422);
    assert.deepEqual(calls, []);
    const saved = await send();
    assert.equal(saved.status, 303);
    assert.match(saved.headers.get('location'), new RegExp(`id=${INCIDENT}`));
    assert.equal(calls[0][0], 'record');
    assert.deepEqual(calls[0][1].categories, ['CONTACT']);
    assert.equal(calls[0][1].affectedCount, 4);
    assert.equal(calls[0][1].occurredFrom, null);
  });
});

test('event POST is bound to the incident id in the CSRF token', async () => {
  await withServer({}, async (base, calls) => {
    const path = `/internal/incidents?lang=fr&id=${INCIDENT}`;
    const form = { intent: 'ADD_EVENT', kind: 'RISK_ASSESSED', risk: 'yes', note: 'n', happened: '2026-12-02' };
    assert.equal((await post(base, path, { ...form, csrf: csrfFor(key, TOKEN, null) })).status, 403);
    const ok = await post(base, path, { ...form, csrf: csrfFor(key, TOKEN, INCIDENT) });
    assert.equal(ok.status, 303);
    assert.equal(calls[0][0], 'event');
    assert.equal(calls[0][1].input.seriousInjuryRisk, true);
    assert.equal((await post(base, '/internal/incidents?lang=fr', { ...form, csrf: csrfFor(key, TOKEN, null) })).status, 422);
  });
});
