'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { Pool } = require('pg');

const DATABASE = process.env.FACTURATIONS_TEST_DATABASE_URL;
const USER = '11111111-1111-4111-8111-111111111111';
const FP = 'a'.repeat(64);

test('receipts schema (053) enforces tenant, totals, dedupe and immutability', { skip: !DATABASE }, async () => {
  const pool = new Pool({ connectionString: DATABASE });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const receipt = async (biz, fp = FP) => (await client.query(
      `INSERT INTO facturations_receipt_files(business_id,fingerprint,mime_type,size_bytes,object_key,encryption_key_id,received_by)
       VALUES ($1,$2,'application/pdf',100,$3,'k1',$4) RETURNING id`, [biz, fp, fp, USER])).rows[0].id;
    const a = await receipt('biz-a');
    await receipt('biz-b'); // same fingerprint, other business: allowed
    await assert.rejects(() => client.query('SAVEPOINT s').then(() => receipt('biz-a')), /unique/u);
    await client.query('ROLLBACK TO s');
    const draft = (biz, rid, sub, tps, tvq, total) => client.query(
      `INSERT INTO facturations_expense_drafts(business_id,receipt_file_id,revision,source,vendor,expense_date,subtotal_cents,tps_cents,tvq_cents,total_cents,created_by)
       VALUES ($1,$2,1,'MANUAL_ENTRY','Fournisseur example.test','2026-12-01',$3,$4,$5,$6,$7) RETURNING id`,
      [biz, rid, sub, tps, tvq, total, USER]);
    await client.query('SAVEPOINT t');
    await assert.rejects(() => draft('biz-a', a, 10000, 500, 998, 99999), /facturations_expense_total_sum/u);
    await client.query('ROLLBACK TO t');
    await assert.rejects(() => draft('biz-b', a, 10000, 500, 998, 11498), /foreign key/u); // cross-tenant receipt
    await client.query('ROLLBACK TO t').catch(() => {});
    const ok = await draft('biz-a', a, 10000, 500, 998, 11498);
    await client.query('SAVEPOINT u');
    await assert.rejects(() => client.query('UPDATE facturations_expense_drafts SET vendor=$1', ['x']), /immutable/u);
    await client.query('ROLLBACK TO u');
    await assert.rejects(() => client.query('DELETE FROM facturations_receipt_files'), /immutable/u);
    assert.ok(ok.rows[0].id);
  } finally {
    await client.query('ROLLBACK').catch(() => {});
    client.release();
    await pool.end();
  }
});
