'use strict';

// Static guard for the client portal's cross-customer / cross-business isolation (text heuristics;
// no database, no network). It complements the behavioural denial tests: the customer identity must
// come from the server-side session only, every portal query must bind tenant AND customer, expose
// only confirmed, non-revoked invoices, and the portal code must not reach staff-side modules.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, '..', 'src');
const read = (f) => fs.readFileSync(path.join(SRC, f), 'utf8');

// SQL statements of the read store: strings (or concatenations) passed to client.query inside
// withTenantTransaction, plus the parameter array that follows them.
function portalQueries(text) {
  const out = [];
  const re = /client\.query\(/g;
  let m;
  while ((m = re.exec(text))) {
    const rest = text.slice(m.index, m.index + 1600);
    const end = rest.search(/\)\s*;\s*\n/);
    out.push(end === -1 ? rest : rest.slice(0, end));
  }
  return out;
}

function auditReadStore(text) {
  const problems = [];
  const queries = portalQueries(text);
  if (queries.length === 0) problems.push('no portal query found');
  for (const q of queries) {
    // client.query(sql, [...]) where sql may be an inline expression or the identifier `sql`.
    const usesSqlVar = /client\.query\(\s*sql\s*,/.test(q);
    const body = usesSqlVar ? text.slice(text.lastIndexOf('const sql=', text.indexOf(q))) .slice(0, 1400) + q : q;
    if (!/p\.business_id=\$1/.test(body)) problems.push('query not bound to the tenant (p.business_id=$1)');
    if (!/p\.customer_id=\$2/.test(body) || !/d\.customer_id=\$2/.test(body)) problems.push('query not bound to the session customer on both publication and draft');
    if (!/r\.id IS NULL/.test(body)) problems.push('query does not exclude revoked publications');
    if (!/ISSUED_CONFIRMED/.test(body)) problems.push('query does not require a confirmed issued invoice');
    const inlineTenantCustomer = /\[\s*tenant\s*,\s*session\.customerId/.test(q);
    const valueArrayIsTenantScoped = /\bconst\s+values\s*=\s*cursor\s*\?\s*\[\s*tenant\s*,\s*session\.customerId\s*,\s*cursor\.authorizedAt\s*,\s*cursor\.publicationId\s*\]\s*:\s*\[\s*tenant\s*,\s*session\.customerId\s*\]\s*;/s.test(text);
    const usesBoundValues = /client\.query\([\s\S]*,\s*values\s*\)\s*$/.test(q) && valueArrayIsTenantScoped;
    if (!inlineTenantCustomer && !usesBoundValues) problems.push('parameters do not start with tenant and session.customerId');
  }
  if (/pool\.query\(/.test(text)) problems.push('direct pool query bypasses tenant transaction');
  const wrappedQueries = (text.match(/withTenantTransaction\(pool,tenant,client=>client\.query\(/g) || []).length;
  if (wrappedQueries !== queries.length) problems.push('every portal query must use a tenant transaction');
  // Identity comes from the authenticated session only.
  if (/input\.(customerId|businessId|customer_id|business_id)/.test(text)) problems.push('customer/business identity read from request input');
  if (!/session\.businessId\s*!==\s*tenant/.test(text)) problems.push('session tenant is not compared to the store tenant');
  if (!/UUID\.test\(session\.customerId\)/.test(text)) problems.push('session customer id is not validated');
  return problems;
}

function auditBrowserPortal(text) {
  const problems = [];
  const requires = [...text.matchAll(/require\('([^']+)'\)/g)].map((m) => m[1]);
  for (const id of requires) {
    if (!id.startsWith('node:') && !['./client-session-cookie', './client-portal-auth-store'].includes(id)) problems.push(`portal page requires ${id}`);
  }
  if (/\b(customerId|customer_id|businessId|business_id)\b\s*=\s*(?:form|params|query|body|input|request)/i.test(text)) problems.push('identity taken from request data');
  if (/staff-session-cookie|readStaffSessionCookie/i.test(text)) problems.push('portal page touches the staff session cookie');
  // The admin key header may only be tested for absence (refused), never read as a credential.
  for (const m of text.matchAll(/x-admin-key['"]\]?/gi)) {
    const after = text.slice(m.index + m[0].length, m.index + m[0].length + 20);
    if (!/^\s*[!=]==\s*undefined/.test(after)) problems.push('portal page reads the admin key header as a credential');
  }
  return problems;
}

test('client portal read store binds tenant, session customer, confirmed and non-revoked invoices', () => {
  assert.deepEqual(auditReadStore(read('client-portal-read-store.js')), []);
});

test('client portal page requires only client modules and never takes identity from request data', () => {
  assert.deepEqual(auditBrowserPortal(read('browser-client-portal.js')), []);
});

test('client modules never import staff-side stores', () => {
  const staff = /require\('\.\/(?:staff-|browser-staff|draft-|owner-|invoice-draft|issuance|native-issuance)[^']*'\)/;
  for (const f of ['client-portal-read-store.js', 'client-portal-auth-store.js', 'client-session-cookie.js', 'browser-client-portal.js']) {
    assert.ok(!staff.test(read(f)), `${f} imports a staff-side module`);
  }
});

test('detectors are not vacuous', () => {
  const bad = "async function f(){ const s=await sessionOf(t); await pool.query('SELECT 1 FROM x p WHERE p.business_id=$1', [tenant, input.customerId]); }";
  assert.ok(auditReadStore(bad).length >= 4);
  assert.ok(auditBrowserPortal("const x=require('./owner-review'); const customerId = form.get('c'); const k=request.headers['x-admin-key'];").length >= 3);
  const good = "const UUID=/x/; async function sessionOf(t){ if(session.businessId!==tenant || !UUID.test(session.customerId)) throw 1; }\n" +
    "async function g(){ const found=await withTenantTransaction(pool,tenant,client=>client.query(\"SELECT 1 FROM p WHERE p.business_id=$1 AND p.customer_id=$2 AND d.customer_id=$2 AND r.id IS NULL AND i.status='ISSUED_CONFIRMED'\",\n [tenant,session.customerId]));\n}\n";
  assert.deepEqual(auditReadStore(good), []);
  const goodWithBoundValues = [
    'const UUID=/x/; async function sessionOf(t){ if(session.businessId!==tenant || !UUID.test(session.customerId)) throw 1; }',
    'const values=cursor?[tenant,session.customerId,cursor.authorizedAt,cursor.publicationId]:[tenant,session.customerId];',
    'async function g(){',
    'const found=await withTenantTransaction(pool,tenant,client=>client.query(listSelect+"WHERE p.business_id=$1 AND p.customer_id=$2 AND d.customer_id=$2 AND r.id IS NULL AND i.status=\'ISSUED_CONFIRMED\'",values));',
    '}',
  ].join('\n');
  assert.deepEqual(auditReadStore(goodWithBoundValues), []);
});
