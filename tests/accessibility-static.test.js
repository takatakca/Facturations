'use strict';
// Garde statique d'accessibilité / mobile (item 20 de la liste de finalisation) : lecture du texte des
// modules qui produisent des pages HTML. Aucune base, aucun réseau. Ne remplace PAS la revue
// accessibilité en staging ni un audit WCAG ; elle empêche seulement la régression des bases.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const files = [path.join(root, 'app.js'), ...fs.readdirSync(path.join(root, 'src')).filter((f) => f.endsWith('.js')).map((f) => path.join(root, 'src', f))];
const pages = files.map((f) => ({ f: path.relative(root, f), src: fs.readFileSync(f, 'utf8') })).filter((x) => /<html[\s>]/.test(x.src));

// Contrôles visibles sans libellé : retourne les balises fautives.
function unlabeledControls(src) {
  const bad = [];
  const re = /<(input|select|textarea)\b([^>]*)>/g;
  let m;
  while ((m = re.exec(src))) {
    const attrs = m[2];
    const type = (/type\s*=\s*["']?([a-z]+)/i.exec(attrs) || [])[1];
    if (m[1] === 'input' && ['hidden', 'submit', 'button', 'reset'].includes((type || '').toLowerCase())) continue;
    if (/aria-label(ledby)?\s*=/.test(attrs)) continue;
    const before = src.slice(Math.max(0, m.index - 600), m.index);
    if (before.lastIndexOf('<label') > before.lastIndexOf('</label>')) continue;
    const id = (/\bid\s*=\s*["']([^"']+)["']/.exec(attrs) || [])[1];
    if (id && src.includes(`for="${id}"`)) continue;
    bad.push(m[0].slice(0, 80));
  }
  return bad;
}
function pageProblems(src) {
  const out = [];
  const htmls = src.match(/<html[^>]*>/g) || [];
  for (const h of htmls) if (!/\blang\s*=/.test(h)) out.push('html sans lang');
  // Exception écrite : les pages-refus minimales (statique, sans formulaire ni script, une phrase :
  // `<html lang><meta charset><title>…</title><p>…</p></html>`) n'exigent pas de viewport.
  const stubs = (src.match(/<html lang="[a-z]{2}"><meta charset="utf-8"><title>[^<]{1,40}<\/title><p>[^<]{1,80}<\/p><\/html>/g) || []).length;
  const n = htmls.length - stubs;
  const count = (re) => (src.match(re) || []).length;
  if (count(/name="viewport"/g) < n) out.push('viewport manquant');
  if (count(/<title[\s>]/g) < n) out.push('title manquant');
  if (count(/<main[\s>]/g) < 1) out.push('landmark main manquant');
  if (/user-scalable\s*=\s*(no|0)|maximum-scale\s*=\s*1(\.0)?\b/.test(src)) out.push('zoom bloqué');
  if (/tabindex\s*=\s*["']?[1-9]/.test(src)) out.push('tabindex positif');
  for (const img of src.match(/<img\b[^>]*>/g) || []) if (!/\balt\s*=/.test(img)) out.push('img sans alt');
  for (const c of unlabeledControls(src)) out.push(`contrôle sans libellé: ${c}`);
  return out;
}

test('les pages HTML sont bien détectées (garde non vide)', () => {
  assert.ok(pages.length >= 20, `pages détectées: ${pages.length}`);
});
for (const p of pages) {
  test(`${p.f}: lang, viewport, title, main, zoom, tabindex, alt, libellés`, () => {
    assert.deepEqual(pageProblems(p.src), []);
  });
}
test('seules les pages-refus minimales sont exemptées de viewport', () => {
  const stub = '<html lang="en"><meta charset="utf-8"><title>Unavailable</title><p>Nope.</p></html>';
  assert.deepEqual(pageProblems(stub + '<main></main>'), []);
  assert.ok(pageProblems('<html lang="en"><meta charset="utf-8"><title>X</title><p>a</p><form></form></html><main></main>').includes('viewport manquant'));
});
test('le détecteur n\'est pas vacueux', () => {
  assert.ok(pageProblems('<html><head></head><body></body></html>').length >= 4);
  assert.ok(pageProblems('<html lang="fr"><meta name="viewport" content="user-scalable=no"><title>x</title><main><input name="a"></main></html>').some((x) => /zoom|libellé/.test(x)));
  assert.deepEqual(unlabeledControls('<label>A <input name="a"></label><input type="hidden" name="h"><input id="z" name="z"><label for="z">Z</label><input aria-label="q">'), []);
  assert.equal(unlabeledControls('<input name="a">').length, 1);
  assert.ok(pageProblems('<html lang="fr"><meta name="viewport" content="x"><title>t</title><main><img src="a"></main></html>').includes('img sans alt'));
});
