'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {createRecurringInvoiceStore,makePayload}=require('../src/recurring-invoice-store');
const O='11111111-1111-4111-8111-111111111111',C='22222222-2222-4222-8222-222222222222',T='33333333-3333-4333-8333-333333333333',TOKEN='A'.repeat(43);
function fixture(){let state='CREATED';const calls=[];const client={async query(sql,v=[]){calls.push({sql,v});if(sql.startsWith("SELECT set_config('app.business_id'"))return {rows:[{business_id:v[0]}]};if(['BEGIN','COMMIT','ROLLBACK'].includes(sql))return {rows:[]};if(sql.includes('facturations_staff_sessions'))return {rows:[{id:O}]};if(sql.includes('invoice_customers'))return {rows:v[1]===C?[{id:C,email_normalized:'customer@example.test'}]:[]};if(sql.includes('INSERT INTO facturations_recurring_templates'))return {rows:[{id:T,frequency:'MONTHLY',start_date:'2026-01-31'}]};if(sql.includes('INSERT INTO facturations_recurring_template_events')){state=v[2]||'CREATED';return {rows:[{id:T,created_at:'2026-01-02'}]};}if(sql.includes('SELECT event_type, created_at::text AS event_time'))return {rows:[{event_type:state}]};if(sql.includes('facturations_recurring_templates WHERE'))return {rows:[{id:T}]};return {rows:[]};},release(){}};return {calls,pool:{connect:async()=>client,query:async(sql,v=[])=>{calls.push({sql,v});return {rows:[]};}}};}
const payload={currency:'CAD',customer:{name:'Test Customer',email:'customer@example.test',address:'1 Example St'},invoiceDate:'2026-01-31',dueDate:'2026-02-28',notes:'Service',lines:[{description:'Service',quantity:1,unitPriceCents:10000,discountCents:0,taxable:true}],taxes:[{code:'TPS',label:'TPS',rateMilliPercent:5000},{code:'TVQ',label:'TVQ',rateMilliPercent:9975}]};
test('OWNER creates tenant-scoped draft template without issuing or sending',async()=>{const {pool,calls}=fixture(),s=createRecurringInvoiceStore({pool,businessId:'biz-a',draftStore:{createLinkedDraft(){throw Error('unexpected');}}});const r=await s.createTemplate({sessionToken:TOKEN,ownerId:O,customerId:C,frequency:'MONTHLY',startDate:'2026-01-31',payload});assert.equal(r.status,'DRAFT');assert.equal(r.approved,false);assert.ok(calls.some(x=>x.sql.includes('INSERT INTO facturations_recurring_templates')&&x.v[0]==='biz-a'));});
test('template lifecycle is append-only and rejects invalid transitions',async()=>{const {pool}=fixture(),s=createRecurringInvoiceStore({pool,businessId:'biz-a',draftStore:{createLinkedDraft(){}}});for(const eventType of ['APPROVED','PAUSED','APPROVED','STOPPED'])await s.recordTemplateEvent({sessionToken:TOKEN,ownerId:O,templateId:T,eventType});await assert.rejects(()=>s.recordTemplateEvent({sessionToken:TOKEN,ownerId:O,templateId:T,eventType:'APPROVED'}),{code:'INVALID_TRANSITION'});});
test('requires live OWNER and rejects foreign customer',async()=>{const {pool}=fixture(),s=createRecurringInvoiceStore({pool,businessId:'biz-a',draftStore:{createLinkedDraft(){}}});await assert.rejects(()=>s.createTemplate({sessionToken:'bad',ownerId:O,customerId:C,frequency:'MONTHLY',startDate:'2026-01-01',payload}),{code:'OWNER_SESSION_REQUIRED'});await assert.rejects(()=>s.createTemplate({sessionToken:TOKEN,ownerId:O,customerId:'99999999-9999-4999-8999-999999999999',frequency:'MONTHLY',startDate:'2026-01-01',payload}),{code:'CUSTOMER_NOT_FOUND'});});
test('scheduled payload preserves due-date offset and taxes',()=>{const out=makePayload(payload,'2026-02-28');assert.equal(out.invoiceDate,'2026-02-28');assert.equal(out.dueDate,'2026-03-28');assert.equal(out.taxes[1].rateMilliPercent,9975);});

test('a stored template plans a draft and rejects tampering before any write', async () => {
  const { pool, calls } = fixture();
  const drafts = [];
  const store = createRecurringInvoiceStore({
    pool,
    businessId: 'biz-a',
    draftStore: {
      async createDraft(input, key) {
        drafts.push({ input, key });
        return { id: T };
      },
      async createLinkedDraft(input, key, link) {
        const row = await this.createDraft(input, key);
        const client = await pool.connect();
        try {
          await link(client, row);
        } finally {
          client.release();
        }
        return row;
      },
    },
  });
  const access = { sessionToken: TOKEN, ownerId: O };
  await store.createTemplate({
    ...access, customerId: C, frequency: 'MONTHLY', startDate: '2026-01-31', payload,
  });
  const insert = calls.find(({ sql }) => sql.includes('INSERT INTO facturations_recurring_templates'));
  const row = {
    id: T, customer_id: C, frequency: 'MONTHLY', start_date: '2026-01-31', end_date: null,
    snapshot: JSON.parse(insert.v[5]), snapshot_hash: insert.v[6],
  };
  const connect = pool.connect;
  pool.connect = async () => {
    const client = await connect();
    return {
      ...client,
      async query(sql, values = []) {
        if (sql.includes('AS budget')) return { rows: [{ cutoff: '2026-02-01 00:00:00+00', budget: 1 }] };
        if (sql.includes('JOIN LATERAL')) return { rows: [row] };
        if (sql.includes('pg_advisory_xact_lock')) return { rows: [] };
        if (sql.startsWith('SELECT event_type,')) return { rows: [{ event_type: 'APPROVED' }] };
        if (sql.startsWith('SELECT j.invoice_draft_id')) return { rows: [] };
        if (sql.includes('FOR SHARE OF c')) {
          assert.deepEqual(values, ['biz-a', T, C, payload.customer.email]);
          return { rows: [{ customer_id: C }] };
        }
        if (sql.includes('INSERT INTO facturations_recurring_draft_jobs')) {
          assert.equal(values[0], 'biz-a');
          return { rows: [{ invoice_draft_id: values[4] }] };
        }
        return client.query(sql, values);
      },
    };
  };
  const planned = await store.planDueDrafts({ ...access, asOf: '2026-01-31' });
  assert.deepEqual(planned, [{
    templateId: T, scheduledFor: '2026-01-31', draftId: T,
    status: 'DRAFT', issued: false, emailed: false,
  }]);
  assert.equal(drafts[0].input.dueDate, '2026-02-28');
  assert.match(drafts[0].key, /^recur_[a-f0-9]{56}$/);
  row.snapshot.lines[0].unitPriceCents += 1;
  await assert.rejects(store.planDueDrafts({ ...access, asOf: '2026-01-31' }), {
    code: 'SNAPSHOT_INTEGRITY',
  });
  assert.equal(drafts.length, 1);
});

test('recurrence requires the transactional draft contract at construction', () => {
  const { pool } = fixture();
  for (const draftStore of [{ createDraft() {} }, { createLinkedDraft: true }]) {
    assert.throws(() => createRecurringInvoiceStore({ pool, businessId: 'biz-a', draftStore }), TypeError);
  }
});

test('planning carries the exact cursor, caps the run, and rechecks OWNER before page two', async () => {
  const { previewDraft } = require('../src/draft-preview');
  const { computeDraftPreviewHash } = require('../src/draft-snapshot-integrity');
  const snapshot = previewDraft(payload);
  const snapshot_hash = computeDraftPreviewHash(snapshot);
  const cutoff = '2026-02-01 01:00:00.123457+00';
  const cursor = '2026-02-01 01:00:00.123456+00';
  const templates = Array.from({ length: 102 }, (_, i) => ({
    id: '33333333-3333-4333-8333-' + String(i).padStart(12, '0'), customer_id: C,
    frequency: 'MONTHLY', start_date: payload.invoiceDate, end_date: null,
    cursor_time: cursor, snapshot, snapshot_hash,
  }));
  const access = { sessionToken: TOKEN, ownerId: O, asOf: payload.invoiceDate };
  let pages, sessions, reads, revoke, fail;
  const pool = {
    async connect() {
      let context;
      return { release() {}, async query(sql, args) {
        if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') return { rows: [] };
        if (sql.includes("set_config('app.business_id'")) {
          assert.deepEqual(args, ['biz-a']);
          context = args[0];
          return { rows: [{ business_id: context }] };
        }
        assert.equal(context, 'biz-a');
        if (sql.includes('FROM facturations_recurring_draft_jobs j') && sql.includes('JOIN invoice_drafts d')) {
          reads++;
          assert.equal(args[0], context);
          if (fail) throw new Error('simulated database error');
          return { rows: [{ invoice_draft_id: args[1], customer_id: C, request_hash: snapshot_hash,
            snapshot: { ...snapshot, persisted: true, status: 'DRAFT' } }] };
        }
        if (sql.includes('facturations_staff_sessions')) {
          sessions++;
          return { rows: revoke && sessions === 2 ? [] : [{ id: O }] };
        }
        if (sql.includes('AS budget')) return { rows: [{ cutoff, budget: 101 }] };
        if (!sql.includes('JOIN LATERAL')) return { rows: [] };
        const offset = pages++ * 100;
        assert.deepEqual(args, ['biz-a', payload.invoiceDate, cutoff,
          offset ? cursor : null, offset ? templates[99].id : null, offset ? 1 : 100]);
        return { rows: templates.slice(offset, offset + args[5]) };
      } };
    },
    async query() { assert.fail('No reads outside the tenant transaction'); },
  };
  const store = createRecurringInvoiceStore({
    pool, businessId: 'biz-a', draftStore: { createLinkedDraft() { assert.fail('already linked'); } },
  });
  pages = sessions = reads = 0;
  const drafts = await store.planDueDrafts(access);
  assert.deepEqual(drafts.map(d => d.templateId), templates.slice(0, 101).map(t => t.id));
  assert.deepEqual([pages, sessions, reads], [2, 2, 101]);
  pages = sessions = reads = 0;
  revoke = true;
  await assert.rejects(store.planDueDrafts(access), { code: 'OWNER_AUTH_REQUIRED' });
  assert.deepEqual([pages, sessions, reads], [1, 2, 100]);
  pages = sessions = reads = 0;
  fail = true;
  await assert.rejects(store.planDueDraftsAutomatic(access), /simulated database error/);
  assert.deepEqual([pages, sessions, reads], [1, 0, 1]);
});

const databaseUrl = process.env.FACTURATIONS_TEST_DATABASE_URL;
test('PostgreSQL: an approved recurring template creates one draft per period across concurrent retries',
  { skip: !databaseUrl }, async () => {
    const url = new URL(databaseUrl);
    assert.ok(['localhost', '127.0.0.1'].includes(url.hostname));
    assert.equal(url.pathname, '/facturations_test');
    const { Pool } = require('pg');
    const { randomUUID } = require('node:crypto');
    const { createStaffAuthStore } = require('../src/staff-auth-store');
    const { createDraftStore } = require('../src/draft-store');
    const pool = new Pool({ connectionString: databaseUrl });
    const businessId = 'recurring-test-' + randomUUID();
    const password = 'fictional-strong-password-2026';
    const runtimeUrl = new URL(process.env.FACTURATIONS_RUNTIME_DATABASE_URL || databaseUrl);
    assert.ok(['localhost', '127.0.0.1'].includes(runtimeUrl.hostname));
    assert.equal(runtimeUrl.pathname, '/facturations_test');
    const runtimePool = new Pool({ connectionString: runtimeUrl.href });
    const staff = createStaffAuthStore({ pool, businessId });
    const draftStore = createDraftStore({ pool: runtimePool, businessId });
    const store = createRecurringInvoiceStore({ pool: runtimePool, businessId, draftStore });
    try {
      const email = 'owner@example.test';
      const owner = await staff.createPendingStaff({ email, password, role: 'OWNER' });
      await pool.query('UPDATE facturations_staff_users SET email_verified_at=now() WHERE business_id=$1 AND id=$2',
        [businessId, owner.id]);
      const session = await staff.authenticate({ email, password });
      const access = { sessionToken: session.token, ownerId: owner.id };
      const source = await draftStore.createDraft(payload, 'recurring-test-source');
      const customer = await pool.query('SELECT customer_id FROM invoice_drafts WHERE business_id=$1 AND id=$2',
        [businessId, source.id]);
      const template = await store.createTemplate({
        ...access, customerId: customer.rows[0].customer_id, frequency: 'MONTHLY',
        startDate: '2026-01-31', payload,
      });
      assert.deepEqual(await store.planDueDrafts({ ...access, asOf: '2026-02-28' }), []);
      await store.recordTemplateEvent({ ...access, templateId: template.id, eventType: 'APPROVED' });
      const plan = () => store.planDueDrafts({ ...access, asOf: '2026-02-28' });
      const [first, repeated] = await Promise.all([plan(), plan()]);
      assert.deepEqual(first, repeated);
      assert.deepEqual(first.map(draft => draft.scheduledFor), ['2026-01-31', '2026-02-28']);
      assert.ok(first.every(draft => draft.status === 'DRAFT' && !draft.issued && !draft.emailed));
      const jobs = await pool.query('SELECT count(*)::int AS total FROM facturations_recurring_draft_jobs WHERE business_id=$1',
        [businessId]);
      assert.equal(jobs.rows[0].total, 2);
      const listed = await store.listTemplates(access);
      assert.equal(listed.length, 1);
      assert.deepEqual([listed[0].id, listed[0].status, listed[0].draftsPlanned, listed[0].frequency],
        [template.id, 'APPROVED', 2, 'MONTHLY']);
      assert.ok(Number.isInteger(listed[0].totalCents));
      const stranger = createRecurringInvoiceStore({ pool, businessId: businessId + '-other', draftStore });
      await assert.rejects(stranger.listTemplates(access), { code: 'OWNER_AUTH_REQUIRED' });
      // Scheduler path: no session, idempotent against the manual run, stops on PAUSED, tenant-scoped.
      const auto = await store.planDueDraftsAutomatic({ asOf: '2026-03-31' });
      assert.deepEqual(auto.map(d => d.scheduledFor), ['2026-01-31', '2026-02-28', '2026-03-31']);
      assert.deepEqual(auto.slice(0, 2).map(d => d.draftId), first.map(d => d.draftId));
      assert.ok(auto.every(d => d.status === 'DRAFT' && !d.issued && !d.emailed));
      const count = async () => (await pool.query('SELECT count(*)::int AS n FROM facturations_recurring_draft_jobs WHERE business_id=$1', [businessId])).rows[0].n;
      assert.equal(await count(), 3);
      // The OWNER pauses after selection but before the scheduler links a new April draft.
      // The earlier occurrences stay recorded; the in-flight April draft must roll back.
      const interrupted = createRecurringInvoiceStore({ pool: runtimePool, businessId, draftStore: {
        ...draftStore,
        async createLinkedDraft(...args) {
          await store.recordTemplateEvent({ ...access, templateId: template.id, eventType: 'PAUSED' });
          return draftStore.createLinkedDraft(...args);
        },
      } });
      const beforePause = await pool.query('SELECT count(*)::int AS n FROM invoice_drafts WHERE business_id=$1', [businessId]);
      const afterPause = await interrupted.planDueDraftsAutomatic({ asOf: '2026-04-30' });
      assert.deepEqual(afterPause, auto);
      const afterPauseCount = await pool.query('SELECT count(*)::int AS n FROM invoice_drafts WHERE business_id=$1', [businessId]);
      assert.equal(afterPauseCount.rows[0].n, beforePause.rows[0].n);
      assert.deepEqual(await store.planDueDraftsAutomatic({ asOf: '2026-04-30' }), []);
      assert.equal(await count(), 3);
      assert.deepEqual(await stranger.planDueDraftsAutomatic({ asOf: '2026-04-30' }), []);
      const issued = await pool.query("SELECT count(*)::int AS n FROM invoice_drafts WHERE business_id=$1 AND status<>'DRAFT'", [businessId]);
      assert.equal(issued.rows[0].n, 0);
      await staff.revokeSession(session.token);
      await assert.rejects(store.listTemplates(access), { code: 'OWNER_AUTH_REQUIRED' });
      await assert.rejects(plan(), { code: 'OWNER_AUTH_REQUIRED' });
    } finally {
      await Promise.all([runtimePool.end(), pool.end()]);
    }
  });

test('PostgreSQL: a recurring job stored under another key reuses its own verified draft',
  { skip: !databaseUrl }, async () => {
    const url = new URL(databaseUrl);
    assert.ok(['localhost', '127.0.0.1'].includes(url.hostname));
    assert.equal(url.pathname, '/facturations_test');
    const { Pool } = require('pg');
    const { randomUUID } = require('node:crypto');
    const { createStaffAuthStore } = require('../src/staff-auth-store');
    const { createDraftStore } = require('../src/draft-store');
    const pool = new Pool({ connectionString: databaseUrl });
    const businessId = 'recurring-test-' + randomUUID();
    const password = 'fictional-strong-password-2026';
    const staff = createStaffAuthStore({ pool, businessId });
    const draftStore = createDraftStore({ pool, businessId });
    const store = createRecurringInvoiceStore({ pool, businessId, draftStore });
    try {
      const email = 'owner@example.test';
      const owner = await staff.createPendingStaff({ email, password, role: 'OWNER' });
      await pool.query('UPDATE facturations_staff_users SET email_verified_at=now() WHERE business_id=$1 AND id=$2',
        [businessId, owner.id]);
      const session = await staff.authenticate({ email, password });
      const access = { sessionToken: session.token, ownerId: owner.id };
      const source = await draftStore.createDraft(payload, 'recurring-test-source');
      const customer = await pool.query('SELECT customer_id FROM invoice_drafts WHERE business_id=$1 AND id=$2',
        [businessId, source.id]);
      const template = await store.createTemplate({
        ...access, customerId: customer.rows[0].customer_id, frequency: 'MONTHLY',
        startDate: '2026-01-31', payload,
      });
      assert.deepEqual(await store.planDueDrafts({ ...access, asOf: '2026-02-28' }), []);
      await store.recordTemplateEvent({ ...access, templateId: template.id, eventType: 'APPROVED' });
      // Simulate the losing side of a race: a job row for the same template/date already exists under another key.
      const early = await draftStore.createDraft(payload, 'recurring-test-early');
      await pool.query('INSERT INTO facturations_recurring_draft_jobs(business_id,template_id,scheduled_for,idempotency_key,invoice_draft_id) VALUES($1,$2,$3,$4,$5)',
        [businessId, template.id, '2026-01-31', 'f'.repeat(64), early.id]);
      {
        // Model a stale first read. The winning job and all writes use real PostgreSQL.
        // A losing insert must roll back its draft before the winner is read again.
        let stale = true;
        const racingPool = {
          async connect() {
            const client = await pool.connect();
            return {
              async query(sql, values) {
                if (stale && sql.startsWith('SELECT j.invoice_draft_id')) {
                  assert.deepEqual(values, [businessId, template.id, '2026-01-31']);
                  stale = false;
                  return { rows: [] };
                }
                return client.query(sql, values);
              },
              release() { client.release(); },
            };
          },
        };
        const linkedStore = require('../src/draft-store').createDraftStore({ pool, businessId });
        const racing = createRecurringInvoiceStore({ pool: racingPool, businessId, draftStore: linkedStore });
        const result = await racing.planDueDrafts({ ...access, asOf: '2026-01-31' });
        assert.equal(stale, false);
        assert.equal(result[0].draftId, early.id);
        const ids = async () => (await pool.query(
          'SELECT id FROM invoice_drafts WHERE business_id=$1', [businessId]
        )).rows.map(row => row.id).sort();
        assert.deepEqual(await ids(), [source.id, early.id].sort());
        // A link failure must not commit a draft, even when no competing job exists.
        const failure = new Error('simulated link failure');
        await assert.rejects(linkedStore.createLinkedDraft(payload,
          'recurring-rollback-20260228', async () => { throw failure; }), err => err === failure);
        assert.deepEqual(await ids(), [source.id, early.id].sort());
      }
      const planned = await store.planDueDrafts({ ...access, asOf: '2026-02-28' });
      assert.deepEqual(planned.map(draft => draft.scheduledFor), ['2026-01-31', '2026-02-28']);
      assert.equal(planned[0].draftId, early.id, 'must return the draft attached to the existing job');
      const again = await store.planDueDraftsAutomatic({ asOf: '2026-02-28' });
      assert.deepEqual(again, planned);
      const drafts = await pool.query('SELECT id FROM invoice_drafts WHERE business_id=$1', [businessId]);
      assert.deepEqual(drafts.rows.map(d => d.id).sort(), [source.id, early.id, planned[1].draftId].sort());
      // An inconsistent existing job must not silently select a different period's snapshot.
      await pool.query('INSERT INTO facturations_recurring_draft_jobs(business_id,template_id,scheduled_for,idempotency_key,invoice_draft_id) VALUES($1,$2,$3,$4,$5)',
        [businessId, template.id, '2026-03-31', 'd'.repeat(64), source.id]);
      await assert.rejects(store.planDueDraftsAutomatic({ asOf: '2026-03-31' }),
        { code: 'RECURRING_DRAFT_MISMATCH' });
      const after = await pool.query('SELECT count(*)::int AS total FROM invoice_drafts WHERE business_id=$1', [businessId]);
      assert.equal(after.rows[0].total, 3);
      const jobs = await pool.query('SELECT count(*)::int AS total FROM facturations_recurring_draft_jobs WHERE business_id=$1', [businessId]);
      assert.equal(jobs.rows[0].total, 3);
    } finally {
      await pool.end();
    }
  });
test('PostgreSQL: stale recurring contacts roll back independently and a runtime sweep crosses 100 templates',
  { skip: !databaseUrl }, async () => {
    const url = new URL(databaseUrl);
    const runtimeUrl = new URL(process.env.FACTURATIONS_RUNTIME_DATABASE_URL || databaseUrl);
    for (const target of [url, runtimeUrl]) {
      assert.ok(['localhost', '127.0.0.1'].includes(target.hostname));
      assert.equal(target.pathname, '/facturations_test');
    }
    const { Pool } = require('pg');
    const { randomUUID } = require('node:crypto');
    const { createStaffAuthStore } = require('../src/staff-auth-store');
    const { createDraftStore } = require('../src/draft-store');
    const { createCustomerContactStore } = require('../src/customer-contact-store');
    const admin = new Pool({ connectionString: url.href });
    const pool = new Pool({ connectionString: runtimeUrl.href, max: 1, connectionTimeoutMillis: 5000 });
    const businessId = 'recurring-test-' + randomUUID();
    const staff = createStaffAuthStore({ pool: admin, businessId });
    const contacts = createCustomerContactStore({ pool, businessId });
    const draftStore = createDraftStore({ pool, businessId });
    const store = createRecurringInvoiceStore({ pool, businessId, draftStore });
    try {
      const email = 'owner@example.test', password = 'fictional-strong-password-2026';
      const owner = await staff.createPendingStaff({ email, password, role: 'OWNER' });
      await admin.query('UPDATE facturations_staff_users SET email_verified_at=now() WHERE business_id=$1 AND id=$2',
        [businessId, owner.id]);
      const session = await staff.authenticate({ email, password });
      const access = { sessionToken: session.token, ownerId: owner.id };
      const approve = async (customerId, startDate) => {
        const t = await store.createTemplate({ ...access, customerId, frequency: 'MONTHLY', startDate, payload });
        await store.recordTemplateEvent({ ...access, templateId: t.id, eventType: 'APPROVED' });
        return t.id;
      };
      const counts = async () => (await admin.query(
        `SELECT (SELECT count(*)::int FROM invoice_customers WHERE business_id=$1) AS customers,
                (SELECT count(*)::int FROM invoice_drafts WHERE business_id=$1) AS drafts,
                (SELECT count(*)::int FROM invoice_audit_events WHERE business_id=$1) AS audits,
                (SELECT count(*)::int FROM facturations_recurring_draft_jobs WHERE business_id=$1) AS jobs`,
        [businessId])).rows[0];

      const first = await contacts.saveContact({ ...access, ...payload.customer });
      const oldId = await approve(first.id, '2026-01-31');
      const january = await store.planDueDraftsAutomatic({ asOf: '2026-01-31' });
      assert.equal(january.length, 1);
      await contacts.saveContact({ ...access, ...payload.customer, id: first.id,
        expectedRevision: first.revision, email: 'updated@example.test' });
      // A previous valid job remains attached to the original contact. The next
      // date must not commit an automatically recreated contact, draft or audit.
      assert.deepEqual(await store.planDueDraftsAutomatic({ asOf: '2026-01-31' }), january);
      const february = () => store.planDueDraftsAutomatic({ asOf: '2026-02-28' });
      const mismatch = { code: 'RECURRING_CUSTOMER_MISMATCH' };
      await assert.rejects(february(), mismatch);
      assert.deepEqual(await counts(), { customers: 1, drafts: 1, audits: 1, jobs: 1 });

      // The same address now belongs to a different contact. A later valid
      // template must still be processed even if the earlier one fails.
      const second = await contacts.saveContact({ ...access, ...payload.customer });
      assert.notEqual(first.id, second.id);
      const newId = await approve(second.id, '2026-02-28');
      await assert.rejects(february(), mismatch);
      await assert.rejects(store.planDueDrafts({ ...access, asOf: '2026-02-28' }), mismatch);
      assert.deepEqual(await counts(), { customers: 2, drafts: 2, audits: 2, jobs: 2 });
      const linked = (await admin.query(
        `SELECT j.template_id,j.invoice_draft_id,d.customer_id
           FROM facturations_recurring_draft_jobs j
           JOIN invoice_drafts d ON d.business_id=j.business_id AND d.id=j.invoice_draft_id
          WHERE j.business_id=$1 AND j.scheduled_for=$2`, [businessId, '2026-02-28'])).rows;
      assert.equal(linked.length, 1);
      assert.equal(linked[0].template_id, newId);
      assert.equal(linked[0].customer_id, second.id);

      // Model historical data with a matching amount, date, snapshot and email
      // but the wrong customer ID. Replaying the immutable job must reject it.
      await admin.query(
        `INSERT INTO facturations_recurring_draft_jobs
           (business_id,template_id,scheduled_for,idempotency_key,invoice_draft_id)
         VALUES ($1,$2,$3,$4,$5)`, [businessId, oldId, '2026-02-28', 'e'.repeat(64), linked[0].invoice_draft_id]);
      await assert.rejects(february(), mismatch);
      assert.deepEqual(await counts(), { customers: 2, drafts: 2, audits: 2, jobs: 3 });
      for (const templateId of [oldId, newId]) {
        await store.recordTemplateEvent({ ...access, templateId, eventType: 'STOPPED' });
      }

      // All 101 templates share the same sub-millisecond timestamp. Dropping
      // microseconds would re-read the first page. Ignoring the ID would skip one.
      await admin.query(
        `WITH templates AS (
           INSERT INTO facturations_recurring_templates
             (business_id,customer_id,frequency,start_date,snapshot,snapshot_hash,created_by,created_at)
           SELECT t.business_id,t.customer_id,t.frequency,t.start_date,t.snapshot,t.snapshot_hash,t.created_by,
                  date_trunc('second', now()) - interval '1 second' + interval '123456 microseconds'
             FROM facturations_recurring_templates t CROSS JOIN generate_series(1,101)
            WHERE t.business_id=$1 AND t.id=$2
           RETURNING business_id,id,created_by,created_at
         )
         INSERT INTO facturations_recurring_template_events
           (business_id,template_id,event_type,actor_id,created_at)
         SELECT t.business_id,t.id,e.state,t.created_by,t.created_at + e.offset_us * interval '1 microsecond'
           FROM templates t CROSS JOIN (VALUES ('CREATED',0),('APPROVED',1)) AS e(state,offset_us)`,
        [businessId, newId]);
      const planned = await store.planDueDrafts({ ...access, asOf: '2026-02-28' });
      assert.equal(planned.length, 101);
      assert.equal(new Set(planned.map(d => d.templateId)).size, 101);
      assert.equal(new Set(planned.map(d => d.draftId)).size, 101);
      assert.deepEqual(await february(), planned);
      assert.deepEqual(await counts(), { customers: 2, drafts: 103, audits: 103, jobs: 104 });
    } finally {
      await Promise.all([pool.end(), admin.end()]);
    }
  });
