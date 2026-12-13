'use strict';

// Proves, without a database or network, that Facturations starts on its own variables only:
// no Wave variable is ever required, and a missing business scope is reported under its own name
// (FACTURATIONS_BUSINESS_ID), never as WAVE_BUSINESS_ID. Synthetic example.test values only.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadConfig, loadConfigWithDiagnosis, missingConfigVariables } = require('../src/config');

const PRODUCTION = {
  NODE_ENV: 'production',
  FACTURATIONS_DATABASE_URL: 'postgresql://app@db.example.test/facturations',
  FACTURATIONS_BUSINESS_ID: 'own-business',
  FACTURATIONS_PUBLIC_ORIGIN: 'https://facturations.example.test',
  FACTURATIONS_TOTP_ENCRYPTION_KEY: 'ab'.repeat(32), // synthetic fixture
  FACTURATIONS_TRUST_PROXY: '1',
};

test('production starts with FACTURATIONS_* only: no WAVE_ACCESS_TOKEN, no WAVE_BUSINESS_ID', () => {
  assert.deepEqual(missingConfigVariables(PRODUCTION), []);
  const config = loadConfig(PRODUCTION);
  assert.equal(config.businessId, 'own-business');
  assert.equal(config.waveToken, '');
});

test('removing any single production variable never reports a Wave variable as missing', () => {
  for (const name of Object.keys(PRODUCTION).filter((k) => k !== 'NODE_ENV')) {
    const env = { ...PRODUCTION };
    delete env[name];
    const missing = missingConfigVariables(env);
    assert.ok(missing.includes(name), `${name} should be reported missing`);
    assert.ok(missing.every((m) => !m.startsWith('WAVE_')), `Wave variable reported for ${name}`);
    assert.throws(() => loadConfigWithDiagnosis(env), (error) => !/WAVE_/.test(error.message), `message mentions Wave for ${name}`);
  }
});

test('a missing business scope is named FACTURATIONS_BUSINESS_ID and heads the list', () => {
  const env = { ...PRODUCTION };
  delete env.FACTURATIONS_BUSINESS_ID;
  assert.equal(missingConfigVariables(env)[0], 'FACTURATIONS_BUSINESS_ID');
  assert.throws(() => loadConfigWithDiagnosis(env), /FACTURATIONS_BUSINESS_ID/);
});

test('the integration profile never requires a Wave variable either', () => {
  const missing = missingConfigVariables({ FACTURATIONS_INTEGRATION_ENABLED: '1' });
  assert.ok(missing.includes('FACTURATIONS_BUSINESS_ID'));
  assert.ok(missing.every((m) => !m.startsWith('WAVE_')));
});

test('legacy WAVE_BUSINESS_ID is only a fallback: the Facturations value wins', () => {
  const config = loadConfig({ ...PRODUCTION, WAVE_BUSINESS_ID: 'legacy-wave-business' });
  assert.equal(config.businessId, 'own-business');
});

test('.env.example assigns no Wave value and the startup doc names no Wave variable as required', () => {
  const root = path.join(__dirname, '..');
  const example = fs.readFileSync(path.join(root, '.env.example'), 'utf8');
  assert.ok(!/^WAVE_BUSINESS_ID=\S/m.test(example), 'WAVE_BUSINESS_ID must not be pre-filled');
  assert.ok(!/^WAVE_ACCESS_TOKEN=\S/m.test(example), 'WAVE_ACCESS_TOKEN must not be pre-filled');
  assert.ok(/^FACTURATIONS_BUSINESS_ID=/m.test(example), 'FACTURATIONS_BUSINESS_ID must be present');
  const startup = fs.readFileSync(path.join(root, 'docs', 'PRODUCTION_STARTUP_NO_WAVE.md'), 'utf8');
  assert.ok(/FACTURATIONS_BUSINESS_ID/.test(startup));
  assert.ok(!/WAVE_BUSINESS_ID[^\n]*(obligatoire|required|requis)/i.test(startup), 'startup doc must not require WAVE_BUSINESS_ID');
});
