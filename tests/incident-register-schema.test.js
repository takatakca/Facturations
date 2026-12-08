'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { Pool } = require('pg');

const DATABASE = process.env.FACTURATIONS_TEST_DATABASE_URL;
const USER = '11111111-1111-4111-8111-111111111111';

test('incident register is tenant-scoped, validated and append-only', { skip: !DATABASE }, async () => {
  const pool = new Pool({ connectionString: DATABASE });
  const client = await pool.connect();
  const expectFail = async (sql, params, pattern) => {
    await client.query('SAVEPOINT s');
    await assert.rejects(() => client.query(sql, params), pattern);
    await client.query('ROLLBACK TO s');
  };
  try {
    await client.query('BEGIN');
    const incident = async (biz, cats = ['CONTACT'], from = null, to = null) => client.query(
      `INSERT INTO facturations_incidents(business_id,circumstances,information_categories,affected_count,occurred_from,occurred_to,detected_at,recorded_by)
       VALUES ($1,'Synthetic example.test incident',$2,3,$3,$4,now(),$5) RETURNING id`, [biz, cats, from, to, USER]);
    const { rows: [a] } = await incident('biz-a');
    await expectFail(`INSERT INTO facturations_incidents(business_id,circumstances,information_categories,detected_at,recorded_by)
      VALUES ('biz-a','x','{}',now(),$1)`, [USER], /check/u);
    await expectFail(`INSERT INTO facturations_incidents(business_id,circumstances,information_categories,detected_at,recorded_by)
      VALUES ('biz-a','x','{UNKNOWN}',now(),$1)`, [USER], /check/u);
    await expectFail(`INSERT INTO facturations_incidents(business_id,circumstances,information_categories,occurred_from,occurred_to,detected_at,recorded_by)
      VALUES ('biz-a','x','{CONTACT}','2026-12-02','2026-12-01',now(),$1)`, [USER], /period_order/u);
    const event = (biz, id, kind, risk) => client.query(
      `INSERT INTO facturations_incident_events(business_id,incident_id,kind,serious_injury_risk,happened_at,recorded_by)
       VALUES ($1,$2,$3,$4,now(),$5)`, [biz, id, kind, risk, USER]);
    await event('biz-a', a.id, 'RISK_ASSESSED', true);
    await event('biz-a', a.id, 'AUTHORITY_NOTIFIED', null);
    await expectFail(`INSERT INTO facturations_incident_events(business_id,incident_id,kind,happened_at,recorded_by)
      VALUES ('biz-a',$1,'RISK_ASSESSED',now(),$2)`, [a.id, USER], /risk_only_on_assessment/u);
    await expectFail(`INSERT INTO facturations_incident_events(business_id,incident_id,kind,serious_injury_risk,happened_at,recorded_by)
      VALUES ('biz-a',$1,'CLOSED',true,now(),$2)`, [a.id, USER], /risk_only_on_assessment/u);
    await expectFail(`INSERT INTO facturations_incident_events(business_id,incident_id,kind,happened_at,recorded_by)
      VALUES ('biz-b',$1,'CLOSED',now(),$2)`, [a.id, USER], /foreign key/u); // cross-tenant
    await expectFail('UPDATE facturations_incidents SET circumstances=$1', ['x'], /append-only/u);
    await expectFail('DELETE FROM facturations_incident_events', [], /append-only/u);
  } finally {
    await client.query('ROLLBACK').catch(() => {});
    client.release();
    await pool.end();
  }
});
