'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadConfig, loadConfigWithDiagnosis, missingConfigVariables } = require('../src/config');

const base = { FACTURATIONS_DATABASE_URL: 'postgresql://localhost/facturations', WAVE_BUSINESS_ID: 'business-one' };

test('defaults to port 3000 and leaves all credentials and database absent', () => {
  assert.deepEqual(loadConfig({}), { nodeEnv: 'development', productionMode: false, trustProxy: false,
    port: 3000, adminKey: '', waveToken: '', databaseUrl: '', businessId: '',
    browserOrigin: '', totpEncryptionKeyHex: '', integrationEnabled: false,
    integrationWritesEnabled: false, integrationIssuer: '', integrationAudience: '', integrationSecret: '', stripeWebhookSecret: '', stripeAllowTestMode: false, stripeSecretKey: '', receiptVault: null });
});

test('accepts port zero, trims token and dedicated database settings', () => {
  const key = 'x'.repeat(32);
  assert.deepEqual(loadConfig({ PORT: '0', TAKATAK_ADMIN_KEY: key, WAVE_ACCESS_TOKEN: ' abc ',
    FACTURATIONS_DATABASE_URL: ' postgresql://localhost/facturations ', WAVE_BUSINESS_ID: ' business-one ' }), {
    nodeEnv: 'development', productionMode: false, trustProxy: false,
    port: 0, adminKey: key, waveToken: 'abc',
    databaseUrl: 'postgresql://localhost/facturations', businessId: 'business-one',
    browserOrigin: '', totpEncryptionKeyHex: '', integrationEnabled: false,
    integrationWritesEnabled: false, integrationIssuer: '', integrationAudience: '', integrationSecret: '',
    stripeWebhookSecret: '', stripeAllowTestMode: false, stripeSecretKey: '', receiptVault: null,
  });
});

test('rejects invalid ports, weak admin keys and incomplete database configuration', () => {
  for (const port of ['-1', 'abc', '65536', '3.5', ' 3']) {
    assert.throws(() => loadConfig({ PORT: port }), /PORT/);
  }
  assert.throws(() => loadConfig({ TAKATAK_ADMIN_KEY: 'short' }), /TAKATAK_ADMIN_KEY/);
  assert.throws(() => loadConfig({ FACTURATIONS_DATABASE_URL: 'postgres://localhost/test' }), /FACTURATIONS_BUSINESS_ID/);
  assert.throws(() => loadConfig({ WAVE_BUSINESS_ID: 'one' }), /FACTURATIONS_DATABASE_URL/);
  assert.throws(() => loadConfig({ FACTURATIONS_DATABASE_URL: 'https://example.test', WAVE_BUSINESS_ID: 'one' }), /PostgreSQL/);
});

test('starts on its own business ID with no Wave variable at all', () => {
  const config = loadConfig({ FACTURATIONS_DATABASE_URL: 'postgresql://localhost/facturations',
    FACTURATIONS_BUSINESS_ID: ' own-business ' });
  assert.equal(config.businessId, 'own-business');
  assert.equal(config.waveToken, '');
});

test('prefers FACTURATIONS_BUSINESS_ID over the legacy Wave fallback', () => {
  const config = loadConfig({ FACTURATIONS_DATABASE_URL: 'postgresql://localhost/facturations',
    FACTURATIONS_BUSINESS_ID: 'own-business', WAVE_BUSINESS_ID: 'legacy-wave-business' });
  assert.equal(config.businessId, 'own-business');
  const legacyOnly = loadConfig({ FACTURATIONS_DATABASE_URL: 'postgresql://localhost/facturations',
    WAVE_BUSINESS_ID: 'legacy-wave-business' });
  assert.equal(legacyOnly.businessId, 'legacy-wave-business');
});

test('production loads with FACTURATIONS_BUSINESS_ID and zero Wave variables', () => {
  const config = loadConfig({
    NODE_ENV: 'production',
    PORT: '3000',
    FACTURATIONS_DATABASE_URL: 'postgresql://db.example.test/facturations',
    FACTURATIONS_BUSINESS_ID: 'own-business',
    FACTURATIONS_PUBLIC_ORIGIN: 'https://facturations.example.test',
    FACTURATIONS_TOTP_ENCRYPTION_KEY: 'ab'.repeat(32),
    FACTURATIONS_TRUST_PROXY: '1',
  });
  assert.equal(config.businessId, 'own-business');
  assert.equal(config.waveToken, '');
});

test('missing diagnosis accepts the legacy Wave business ID as configured', () => {
  const missing = missingConfigVariables({ NODE_ENV: 'production', WAVE_BUSINESS_ID: 'legacy-wave-business' });
  assert.ok(!missing.includes('FACTURATIONS_BUSINESS_ID'));
  assert.ok(missing.includes('FACTURATIONS_DATABASE_URL'));
});

test('browser login requires paired strong secret, dedicated database and exact HTTPS origin', () => {
  const secret = 'ab'.repeat(32); // Synthetic fixture only.
  const valid = loadConfig({ ...base, FACTURATIONS_PUBLIC_ORIGIN: 'https://facturations.example.test',
    FACTURATIONS_TOTP_ENCRYPTION_KEY: secret });
  assert.equal(valid.browserOrigin, 'https://facturations.example.test');
  assert.equal(valid.totpEncryptionKeyHex, secret);
  assert.throws(() => loadConfig({ ...base, FACTURATIONS_PUBLIC_ORIGIN: 'https://facturations.example.test' }), /configured together/);
  assert.throws(() => loadConfig({ ...base, FACTURATIONS_TOTP_ENCRYPTION_KEY: secret }), /configured together/);
  assert.throws(() => loadConfig({ FACTURATIONS_PUBLIC_ORIGIN: 'https://facturations.example.test',
    FACTURATIONS_TOTP_ENCRYPTION_KEY: secret }), /dedicated database/);
  for (const origin of ['http://facturations.example.test', 'https://facturations.example.test/path',
    'https://facturations.example.test?x=1', 'https://user:pass@facturations.example.test',
    'https://facturations.example.test/', 'not-a-url']) {
    assert.throws(() => loadConfig({ ...base, FACTURATIONS_PUBLIC_ORIGIN: origin,
      FACTURATIONS_TOTP_ENCRYPTION_KEY: secret }), /HTTPS origin/);
  }
  assert.throws(() => loadConfig({ ...base, FACTURATIONS_PUBLIC_ORIGIN: 'https://facturations.example.test',
    FACTURATIONS_TOTP_ENCRYPTION_KEY: 'abc' }), /32 bytes/);
});


test('production fails closed unless the dedicated database and HTTPS browser security are complete', () => {
  const secret = 'ab'.repeat(32);
  const production = {
    NODE_ENV: 'production',
    PORT: '3000',
    FACTURATIONS_DATABASE_URL: 'postgresql://db.example.test/facturations',
    FACTURATIONS_BUSINESS_ID: 'business-one',
    FACTURATIONS_PUBLIC_ORIGIN: 'https://facturations.example.test',
    FACTURATIONS_TOTP_ENCRYPTION_KEY: secret,
    FACTURATIONS_TRUST_PROXY: '1',
  };
  assert.equal(loadConfig(production).browserOrigin, 'https://facturations.example.test');
  assert.equal(loadConfig(production).trustProxy, true);
  assert.throws(() => loadConfig({
    ...production,
    TAKATAK_ADMIN_KEY: 'k'.repeat(48),
  }), /forbids TAKATAK_ADMIN_KEY/);
  assert.throws(() => loadConfig({ ...production, FACTURATIONS_TRUST_PROXY: '' }), /TRUST_PROXY/);
  assert.throws(() => loadConfig({ ...production, FACTURATIONS_TRUST_PROXY: 'yes' }), /TRUST_PROXY/);
  assert.throws(() => loadConfig({ NODE_ENV: 'production' }), /Production requires/);
  assert.throws(() => loadConfig({ ...production, PORT: '0' }), /Production PORT/);
  assert.throws(() => loadConfig({
    ...production,
    FACTURATIONS_PUBLIC_ORIGIN: 'https://localhost',
  }), /loopback/);
  assert.throws(() => loadConfig({ ...production, NODE_ENV: 'preview' }), /NODE_ENV/);
});


test('TAKATAK integration is explicit, paired and fail-closed', () => {
  const env = {
    ...base,
    FACTURATIONS_INTEGRATION_ENABLED: '1',
    FACTURATIONS_INTEGRATION_ISSUER: 'https://identity.takatak.ca',
    FACTURATIONS_INTEGRATION_AUDIENCE: 'facturations',
    FACTURATIONS_INTEGRATION_HMAC_SECRET: 'z'.repeat(48),
  };
  const config = loadConfig(env);
  assert.equal(config.integrationEnabled, true);
  assert.equal(config.integrationWritesEnabled, false);
  assert.equal(config.integrationIssuer, 'https://identity.takatak.ca');
  assert.equal(config.integrationAudience, 'facturations');
  assert.equal(config.integrationSecret, 'z'.repeat(48));

  const writes = loadConfig({
    ...env,
    FACTURATIONS_INTEGRATION_WRITES_ENABLED: '1',
  });
  assert.equal(writes.integrationWritesEnabled, true);

  assert.throws(() => loadConfig({
    ...base,
    FACTURATIONS_INTEGRATION_WRITES_ENABLED: '1',
  }), /writes require FACTURATIONS_INTEGRATION_ENABLED/);
  assert.throws(() => loadConfig({
    ...env,
    FACTURATIONS_INTEGRATION_WRITES_ENABLED: 'yes',
  }), /INTEGRATION_WRITES_ENABLED/);

  assert.throws(() => loadConfig({
    ...base,
    FACTURATIONS_INTEGRATION_ENABLED: 'yes',
  }), /INTEGRATION_ENABLED/);
  assert.throws(() => loadConfig({
    ...base,
    FACTURATIONS_INTEGRATION_ISSUER: 'https://identity.takatak.ca',
  }), /require FACTURATIONS_INTEGRATION_ENABLED/);
  assert.throws(() => loadConfig({
    ...base,
    FACTURATIONS_INTEGRATION_ENABLED: '1',
    FACTURATIONS_INTEGRATION_ISSUER: 'https://identity.takatak.ca',
    FACTURATIONS_INTEGRATION_AUDIENCE: 'facturations',
    FACTURATIONS_INTEGRATION_HMAC_SECRET: 'short',
  }), /32\+ character HMAC secret/);
  assert.throws(() => loadConfig({
    FACTURATIONS_INTEGRATION_ENABLED: '1',
    FACTURATIONS_INTEGRATION_ISSUER: 'https://identity.takatak.ca',
    FACTURATIONS_INTEGRATION_AUDIENCE: 'facturations',
    FACTURATIONS_INTEGRATION_HMAC_SECRET: 'z'.repeat(48),
  }), /dedicated database and business ID/);
});


test('Stripe test-mode payments cannot be enabled on a production instance', () => {
  const endpointSecret = 'whsec_' + 'a'.repeat(32);
  const configured = {
    FACTURATIONS_DATABASE_URL: 'postgresql://db.example.test/facturations',
    WAVE_BUSINESS_ID: 'business-one',
    FACTURATIONS_STRIPE_WEBHOOK_SECRET: endpointSecret,
    FACTURATIONS_STRIPE_ALLOW_TEST_MODE: '1',
  };
  assert.equal(loadConfig({ ...configured, NODE_ENV: 'test' }).stripeAllowTestMode, true);
  assert.equal(loadConfig({ ...configured, NODE_ENV: 'development' }).stripeAllowTestMode, true);
  const production = {
    ...configured,
    NODE_ENV: 'production',
    PORT: '3000',
    FACTURATIONS_PUBLIC_ORIGIN: 'https://facturations.example.test',
    FACTURATIONS_TOTP_ENCRYPTION_KEY: 'ab'.repeat(32),
    FACTURATIONS_TRUST_PROXY: '1',
  };
  assert.throws(
    () => loadConfig(production),
    /Production forbids FACTURATIONS_STRIPE_ALLOW_TEST_MODE=1/
  );
  assert.equal(
    loadConfig({ ...production, FACTURATIONS_STRIPE_ALLOW_TEST_MODE: '' }).stripeAllowTestMode,
    false
  );
});

test('names every missing production variable without echoing any value', () => {
  const secretUrl = 'postgresql://facturations_app:do-not-print@db.internal/facturations';
  const env = { NODE_ENV: 'production', FACTURATIONS_DATABASE_URL: secretUrl,
    FACTURATIONS_INTEGRATION_ENABLED: '1', FACTURATIONS_INTEGRATION_ISSUER: 'takatak-v1-staging' };
  assert.deepEqual(missingConfigVariables(env), ['FACTURATIONS_BUSINESS_ID', 'FACTURATIONS_PUBLIC_ORIGIN',
    'FACTURATIONS_TOTP_ENCRYPTION_KEY', 'FACTURATIONS_TRUST_PROXY',
    'FACTURATIONS_INTEGRATION_AUDIENCE', 'FACTURATIONS_INTEGRATION_HMAC_SECRET']);
  assert.throws(() => loadConfigWithDiagnosis(env), (error) => {
    assert.match(error.message, /\(missing: FACTURATIONS_BUSINESS_ID, FACTURATIONS_PUBLIC_ORIGIN, /);
    assert.doesNotMatch(error.message, /do-not-print|db\.internal|takatak-v1-staging/);
    return true;
  });
});

test('diagnosis leaves valid configs and value errors unchanged', () => {
  assert.deepEqual(missingConfigVariables({}), []);
  assert.deepEqual(loadConfigWithDiagnosis(base), loadConfig(base));
  assert.throws(() => loadConfigWithDiagnosis({ PORT: 'abc' }),
    { message: 'PORT must be an integer from 0 to 65535' });
});

test('receipt vault configuration is optional, all-or-nothing and keeps keys as buffers',()=>{
  const env={...base,FACTURATIONS_PUBLIC_ORIGIN:'https://facturations.example.test',
    FACTURATIONS_TOTP_ENCRYPTION_KEY:'ab'.repeat(32),
    FACTURATIONS_RECEIPT_VAULT_DIRECTORY:'/var/lib/facturations/receipts',
    FACTURATIONS_RECEIPT_VAULT_KEYS_JSON:JSON.stringify({k1:'cd'.repeat(32)}),
    FACTURATIONS_RECEIPT_VAULT_ACTIVE_KEY_ID:'k1',FACTURATIONS_RECEIPT_VAULT_PERSISTENCE_ACK:'1'};
  const config=loadConfig(env);
  assert.equal(config.receiptVault.directory,'/var/lib/facturations/receipts');
  assert.equal(config.receiptVault.activeKeyId,'k1');
  assert.ok(Buffer.isBuffer(config.receiptVault.keys.k1));
  assert.equal(config.receiptVault.keys.k1.length,32);
  assert.throws(()=>loadConfig({...env,FACTURATIONS_RECEIPT_VAULT_PERSISTENCE_ACK:''}),/Receipt vault requires/);
  assert.throws(()=>loadConfig({...env,FACTURATIONS_RECEIPT_VAULT_DIRECTORY:''}),/Receipt vault requires/);
  assert.throws(()=>loadConfig({...env,FACTURATIONS_RECEIPT_VAULT_DIRECTORY:'relative/path'}),/Receipt vault requires/);
  assert.throws(()=>loadConfig({...env,FACTURATIONS_RECEIPT_VAULT_KEYS_JSON:'not-json'}),/JSON object/);
  assert.throws(()=>loadConfig({...env,FACTURATIONS_RECEIPT_VAULT_KEYS_JSON:JSON.stringify({k1:'short'})}),/invalid key/);
  assert.throws(()=>loadConfig({...env,FACTURATIONS_RECEIPT_VAULT_ACTIVE_KEY_ID:'missing'}),/absent from the keyring/);
});
