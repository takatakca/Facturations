'use strict';

// OWNER-only page for the confidentiality incident register (Law 25).
// Recording an entry sends nothing and notifies nobody; it never contains
// personal information about affected people (categories and counts only).
const crypto = require('node:crypto');
const { TextDecoder } = require('node:util');
const { languageNav } = require('./browser-language');
const { readStaffSessionCookie } = require('./staff-session-cookie');
const { escapeHtml } = require('./dashboard-view');
const { IncidentError, CATEGORIES, EVENT_KINDS } = require('./incident-register-store');

const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const CSRF = /^[A-Za-z0-9_-]{43}$/;
const MAX_BYTES = 16384;
const RECORD_FIELDS = Object.freeze(['csrf', 'intent', 'circumstances', 'affected', 'detected', 'from', 'to']);
const EVENT_FIELDS = Object.freeze(['csrf', 'intent', 'kind', 'risk', 'note', 'happened']);

const CAT = Object.freeze({
  fr: { IDENTITY: 'Identité', CONTACT: 'Coordonnées', BILLING: 'Facturation', PAYMENT_REFERENCE: 'Référence de paiement', CREDENTIALS: 'Identifiants d’accès', RECEIPTS: 'Reçus et pièces', OTHER: 'Autre' },
  en: { IDENTITY: 'Identity', CONTACT: 'Contact details', BILLING: 'Billing', PAYMENT_REFERENCE: 'Payment reference', CREDENTIALS: 'Access credentials', RECEIPTS: 'Receipts and documents', OTHER: 'Other' },
  es: { IDENTITY: 'Identidad', CONTACT: 'Datos de contacto', BILLING: 'Facturación', PAYMENT_REFERENCE: 'Referencia de pago', CREDENTIALS: 'Credenciales de acceso', RECEIPTS: 'Recibos y documentos', OTHER: 'Otro' },
});
const KIND = Object.freeze({
  fr: { RISK_ASSESSED: 'Risque de préjudice sérieux évalué', AUTHORITY_NOTIFIED: 'Commission d’accès à l’information avisée', INDIVIDUALS_NOTIFIED: 'Personnes concernées avisées', MEASURE_TAKEN: 'Mesure prise', CLOSED: 'Incident clos' },
  en: { RISK_ASSESSED: 'Risk of serious injury assessed', AUTHORITY_NOTIFIED: 'Commission d’accès à l’information notified', INDIVIDUALS_NOTIFIED: 'Individuals notified', MEASURE_TAKEN: 'Measure taken', CLOSED: 'Incident closed' },
  es: { RISK_ASSESSED: 'Riesgo de perjuicio serio evaluado', AUTHORITY_NOTIFIED: 'Comisión de Acceso a la Información notificada', INDIVIDUALS_NOTIFIED: 'Personas afectadas notificadas', MEASURE_TAKEN: 'Medida tomada', CLOSED: 'Incidente cerrado' },
});
const COPY = Object.freeze({
  fr: {
    title: 'Registre des incidents de confidentialité', dashboard: 'Tableau de bord',
    notice: 'Ce registre consigne seulement des catégories d’information et des nombres, jamais les renseignements des personnes touchées. Enregistrer une entrée n’envoie aucun avis : l’avis à la Commission et aux personnes est une démarche distincte, à confirmer juridiquement. Les entrées ne sont ni modifiables ni supprimables.',
    new: 'Consigner un incident', circumstances: 'Circonstances', categories: 'Catégories de renseignements touchés',
    affected: 'Nombre de personnes touchées (si connu)', detected: 'Date de détection', from: 'Début de la période (facultatif)', to: 'Fin de la période (facultatif)',
    save: 'Consigner dans le registre', list: 'Incidents consignés', none: 'Aucun incident consigné.', open: 'Ouvert', closed: 'Clos',
    events: 'Suivi', event: 'Ajouter une étape', kind: 'Étape', risk: 'Risque de préjudice sérieux', yes: 'Oui', no: 'Non', note: 'Note (sans renseignements personnels)', happened: 'Date', saveEvent: 'Ajouter au suivi', back: 'Retour au registre', view: 'Ouvrir',
  },
  en: {
    title: 'Confidentiality incident register', dashboard: 'Dashboard',
    notice: 'This register records only categories of information and counts, never the details of affected people. Saving an entry sends no notice: notifying the Commission and individuals is a separate step to confirm legally. Entries cannot be edited or deleted.',
    new: 'Record an incident', circumstances: 'Circumstances', categories: 'Categories of information involved',
    affected: 'Number of people affected (if known)', detected: 'Date detected', from: 'Period start (optional)', to: 'Period end (optional)',
    save: 'Record in the register', list: 'Recorded incidents', none: 'No incident recorded.', open: 'Open', closed: 'Closed',
    events: 'Follow-up', event: 'Add a step', kind: 'Step', risk: 'Risk of serious injury', yes: 'Yes', no: 'No', note: 'Note (no personal information)', happened: 'Date', saveEvent: 'Add to follow-up', back: 'Back to the register', view: 'Open',
  },
  es: {
    title: 'Registro de incidentes de confidencialidad', dashboard: 'Panel de control',
    notice: 'Este registro solo consigna categorías de información y cifras, nunca los datos de las personas afectadas. Guardar una entrada no envía ningún aviso: avisar a la Comisión y a las personas es un paso distinto que debe confirmarse jurídicamente. Las entradas no pueden modificarse ni eliminarse.',
    new: 'Registrar un incidente', circumstances: 'Circunstancias', categories: 'Categorías de información afectadas',
    affected: 'Número de personas afectadas (si se conoce)', detected: 'Fecha de detección', from: 'Inicio del período (opcional)', to: 'Fin del período (opcional)',
    save: 'Registrar', list: 'Incidentes registrados', none: 'Ningún incidente registrado.', open: 'Abierto', closed: 'Cerrado',
    events: 'Seguimiento', event: 'Añadir una etapa', kind: 'Etapa', risk: 'Riesgo de perjuicio serio', yes: 'Sí', no: 'No', note: 'Nota (sin datos personales)', happened: 'Fecha', saveEvent: 'Añadir al seguimiento', back: 'Volver al registro', view: 'Abrir',
  },
});
const HEADERS = Object.freeze({
  'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'same-origin', 'Cross-Origin-Resource-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
});

function reply(res, status, type, body, extra = {}) {
  if (res.headersSent || res.destroyed) return;
  res.writeHead(status, { ...HEADERS, ...extra, 'Content-Type': type });
  res.end(body);
}
const deny = (res, status) => reply(res, status, 'text/plain; charset=utf-8', 'Incident register unavailable');

function csrfFor(key, token, id) {
  return crypto.createHmac('sha256', key).update('facturations-incidents-v1:')
    .update(token).update(':').update(id || 'new').digest('base64url');
}

function renderRegister({ incidents, incident = null, lang = 'fr', csrf }) {
  if (!Object.hasOwn(COPY, lang) || !Array.isArray(incidents) || incidents.length > 100 || !CSRF.test(csrf || '')) {
    throw new TypeError('Private incident register page required');
  }
  const t = COPY[lang];
  const cat = CAT[lang];
  const kinds = KIND[lang];
  const rows = incidents.map(item => {
    if (!UUID.test(item.id)) throw new TypeError('Invalid incident row');
    const names = item.categories.map(code => escapeHtml(cat[code] || code)).join(', ');
    return `<tr><td>${escapeHtml(item.detectedOn)}</td><td>${names}</td><td>${item.affectedCount === null ? '—' : escapeHtml(String(item.affectedCount))}</td><td>${item.closed ? t.closed : t.open}</td><td><a href="/internal/incidents?lang=${lang}&amp;id=${item.id}">${t.view}</a></td></tr>`;
  }).join('');
  const recordForm = `<section class="panel"><h2>${t.new}</h2><form method="post" action="/internal/incidents?lang=${lang}" autocomplete="off">
<input type="hidden" name="csrf" value="${csrf}"><input type="hidden" name="intent" value="RECORD_INCIDENT">
<label>${t.circumstances}<textarea name="circumstances" maxlength="4000" rows="5" required></textarea></label>
<fieldset><legend>${t.categories}</legend>${CATEGORIES.map(code => `<label class="check"><input type="checkbox" name="cat" value="${code}"> ${escapeHtml(cat[code])}</label>`).join('')}</fieldset>
<div class="grid"><label>${t.affected}<input name="affected" type="text" inputmode="numeric" pattern="[0-9]{1,9}"></label><label>${t.detected}<input name="detected" type="date" required></label></div>
<div class="grid"><label>${t.from}<input name="from" type="date"></label><label>${t.to}<input name="to" type="date"></label></div>
<button type="submit">${t.save}</button></form></section>`;
  let detail = '';
  if (incident) {
    if (!UUID.test(incident.id) || !Array.isArray(incident.events)) throw new TypeError('Invalid incident detail');
    const events = incident.events.map(e => `<li><strong>${escapeHtml(e.happenedOn)}</strong> — ${escapeHtml(kinds[e.kind] || e.kind)}${e.seriousInjuryRisk === null ? '' : ` (${e.seriousInjuryRisk ? t.yes : t.no})`}${e.note ? `<br>${escapeHtml(e.note)}` : ''}</li>`).join('');
    detail = `<section class="panel"><h2>${escapeHtml(incident.detectedOn)} — ${incident.categories.map(c => escapeHtml(cat[c] || c)).join(', ')}</h2>
<p>${escapeHtml(incident.circumstances).replace(/\n/g, '<br>')}</p><h3>${t.events}</h3><ol>${events}</ol>
<form method="post" action="/internal/incidents?lang=${lang}&amp;id=${incident.id}" autocomplete="off"><h3>${t.event}</h3>
<input type="hidden" name="csrf" value="${csrf}"><input type="hidden" name="intent" value="ADD_EVENT">
<div class="grid"><label>${t.kind}<select name="kind">${EVENT_KINDS.map(k => `<option value="${k}">${escapeHtml(kinds[k])}</option>`).join('')}</select></label>
<label>${t.risk}<select name="risk"><option value="">—</option><option value="yes">${t.yes}</option><option value="no">${t.no}</option></select></label></div>
<label>${t.note}<textarea name="note" maxlength="2000" rows="3"></textarea></label><label>${t.happened}<input name="happened" type="date" required></label>
<button type="submit">${t.saveEvent}</button></form><p><a href="/internal/incidents?lang=${lang}">${t.back}</a></p></section>`;
  }
  return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${t.title} — GROUPE TAKATAK</title><style>
:root{font-family:system-ui,-apple-system,"Segoe UI",sans-serif;color:#192a44;background:#f3f6fa}*{box-sizing:border-box}body{margin:0}main{max-width:1040px;margin:auto;padding:clamp(18px,4vw,50px)}header{display:flex;flex-wrap:wrap;justify-content:space-between;gap:16px}.brand{font-weight:800;color:#164b9b;letter-spacing:.1em}nav{display:flex;gap:18px}a{color:#164b9b;font-weight:700}h1{font-size:clamp(1.8rem,4vw,2.7rem)}.panel{background:#fff;border:1px solid #dce5ef;border-radius:16px;padding:clamp(18px,3vw,30px);margin:20px 0}.notice{border-left:4px solid #164b9b;background:#eaf1ff;padding:16px;border-radius:8px;line-height:1.5}label{font-weight:650;display:block;margin-top:16px}.check{font-weight:500;display:inline-block;margin-right:16px}input:not([type=checkbox]),select,textarea{display:block;width:100%;padding:11px;margin-top:5px;border:1px solid #b3c2d6;border-radius:8px;font:inherit}fieldset{border:1px solid #dce5ef;border-radius:8px;margin-top:16px}button{background:#164b9b;color:#fff;border:0;border-radius:9px;padding:12px 18px;margin-top:20px;font:inherit;font-weight:700;cursor:pointer}a:focus-visible,input:focus-visible,button:focus-visible,select:focus-visible,textarea:focus-visible{outline:3px solid #3567b7;outline-offset:3px}table{border-collapse:collapse;width:100%;min-width:560px}th,td{text-align:left;border-bottom:1px solid #e2e9f2;padding:12px}.scroll{overflow-x:auto}.grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}@media(max-width:650px){.grid{grid-template-columns:1fr}}
</style></head><body><main><header><div class="brand">GROUPE TAKATAK</div><nav><a href="/internal/dashboard?lang=${lang}">${t.dashboard}</a>${languageNav('/internal/incidents', lang, incident ? incident.id : null)}</nav></header><h1>${t.title}</h1><p class="notice">${t.notice}</p>
${detail}${incident ? '' : recordForm}
<section class="panel"><h2>${t.list}</h2><div class="scroll"><table><thead><tr><th>${t.detected}</th><th>${t.categories}</th><th>${t.affected}</th><th></th><th></th></tr></thead><tbody>${rows || `<tr><td colspan="5">${t.none}</td></tr>`}</tbody></table></div></section></main></body></html>`;
}

function sameOrigin(req, origin) {
  return req.headers.origin === origin && req.headers.host === new URL(origin).host &&
    (req.headers['sec-fetch-site'] === undefined || req.headers['sec-fetch-site'] === 'same-origin');
}

function readForm(req) {
  return new Promise((resolve, reject) => {
    let done = false;
    let size = 0;
    const chunks = [];
    const fail = status => { if (done) return; done = true; req.resume(); reject(status); };
    const length = req.headers['content-length'];
    if (length !== undefined && (!/^[0-9]+$/.test(length) || Number(length) > MAX_BYTES)) return fail(413);
    req.on('data', chunk => { if (done) return; size += chunk.length; if (size > MAX_BYTES) return fail(413); chunks.push(chunk); });
    req.on('aborted', () => fail(400));
    req.on('error', () => fail(400));
    req.on('close', () => { if (!req.complete) fail(400); });
    req.on('end', () => {
      if (done) return;
      done = true;
      try { resolve(new URLSearchParams(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)))); }
      catch { reject(422); }
    });
  });
}

// Exact field set per intent; every field appears once (checkboxes may repeat).
function strictForm(params, fields, repeatable = []) {
  const keys = [...params.keys()];
  if (keys.some(key => !fields.includes(key) && !repeatable.includes(key))) throw 422;
  for (const field of fields) if (params.getAll(field).length !== 1) throw 422;
  return params;
}

function optionalDay(value) { return value === '' ? null : value; }

function attachBrowserIncidentRegister(server, { origin, businessId, encryptionKeyHex, staffAuthStore, incidentStore }) {
  let valid = false;
  try { valid = new URL(origin).origin === origin && origin.startsWith('https://'); } catch { /* invalid origin */ }
  if (!server || typeof server.listeners !== 'function' || server.listeners('request').length !== 1 || !valid ||
      !businessId || !(/^[a-f0-9]{64}$/i).test(encryptionKeyHex || '') ||
      !staffAuthStore || typeof staffAuthStore.getSession !== 'function' ||
      !incidentStore || !['listIncidents', 'getIncident', 'recordIncident', 'addEvent'].every(x => typeof incidentStore[x] === 'function')) {
    throw new TypeError('Incident register requires dedicated owner and DB configuration');
  }
  const key = crypto.createHmac('sha256', Buffer.from(encryptionKeyHex, 'hex'))
    .update('facturations-incident-csrf-key-v1').digest();
  const previous = server.listeners('request')[0];
  server.removeListener('request', previous);
  server.on('request', async (req, res) => {
    let url;
    try { url = new URL(req.url, 'http://localhost'); } catch { return previous(req, res); }
    if (url.pathname !== '/internal/incidents') return previous(req, res);
    if (!['GET', 'POST'].includes(req.method)) return deny(res, 405);
    if (url.hash || [...url.searchParams.keys()].some(k => !['lang', 'id'].includes(k) || url.searchParams.getAll(k).length !== 1)) return deny(res, 422);
    const lang = url.searchParams.get('lang') || 'fr';
    const id = url.searchParams.get('id');
    if (!Object.hasOwn(COPY, lang) || (id !== null && !UUID.test(id))) return deny(res, 422);
    if (req.headers.authorization !== undefined || req.headers['x-admin-key'] !== undefined) return deny(res, 401);
    const token = readStaffSessionCookie(req.headers.cookie);
    if (!token) return deny(res, 401);
    if (req.method === 'POST') {
      if (!sameOrigin(req, origin)) return deny(res, 403);
      if (!/^application\/x-www-form-urlencoded(?:\s*;\s*charset=utf-8)?$/i.test(req.headers['content-type'] || '')) return deny(res, 415);
    }
    try {
      const owner = await staffAuthStore.getSession(token);
      if (!owner || owner.businessId !== businessId) return deny(res, 401);
      if (owner.role !== 'OWNER') return deny(res, 403);
      const access = { sessionToken: token, ownerId: owner.id };
      if (req.method === 'GET') {
        const incidents = await incidentStore.listIncidents(access);
        const incident = id === null ? null : await incidentStore.getIncident({ ...access, id });
        return reply(res, 200, 'text/html; charset=utf-8', renderRegister({ incidents, incident, lang, csrf: csrfFor(key, token, id) }));
      }
      const params = await readForm(req);
      const supplied = params.get('csrf');
      const expected = csrfFor(key, token, id);
      if (!CSRF.test(supplied || '') || !crypto.timingSafeEqual(Buffer.from(supplied), Buffer.from(expected))) return deny(res, 403);
      const intent = params.get('intent');
      if (id === null && intent === 'RECORD_INCIDENT') {
        strictForm(params, RECORD_FIELDS, ['cat']);
        const affected = params.get('affected');
        if (affected !== '' && !/^[0-9]{1,9}$/.test(affected)) return deny(res, 422);
        const saved = await incidentStore.recordIncident({
          ...access,
          input: {
            circumstances: params.get('circumstances'), categories: params.getAll('cat'),
            affectedCount: affected === '' ? null : Number(affected), detectedOn: params.get('detected'),
            occurredFrom: optionalDay(params.get('from')), occurredTo: optionalDay(params.get('to')),
          },
        });
        return reply(res, 303, 'text/plain; charset=utf-8', '', { Location: `/internal/incidents?lang=${lang}&id=${saved.id}` });
      }
      if (id !== null && intent === 'ADD_EVENT') {
        strictForm(params, EVENT_FIELDS);
        const risk = params.get('risk');
        if (!['', 'yes', 'no'].includes(risk)) return deny(res, 422);
        await incidentStore.addEvent({
          ...access, incidentId: id,
          input: {
            kind: params.get('kind'), seriousInjuryRisk: risk === '' ? null : risk === 'yes',
            note: params.get('note'), happenedOn: params.get('happened'),
          },
        });
        return reply(res, 303, 'text/plain; charset=utf-8', '', { Location: `/internal/incidents?lang=${lang}&id=${id}` });
      }
      return deny(res, 422);
    } catch (error) {
      if (error instanceof IncidentError && [403, 404, 422].includes(error.statusCode)) return deny(res, error.statusCode);
      if ([400, 413, 422].includes(error)) return deny(res, error);
      return deny(res, 503);
    }
  });
  return server;
}

module.exports = { attachBrowserIncidentRegister, renderRegister, csrfFor };
