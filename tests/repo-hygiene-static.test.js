'use strict';
// Hygiène du dépôt public (AGENTS.md : aucun identifiant, aucune donnée client, aucun courriel réel, aucun jeton ni
// URL privée dans le code, les fixtures, la doc). Analyse tous les fichiers suivis par git (hors verrou npm) :
// clés privées, jetons (GitHub, Slack, AWS, Stripe live, webhook), Bearer longs, URL PostgreSQL à mot de passe vers un
// hôte non local/synthétique, courriels hors domaines synthétiques, fichiers de secrets ou de sauvegarde suivis.
// Heuristique : ne remplace pas une analyse de secrets dédiée ni la purge de l'historique git.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

// Ce fichier est exclu de l'analyse : il contient volontairement des échantillons pour le test du détecteur.
const root = path.join(__dirname, '..');
const files = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' }).split('\0').filter(Boolean).filter((f) => f !== 'package-lock.json' && f !== 'tests/repo-hygiene-static.test.js');

const PATTERNS = {
  'clé privée': /-----BEGIN (?:RSA |EC |OPENSSH |DSA |PGP )?PRIVATE KEY-----/,
  'jeton GitHub': /\bgh[pousr]_[A-Za-z0-9]{30,}\b/,
  'jeton Slack': /\bxox[abprs]-[A-Za-z0-9-]{10,}/,
  'clé AWS': /\bAKIA[0-9A-Z]{16}\b/,
  'clé Stripe live': /\b[sr]k_live_[A-Za-z0-9]{10,}/,
  'secret webhook': /\bwhsec_[A-Za-z0-9]{16,}/,
  'Bearer long': /\bBearer [A-Za-z0-9._-]{30,}/,
  'URL PostgreSQL à mot de passe hors hôte local/synthétique': /postgres(?:ql)?:\/\/[^\s:@\/]+:[^\s@\/]+@(?!127\.0\.0\.1|localhost|(?:[a-z0-9-]+\.)*(?:example\.test|test|invalid|internal)\b)[^\s\/'"`]+/,
};
const EMAIL = /\b[A-Za-z0-9._%+-]+@([A-Za-z0-9.-]+\.[A-Za-z]{2,})\b/g;
const SYNTHETIC_DOMAIN = /^(example\.(test|com|org)|(?:[a-z0-9-]+\.)*example\.test|localhost|(?:[a-z0-9-]+\.)*(?:test|invalid|internal)|users\.noreply\.github\.com|noreply\.github\.com|anthropic\.com)$/i;
// Exception écrite et datée : courriel du compte Wave historique cité dans la carte de migration Wave (décision du
// 2026-12-04). À réviser/retirer par Matt ; la purge de l'historique git est une décision distincte.
const EMAIL_EXCEPTIONS = new Set(['docs/CARTE-WAVE-2026-12-04.md']);
const FORBIDDEN_TRACKED = /(^|\/)(\.env(\..*)?|.*\.(pem|key|p12|pfx|dump|bak|sql\.gz|sqlite3?))$/i;

const findings = (name, text) => {
  const out = [];
  for (const [label, re] of Object.entries(PATTERNS)) if (re.test(text)) out.push(`${name}: ${label}`);
  for (const m of text.replace(/:\/\/[^\s:@\/]+:[^\s@\/]+@/g, '://').matchAll(EMAIL)) if (!SYNTHETIC_DOMAIN.test(m[1])) out.push(`${name}: courriel hors domaine synthétique (${m[1]})`);
  return out;
};

test('aucun secret, jeton, URL privée ni courriel réel dans les fichiers suivis', () => {
  assert.ok(files.length >= 400, `fichiers suivis: ${files.length}`);
  const bad = [];
  for (const f of files) {
    let text;
    try { text = fs.readFileSync(path.join(root, f), 'utf8'); } catch { continue; }
    if (text.includes('\u0000')) continue;
    for (const line of findings(f, text)) if (!(EMAIL_EXCEPTIONS.has(f) && /courriel hors domaine/.test(line))) bad.push(line);
  }
  assert.deepEqual([...new Set(bad)], []);
});

test('aucun fichier de secrets, de clé ou de sauvegarde n\'est suivi (.env.example exclu)', () => {
  assert.deepEqual(files.filter((f) => FORBIDDEN_TRACKED.test(f) && !/\.env\.example$/.test(f)), []);
});

test('l\'exception de courriel est unique, existante et toujours nécessaire', () => {
  for (const f of EMAIL_EXCEPTIONS) {
    assert.ok(files.includes(f), `${f} doit exister`);
    assert.ok(findings(f, fs.readFileSync(path.join(root, f), 'utf8')).some((l) => /courriel hors domaine/.test(l)), `${f}: exception inutile, la retirer`);
  }
  assert.equal(EMAIL_EXCEPTIONS.size, 1);
});

test('le détecteur n\'est pas vacueux', () => {
  assert.equal(findings('x', '-----BEGIN PRIVATE KEY-----').length, 1);
  assert.equal(findings('x', 'token ghp_' + 'a'.repeat(36)).length, 1);
  assert.equal(findings('x', 'postgres://u:p@db.prod.acme.io/x').length, 1);
  assert.equal(findings('x', 'postgres://u:p@127.0.0.1/x postgresql://u:p@db.example.test/x').length, 0);
  assert.equal(findings('x', 'écrire à jean@client-reel.ca').length, 1);
  assert.equal(findings('x', 'a@example.test b@x.invalid c@db.internal').length, 0);
  assert.ok(FORBIDDEN_TRACKED.test('prod.pem') && FORBIDDEN_TRACKED.test('.env') && !FORBIDDEN_TRACKED.test('src/env-doc.js'));
});
