'use strict';

// Disposable PostgreSQL prototype, NOT a migration or production store.
// Demonstrate the concurrency failure of a cross-table existence check and
// test a single canonical claim as an alternative. No application wiring.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

const DATABASE = process.env.FACTURATIONS_TEST_DATABASE_URL;
const V2 = 'invoice-pdf-v2-issuer-winansi';
const V3 = 'invoice-pdf-v3-issuer-winansi';
const LEGACY = 'legacy-unspecified';

function candidate(version, language, business = 'synthetic-a', invoice = 'fixture-1') {
  const bytes = Buffer.from('%PDF-1.4\n' + version + ':' + language + '\n' +
    'synthetic-only '.repeat(10) + '\n%%EOF\n');
  return { business, invoice, version, language, bytes,
    hash: crypto.createHash('sha256').update(bytes).digest('hex') };
}

test('disposable PostgreSQL: canonical PDF archive claim prevents cross-version races and stale snapshots', {
  skip: !DATABASE, timeout: 30000,
}, async () => {
  const url = new URL(DATABASE);
  assert.ok(['postgres:', 'postgresql:'].includes(url.protocol));
  assert.ok(['127.0.0.1', 'localhost'].includes(url.hostname));
  assert.equal(url.pathname, '/facturations_test');
  assert.equal(process.env.FACTURATIONS_DATABASE_URL, undefined);
  assert.equal(process.env.WAVE_ACCESS_TOKEN, undefined);

  const { Pool } = require('pg');
  const pool = new Pool({ connectionString: DATABASE, max: 4,
    connectionTimeoutMillis: 5000, statement_timeout: 8000 });
  const schema = 'pdf_v3_probe_' + crypto.randomBytes(8).toString('hex');
  assert.match(schema, /^pdf_v3_probe_[0-9a-f]{16}$/u);
  let created = false;
  let a, b;
  const key = c => [c.business, c.invoice];
  const fields = c => [c.business, c.invoice, c.version, c.language, c.hash];
  const table = c => c.version === V2 ? 'v2' : 'v3';

  async function materialize(client, c) {
    await client.query('INSERT INTO ' + schema + '.claims ' +
      '(business_id,invoice_id,version,language,hash) VALUES ($1,$2,$3,$4,$5) ' +
      'ON CONFLICT (business_id,invoice_id) DO NOTHING', fields(c));
    const claim = await client.query('SELECT version,language,hash FROM ' +
      schema + '.claims WHERE business_id=$1 AND invoice_id=$2', key(c));
    if (claim.rows.length !== 1 || claim.rows[0].version !== c.version ||
        claim.rows[0].language !== c.language || claim.rows[0].hash !== c.hash) {
      throw Object.assign(new Error('synthetic canonical claim conflict'), { code: 'VERSION_CONFLICT' });
    }
    const t = schema + '.' + table(c);
    await client.query('INSERT INTO ' + t +
      ' (business_id,invoice_id,version,language,hash,pdf_bytes) VALUES ($1,$2,$3,$4,$5,$6) ' +
      'ON CONFLICT (business_id,invoice_id) DO NOTHING', [...fields(c), c.bytes]);
    const saved = await client.query('SELECT id,hash,pdf_bytes FROM ' + t +
      ' WHERE business_id=$1 AND invoice_id=$2', key(c));
    assert.equal(saved.rows.length, 1);
    assert.equal(saved.rows[0].hash, c.hash);
    assert.deepEqual(saved.rows[0].pdf_bytes, c.bytes);
    return saved.rows[0].id;
  }

  async function naive(client, version) {
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [schema + ':naive']);
    const prior = await client.query('SELECT (SELECT count(*) FROM ' + schema +
      '.naive_v2)+(SELECT count(*) FROM ' + schema + '.naive_v3) AS count');
    assert.equal(Number(prior.rows[0].count), 0);
    await client.query('INSERT INTO ' + schema + '.naive_' + version +
      ' (business_id,invoice_id) VALUES ($1,$2)', ['synthetic-a', 'stale-snapshot']);
  }

  async function counts(c) {
    const result = await pool.query('SELECT ' +
      '(SELECT count(*)::integer FROM ' + schema + '.claims WHERE business_id=$1 AND invoice_id=$2) AS claims,' +
      '(SELECT count(*)::integer FROM ' + schema + '.v2 WHERE business_id=$1 AND invoice_id=$2) AS v2,' +
      '(SELECT count(*)::integer FROM ' + schema + '.v3 WHERE business_id=$1 AND invoice_id=$2) AS v3', key(c));
    return result.rows[0];
  }

  try {
    const identity = await pool.query('SELECT current_database() AS name');
    assert.equal(identity.rows[0].name, 'facturations_test');
    await pool.query('CREATE SCHEMA ' + schema);
    created = true;
    await pool.query('CREATE TABLE ' + schema + '.naive_v2 (business_id text NOT NULL,invoice_id text NOT NULL,PRIMARY KEY(business_id,invoice_id));' +
      'CREATE TABLE ' + schema + '.naive_v3 (business_id text NOT NULL,invoice_id text NOT NULL,PRIMARY KEY(business_id,invoice_id));' +
      'CREATE TABLE ' + schema + '.claims (' +
      'business_id text NOT NULL,invoice_id text NOT NULL,version text NOT NULL,language text NOT NULL,hash text NOT NULL,' +
      "CHECK ((version='" + V2 + "' AND language='" + LEGACY + "') OR (version='" + V3 + "' AND language IN ('fr','en','es')))," +
      "CHECK (hash ~ '^[a-f0-9]{64}$'), PRIMARY KEY(business_id,invoice_id), UNIQUE(business_id,invoice_id,version,language,hash))");
    for (const [name, version, languageCheck] of [
      ['v2', V2, "language='" + LEGACY + "'"], ['v3', V3, "language IN ('fr','en','es')"],
    ]) {
      await pool.query('CREATE TABLE ' + schema + '.' + name + ' (' +
        'id uuid NOT NULL DEFAULT gen_random_uuid(),business_id text NOT NULL,invoice_id text NOT NULL,' +
        'version text NOT NULL,language text NOT NULL,hash text NOT NULL,pdf_bytes bytea NOT NULL,' +
        'PRIMARY KEY(business_id,invoice_id),UNIQUE(id),' +
        "CHECK(version='" + version + "' AND " + languageCheck + '),' +
        "CHECK(octet_length(pdf_bytes) BETWEEN 100 AND 2097152 AND hash=encode(sha256(pdf_bytes),'hex'))," +
        'FOREIGN KEY(business_id,invoice_id,version,language,hash) REFERENCES ' + schema +
        '.claims(business_id,invoice_id,version,language,hash))');
    }
    a = await pool.connect();
    b = await pool.connect();

    // A stale REPEATABLE READ snapshot survives acquisition of an advisory
    // lock. Distinct table constraints cannot stop both writes.
    await b.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
    await b.query('SELECT count(*) FROM ' + schema + '.naive_v2');
    await a.query('BEGIN');
    await naive(a, 'v2');
    await a.query('COMMIT');
    await naive(b, 'v3');
    await b.query('COMMIT');
    const duplicate = await pool.query('SELECT (SELECT count(*) FROM ' + schema +
      '.naive_v2)+(SELECT count(*) FROM ' + schema + '.naive_v3) AS count');
    assert.equal(Number(duplicate.rows[0].count), 2, 'lock alone does not refresh snapshot');

    // Overlap two writers under READ COMMITTED. The unique claim forces the
    // loser to see the winner or fail; no second version can be archived.
    const first = candidate(V2, LEGACY);
    const other = candidate(V3, 'fr');
    await a.query('BEGIN');
    const id = await materialize(a, first);
    await b.query('BEGIN');
    const loser = materialize(b, other).then(
      () => ({ ok: true }), error => ({ error }));
    await a.query('COMMIT');
    assert.equal((await loser).error?.code, 'VERSION_CONFLICT');
    await b.query('ROLLBACK');
    assert.deepEqual(await counts(first), { claims: 1, v2: 1, v3: 0 });
    await a.query('BEGIN');
    assert.equal(await materialize(a, first), id);
    await a.query('COMMIT');

    // Reverse the winning version under a stale REPEATABLE READ snapshot.
    const winnerV3 = candidate(V3, 'en', 'synthetic-a', 'fixture-2');
    const staleV2 = candidate(V2, LEGACY, 'synthetic-a', 'fixture-2');
    await b.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
    await b.query('SELECT count(*) FROM ' + schema + '.claims');
    await a.query('BEGIN');
    const v3id = await materialize(a, winnerV3);
    await a.query('COMMIT');
    await assert.rejects(materialize(b, staleV2), { code: '40001' });
    await b.query('ROLLBACK');
    assert.deepEqual(await counts(winnerV3), { claims: 1, v2: 0, v3: 1 });

    await a.query('BEGIN');
    assert.equal(await materialize(a, winnerV3), v3id);
    await a.query('COMMIT');
    await a.query('BEGIN');
    await assert.rejects(materialize(a, candidate(V3, 'es', 'synthetic-a', 'fixture-2')),
      { code: 'VERSION_CONFLICT' });
    await a.query('ROLLBACK');
    // Direct cross-version archive INSERT must fail even with valid bytes/hash.
    await assert.rejects(pool.query('INSERT INTO ' + schema + '.v2 ' +
      '(business_id,invoice_id,version,language,hash,pdf_bytes) VALUES ($1,$2,$3,$4,$5,$6)',
      [...fields(staleV2), staleV2.bytes]), { code: '23503' });

    const rollback = candidate(V3, 'fr', 'synthetic-a', 'fixture-3');
    await a.query('BEGIN');
    await materialize(a, rollback);
    await a.query('ROLLBACK');
    assert.deepEqual(await counts(rollback), { claims: 0, v2: 0, v3: 0 });
    // Same invoice identifier in another tenant is independent.
    const independent = candidate(V3, 'es', 'synthetic-b', first.invoice);
    await a.query('BEGIN');
    await materialize(a, independent);
    await a.query('COMMIT');
    assert.deepEqual(await counts(independent), { claims: 1, v2: 0, v3: 1 });
    assert.deepEqual(await counts(first), { claims: 1, v2: 1, v3: 0 });
  } finally {
    for (const client of [a, b]) {
      if (client) {
        try { await client.query('ROLLBACK'); } finally { client.release(); }
      }
    }
    try {
      // Only this invocation's randomly named synthetic schema is removed.
      if (created) await pool.query('DROP SCHEMA ' + schema + ' CASCADE');
    } finally {
      await pool.end();
    }
  }
});
