'use strict';

const path = require('node:path');

const DEFAULT_PORT = 3000;

function loadConfig(env = process.env) {
  const nodeEnv = (env.NODE_ENV || 'development').trim();
  if (!['development', 'test', 'production'].includes(nodeEnv)) {
    throw new Error('NODE_ENV must be development, test or production');
  }

  const productionMode = nodeEnv === 'production';
  const rawTrustProxy = (env.FACTURATIONS_TRUST_PROXY || '').trim();
  if (rawTrustProxy && rawTrustProxy !== '1') {
    throw new Error('FACTURATIONS_TRUST_PROXY must be 1 when enabled');
  }
  const trustProxy = rawTrustProxy === '1';

  const rawPort = env.PORT || String(DEFAULT_PORT);
  if (!/^\d{1,5}$/.test(rawPort)) {
    throw new Error('PORT must be an integer from 0 to 65535');
  }
  const port = Number(rawPort);
  if (port < 0 || port > 65535) throw new Error('PORT must be an integer from 0 to 65535');

  const adminKey = env.TAKATAK_ADMIN_KEY || '';
  if (adminKey && adminKey.length < 32) {
    throw new Error('TAKATAK_ADMIN_KEY must contain at least 32 characters');
  }
  const databaseUrl = (env.FACTURATIONS_DATABASE_URL || '').trim();
  // The application is independent from Wave (decision 2026-12-04): its tenant
  // scope is its own FACTURATIONS_BUSINESS_ID and no Wave variable is required
  // to start. WAVE_BUSINESS_ID stays accepted as a legacy fallback only, so a
  // dedicated database created before the rename keeps its existing scope.
  const businessId = (env.FACTURATIONS_BUSINESS_ID || '').trim() ||
    (env.WAVE_BUSINESS_ID || '').trim();
  if (Boolean(databaseUrl) !== Boolean(businessId)) {
    throw new Error('FACTURATIONS_DATABASE_URL and FACTURATIONS_BUSINESS_ID must be configured together');
  }
  if (businessId.length > 200) throw new Error('FACTURATIONS_BUSINESS_ID is too long');
  if (databaseUrl && !/^postgres(?:ql)?:\/\//.test(databaseUrl)) {
    throw new Error('FACTURATIONS_DATABASE_URL must be a PostgreSQL URL');
  }

  const rawIntegrationEnabled = (env.FACTURATIONS_INTEGRATION_ENABLED || '').trim();
  if (rawIntegrationEnabled && rawIntegrationEnabled !== '1') {
    throw new Error('FACTURATIONS_INTEGRATION_ENABLED must be 1 when enabled');
  }
  const integrationEnabled = rawIntegrationEnabled === '1';
  const rawIntegrationWritesEnabled =
    (env.FACTURATIONS_INTEGRATION_WRITES_ENABLED || '').trim();
  if (rawIntegrationWritesEnabled && rawIntegrationWritesEnabled !== '1') {
    throw new Error('FACTURATIONS_INTEGRATION_WRITES_ENABLED must be 1 when enabled');
  }
  const integrationWritesEnabled = rawIntegrationWritesEnabled === '1';
  if (integrationWritesEnabled && !integrationEnabled) {
    throw new Error('Facturations integration writes require FACTURATIONS_INTEGRATION_ENABLED=1');
  }
  const integrationIssuer = (env.FACTURATIONS_INTEGRATION_ISSUER || '').trim();
  const integrationAudience = (env.FACTURATIONS_INTEGRATION_AUDIENCE || '').trim();
  const integrationSecret = env.FACTURATIONS_INTEGRATION_HMAC_SECRET || '';
  if (integrationEnabled) {
    if (!databaseUrl || !businessId) {
      throw new Error('Facturations integration requires dedicated database and business ID');
    }
    if (!integrationIssuer || integrationIssuer.length > 200 ||
        !integrationAudience || integrationAudience.length > 200 ||
        integrationSecret.length < 32) {
      throw new Error('Facturations integration issuer, audience and 32+ character HMAC secret are required');
    }
  } else if (integrationIssuer || integrationAudience || integrationSecret) {
    throw new Error('Facturations integration credentials require FACTURATIONS_INTEGRATION_ENABLED=1');
  }

  const stripeWebhookSecret = (env.FACTURATIONS_STRIPE_WEBHOOK_SECRET || '').trim();
  if (stripeWebhookSecret) {
    if (!databaseUrl || !businessId) {
      throw new Error('FACTURATIONS_STRIPE_WEBHOOK_SECRET requires the dedicated database and business ID');
    }
    if (!/^whsec_[A-Za-z0-9+/=_-]{24,}$/.test(stripeWebhookSecret)) {
      throw new Error('FACTURATIONS_STRIPE_WEBHOOK_SECRET must be a Stripe endpoint secret (whsec_...)');
    }
  }
  // Test-mode Stripe events are refused unless this staging-only switch is set.
  const rawTestMode = (env.FACTURATIONS_STRIPE_ALLOW_TEST_MODE || '').trim();
  if (rawTestMode && rawTestMode !== '1') {
    throw new Error('FACTURATIONS_STRIPE_ALLOW_TEST_MODE must be 1 or unset');
  }
  if (rawTestMode && !stripeWebhookSecret) {
    throw new Error('FACTURATIONS_STRIPE_ALLOW_TEST_MODE requires FACTURATIONS_STRIPE_WEBHOOK_SECRET');
  }
  const stripeAllowTestMode = rawTestMode === '1';
  // Server-side key used ONLY to create Checkout Sessions (no charge is made by
  // creating one). Use a restricted key (rk_) limited to Checkout Sessions write.
  const stripeSecretKey = (env.FACTURATIONS_STRIPE_SECRET_KEY || '').trim();
  if (stripeSecretKey) {
    const match = /^(?:sk|rk)_(live|test)_[A-Za-z0-9]{16,}$/.exec(stripeSecretKey);
    if (!match) throw new Error('FACTURATIONS_STRIPE_SECRET_KEY must be a Stripe secret or restricted key');
    if (!stripeWebhookSecret) throw new Error('FACTURATIONS_STRIPE_SECRET_KEY requires FACTURATIONS_STRIPE_WEBHOOK_SECRET');
    if (match[1] === 'test' && !stripeAllowTestMode) {
      throw new Error('A Stripe test key requires FACTURATIONS_STRIPE_ALLOW_TEST_MODE=1 (staging only)');
    }
  }
  const browserOrigin = (env.FACTURATIONS_PUBLIC_ORIGIN || '').trim();

  // Receipt vault is optional and fail-closed. The directory must be a mounted,
  // persistent private volume in production; keys stay only in the private env.
  const receiptVaultDirectory=(env.FACTURATIONS_RECEIPT_VAULT_DIRECTORY||'').trim();
  const receiptVaultKeysRaw=(env.FACTURATIONS_RECEIPT_VAULT_KEYS_JSON||'').trim();
  const receiptVaultActiveKeyId=(env.FACTURATIONS_RECEIPT_VAULT_ACTIVE_KEY_ID||'').trim();
  const receiptVaultPersistenceAck=(env.FACTURATIONS_RECEIPT_VAULT_PERSISTENCE_ACK||'').trim();
  const receiptVaultConfigured=Boolean(receiptVaultDirectory||receiptVaultKeysRaw||receiptVaultActiveKeyId||receiptVaultPersistenceAck);
  let receiptVault=null;
  if(receiptVaultConfigured){
    if(!receiptVaultDirectory||!path.isAbsolute(receiptVaultDirectory)||
       !receiptVaultKeysRaw||!receiptVaultActiveKeyId||receiptVaultPersistenceAck!=='1'||!databaseUrl||!browserOrigin){
      throw new Error('Receipt vault requires an absolute private directory, keyring, active key, dedicated DB and HTTPS browser origin');
    }
    let parsedKeys;
    try{parsedKeys=JSON.parse(receiptVaultKeysRaw);}catch{throw new Error('FACTURATIONS_RECEIPT_VAULT_KEYS_JSON must be a JSON object');}
    if(!parsedKeys||typeof parsedKeys!=='object'||Array.isArray(parsedKeys)||Object.keys(parsedKeys).length<1||Object.keys(parsedKeys).length>8){
      throw new Error('FACTURATIONS_RECEIPT_VAULT_KEYS_JSON must contain 1 to 8 keys');
    }
    const keys=Object.create(null);
    for(const [id,hex] of Object.entries(parsedKeys)){
      if(!/^[A-Za-z0-9._-]{1,64}$/.test(id)||typeof hex!=='string'||!/^[a-f0-9]{64}$/i.test(hex)){
        throw new Error('Receipt vault keyring contains an invalid key');
      }
      keys[id]=Buffer.from(hex,'hex');
    }
    if(!Object.hasOwn(keys,receiptVaultActiveKeyId)){
      throw new Error('Receipt vault active key ID is absent from the keyring');
    }
    receiptVault=Object.freeze({directory:receiptVaultDirectory,keys:Object.freeze(keys),activeKeyId:receiptVaultActiveKeyId});
  }
  // Test-mode events must never become payment evidence in production,
  // even if the staging-only environment switch was accidentally copied.
  if (productionMode && stripeAllowTestMode) {
    throw new Error('Production forbids FACTURATIONS_STRIPE_ALLOW_TEST_MODE=1');
  }

  // Browser login is opt-in and fails closed unless its separate encryption key,
  // a dedicated database and exact external HTTPS origin are ALL configured.
  const totpEncryptionKeyHex = (env.FACTURATIONS_TOTP_ENCRYPTION_KEY || '').trim();
  if (Boolean(browserOrigin) !== Boolean(totpEncryptionKeyHex)) {
    throw new Error('FACTURATIONS_PUBLIC_ORIGIN and FACTURATIONS_TOTP_ENCRYPTION_KEY must be configured together');
  }
  if (browserOrigin) {
    let parsed;
    try { parsed = new URL(browserOrigin); }
    catch { throw new Error('FACTURATIONS_PUBLIC_ORIGIN must be an exact HTTPS origin'); }
    if (parsed.protocol !== 'https:' || parsed.origin !== browserOrigin ||
        parsed.username || parsed.password || parsed.search || parsed.hash || !databaseUrl) {
      throw new Error('FACTURATIONS_PUBLIC_ORIGIN must be an exact HTTPS origin with a dedicated database');
    }
    if (!/^[a-f0-9]{64}$/i.test(totpEncryptionKeyHex)) {
      throw new Error('FACTURATIONS_TOTP_ENCRYPTION_KEY must be 32 bytes encoded as hex');
    }
  }

  if (nodeEnv === 'production') {
    if (adminKey) {
      throw new Error('Production forbids TAKATAK_ADMIN_KEY legacy shared-key access');
    }
    if (port === 0) throw new Error('Production PORT must not be zero');
    if (!databaseUrl || !businessId) {
      throw new Error('Production requires the dedicated Facturations database and business ID');
    }
    if (!browserOrigin || !totpEncryptionKeyHex) {
      throw new Error('Production requires HTTPS browser origin and TOTP encryption key');
    }
    if (!trustProxy) {
      throw new Error('Production requires FACTURATIONS_TRUST_PROXY=1 behind the dedicated HTTPS reverse proxy');
    }
    const hostname = new URL(browserOrigin).hostname.toLowerCase();
    if (hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1') {
      throw new Error('Production browser origin must not use a loopback hostname');
    }
  }

  return Object.freeze({
    nodeEnv,
    productionMode,
    trustProxy,
    port,
    adminKey,
    waveToken: (env.WAVE_ACCESS_TOKEN || '').trim(),
    databaseUrl,
    businessId,
    browserOrigin,
    totpEncryptionKeyHex,
    integrationEnabled,
    integrationWritesEnabled,
    integrationIssuer,
    integrationAudience,
    integrationSecret,
    stripeWebhookSecret,
    stripeAllowTestMode,
    stripeSecretKey,
    receiptVault,
  });
}

// Names (never values) of the variables a deployment still lacks, so a failed
// start shows every missing setting in the host's logs at once.
function missingConfigVariables(env = process.env) {
  const blank = name => !String(env[name] || '').trim();
  const missing = [];
  const required = [];
  if ((env.NODE_ENV || '').trim() === 'production') {
    required.push('FACTURATIONS_DATABASE_URL', 'FACTURATIONS_PUBLIC_ORIGIN',
      'FACTURATIONS_TOTP_ENCRYPTION_KEY', 'FACTURATIONS_TRUST_PROXY');
  }
  if ((env.FACTURATIONS_INTEGRATION_ENABLED || '').trim()) {
    required.push('FACTURATIONS_DATABASE_URL', 'FACTURATIONS_INTEGRATION_ISSUER',
      'FACTURATIONS_INTEGRATION_AUDIENCE', 'FACTURATIONS_INTEGRATION_HMAC_SECRET');
  }
  for (const name of required) {
    if (blank(name) && !missing.includes(name)) missing.push(name);
  }
  // The business ID heads the list when it is required: either the production
  // set or the integration set needs it, and the legacy Wave fallback counts.
  const businessIdRequired = (env.NODE_ENV || '').trim() === 'production' ||
    Boolean((env.FACTURATIONS_INTEGRATION_ENABLED || '').trim());
  if (businessIdRequired && blank('FACTURATIONS_BUSINESS_ID') && blank('WAVE_BUSINESS_ID')) {
    missing.unshift('FACTURATIONS_BUSINESS_ID');
  }
  return missing;
}

function loadConfigWithDiagnosis(env = process.env) {
  try {
    return loadConfig(env);
  } catch (error) {
    const missing = missingConfigVariables(env);
    if (missing.length) error.message += ` (missing: ${missing.join(', ')})`;
    throw error;
  }
}

module.exports = { loadConfig, loadConfigWithDiagnosis, missingConfigVariables };
