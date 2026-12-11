'use strict';
// Hygiène du conteneur et des fichiers d'exclusion : le Dockerfile n'embarque que le code d'exécution (liste
// explicite, pas de `COPY . .`), tourne sans privilèges (USER node), ne définit aucun secret en ENV/ARG, et
// .gitignore/.dockerignore excluent les fichiers de secrets. Analyse statique : ne prouve pas l'image construite.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const lines = (t) => t.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
const docker = lines(read('Dockerfile'));
const SECRETISH = /(SECRET|TOKEN|PASSWORD|PASSWD|API_?KEY|PRIVATE|DATABASE_URL|WAVE_ACCESS|SMTP_PASS|WEBHOOK)/i;
const ALLOWED_COPY = new Set(['package.json package-lock.json ./', 'app.js ./', 'src ./src', 'db ./db', 'ops ./ops', 'scripts ./scripts']);

const copyViolations = (ls) => ls.filter((l) => /^(COPY|ADD)\s/i.test(l)).map((l) => l.replace(/^(COPY|ADD)\s+/i, '')).filter((a) => !ALLOWED_COPY.has(a));
const envViolations = (ls) => ls.filter((l) => /^(ENV|ARG)\s/i.test(l) && SECRETISH.test(l));

test('Dockerfile : COPY limité à une liste explicite de code d\'exécution, sources existantes', () => {
  assert.deepEqual(copyViolations(docker), []);
  for (const a of ALLOWED_COPY) for (const src of a.split(' ').slice(0, -1)) assert.ok(fs.existsSync(path.join(root, src)), `${src} doit exister`);
  assert.ok(docker.some((l) => /^COPY\s/i.test(l)));
});

test('Dockerfile : utilisateur non privilégié, dépendances de production seulement, aucun secret en ENV/ARG', () => {
  const users = docker.filter((l) => /^USER\s/i.test(l));
  assert.equal(users.at(-1), 'USER node');
  assert.ok(docker.indexOf('USER node') > docker.findIndex((l) => /apt-get install/.test(l)), 'USER node après les installations système');
  assert.ok(docker.some((l) => /npm ci --omit=dev/.test(l)));
  assert.ok(docker.some((l) => /^ENV\s+NODE_ENV=production/.test(l)));
  assert.deepEqual(envViolations(docker), []);
  assert.ok(docker.some((l) => /^FROM\s+node:\d+/.test(l)), 'image de base à version majeure fixée');
});

test('.gitignore et .dockerignore excluent .env, clés et certificats ; .env.example reste suivi', () => {
  const gi = lines(read('.gitignore'));
  for (const p of ['.env', '.env.*', '!.env.example', '*.pem', '*.key', '*.p12', '*.pfx', 'node_modules/']) assert.ok(gi.includes(p), `.gitignore: ${p}`);
  const di = lines(read('.dockerignore'));
  for (const p of ['.git', 'node_modules', 'tests', 'docs', '.env', '.env.*', '*.pem', '*.key']) assert.ok(di.includes(p), `.dockerignore: ${p}`);
});

test('le détecteur n\'est pas vacueux', () => {
  assert.equal(copyViolations(['COPY . .']).length, 1);
  assert.equal(copyViolations(['COPY .env ./']).length, 1);
  assert.equal(copyViolations(['COPY app.js ./']).length, 0);
  assert.equal(envViolations(['ENV STRIPE_WEBHOOK_SECRET=x', 'ARG DATABASE_URL']).length, 2);
  assert.equal(envViolations(['ENV PORT=3000']).length, 0);
});
