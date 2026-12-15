'use strict';
// Garde statique : tout point d'entrée HTTP qui vérifie un identifiant (mot de passe + TOTP du personnel,
// lien d'accès client) est limité ou fondé sur un secret fort à usage unique ; la récupération MFA et
// les invitations du personnel n'ont AUCUN point d'entrée HTTP. Sans base, sans réseau. Ne remplace pas
// les tests d'intégration du limiteur (login-attempt-limit.integration.test.js) ni un essai sur le proxy réel.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const srcFiles = ['app.js', ...fs.readdirSync(path.join(root, 'src')).filter((f) => f.endsWith('.js')).map((f) => `src/${f}`)];
const text = Object.fromEntries(srcFiles.map((f) => [f, read(f)]));

// Appelants (hors magasins) d'une méthode de vérification d'identifiant.
function callers(method) {
  return srcFiles.filter((f) => !/-store\.js$/.test(f) && new RegExp(`\\.${method}\\s*\\(`).test(text[f]));
}

test('mot de passe + TOTP : un seul appelant HTTP, limiteur réservé AVANT, 429, remise à zéro après succès', () => {
  assert.deepEqual(callers('authenticateWithTotp'), ['src/browser-staff-login.js']);
  const s = text['src/browser-staff-login.js'];
  const reserve = s.indexOf('attemptLimit.reserve(');
  const auth = s.indexOf('staffAuthStore.authenticateWithTotp(');
  const reset = s.indexOf('attemptLimit.reset(');
  assert.ok(reserve > 0 && auth > reserve && reset > auth, 'ordre reserve → authenticate → reset');
  assert.match(s, /429/);
  assert.match(s, /typeof attemptLimit\.reserve !== 'function'/, 'refus de se brancher sans limiteur');
  assert.match(text['app.js'], /attachBrowserStaffLogin\(server, \{[^}]*attemptLimit/);
});

test('lien d\'accès client : secret de 256 bits, haché, à usage unique, expirant ; un seul appelant HTTP', () => {
  assert.deepEqual(callers('redeemAccessLink'), ['src/browser-client-portal.js']);
  const s = text['src/client-portal-auth-store.js'];
  assert.match(s, /randomBytes\(32\)/);
  assert.match(s, /createHash\('sha256'\)/);
  assert.match(s, /consumed_at/);
  assert.match(s, /expires_at/);
  assert.match(s, /revoked_at/);
  // Le jeton n'est jamais journalisé ni stocké en clair : seule l'empreinte va en base.
  assert.match(s, /token_hash/);
});

test('récupération MFA et invitations du personnel : aucun point d\'entrée HTTP', () => {
  for (const mod of ['mfa-recovery-store', 'staff-invitation-store']) {
    const users = srcFiles.filter((f) => f !== `src/${mod}.js` && new RegExp(`require\\(['"]\\.{1,2}/(src/)?${mod}['"]\\)`).test(text[f]));
    assert.deepEqual(users, [], `${mod} ne doit pas être chargé par le serveur HTTP`);
  }
});

test('le détecteur n\'est pas vacueux', () => {
  assert.ok(callers('authenticateWithTotp').length === 1);
  assert.ok(text['src/browser-staff-login.js'].indexOf('attemptLimit.reserve(') < text['src/browser-staff-login.js'].indexOf('authenticateWithTotp('));
  const fake = 'await x.authenticateWithTotp(f); await attemptLimit.reserve(e);';
  assert.ok(fake.indexOf('attemptLimit.reserve(') > fake.indexOf('authenticateWithTotp('), 'un ordre inversé serait détecté');
});
