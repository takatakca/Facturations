'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createRecurringScheduler, torontoDate } = require('../src/recurring-scheduler');
const { createRecurringInvoiceStore } = require('../src/recurring-invoice-store');

const quiet = { info() {}, error() {} };

test('Toronto calendar date, not UTC, decides what is due', () => {
  assert.equal(torontoDate(new Date('2027-01-01T03:30:00Z')), '2026-12-31');
  assert.equal(torontoDate(new Date('2027-01-01T05:30:00Z')), '2027-01-01');
});

test('tick plans drafts for today and reports only a count', async () => {
  const seen = [];
  const s = createRecurringScheduler({
    store: { async planDueDraftsAutomatic(a) { seen.push(a); return [{ draftId: 'x' }]; } },
    now: () => new Date('2026-12-10T15:00:00Z'), logger: quiet,
  });
  assert.deepEqual(await s.tick(), { skipped: false, asOf: '2026-12-10', drafts: 1 });
  assert.deepEqual(seen, [{ asOf: '2026-12-10' }]);
});

test('tick never throws, logs the error code only, and does not overlap', async () => {
  const logs = [];
  let release;
  const gate = new Promise((r) => { release = r; });
  let calls = 0;
  const s = createRecurringScheduler({
    store: { async planDueDraftsAutomatic() { calls += 1; await gate; throw Object.assign(new Error('secret customer@example.test'), { code: 'SNAPSHOT_INTEGRITY' }); } },
    logger: { info() {}, error: (m) => logs.push(m) },
  });
  const first = s.tick();
  assert.deepEqual(await s.tick(), { skipped: true });
  release();
  assert.deepEqual(await first, { skipped: false, error: 'SNAPSHOT_INTEGRITY' });
  assert.equal(calls, 1);
  assert.ok(logs.every((m) => !m.includes('example.test')));
});

test('start/stop are idempotent and the interval is bounded', () => {
  let cleared = 0;
  const s = createRecurringScheduler({
    store: { planDueDraftsAutomatic: async () => [] }, logger: quiet,
    setIntervalImpl: () => ({ unref() {} }), clearIntervalImpl: () => { cleared += 1; },
  });
  assert.equal(s.start(), true);
  assert.equal(s.start(), false);
  assert.equal(s.stop(), true);
  assert.equal(s.stop(), false);
  assert.equal(cleared, 1);
  assert.throws(() => createRecurringScheduler({ store: { planDueDraftsAutomatic() {} }, intervalMs: 10 }), TypeError);
  assert.throws(() => createRecurringScheduler({ store: {} }), TypeError);
});

// Store level: automatic path needs no session, only reads APPROVED templates, writes DRAFTS only.
test('automatic planning runs without a session, skips non-approved templates and issues nothing', async () => {
  const queries = [];
  const drafts = [];
  const pool = {
    async connect() {
      return { async query(sql, v = []) {
        queries.push(sql);
        if (sql.startsWith("SELECT set_config('app.business_id'")) return { rows: [{ business_id: v[0] }] };
        return { rows: sql.includes('AS budget') ? [{ cutoff: '2026-12-10 00:00:00+00', budget: 0 }] : [] };
      }, release() {} };
    },
    async query(sql) { queries.push(sql); return { rows: [] }; },
  };
  const store = createRecurringInvoiceStore({
    pool, businessId: 'biz-a', draftStore: { async createLinkedDraft(i, k) { drafts.push(k); return { id: 'd' }; } },
  });
  assert.deepEqual(await store.planDueDraftsAutomatic({ asOf: '2026-12-10' }), []);
  assert.equal(drafts.length, 0);
  assert.ok(queries.some((q) => q.includes("x.event_type='APPROVED'")));
  assert.ok(queries.every((q) => !/facturations_staff_sessions/.test(q)));
  await assert.rejects(() => store.planDueDraftsAutomatic({ asOf: 'nope' }), { code: 'INVALID_AS_OF' });
  assert.ok(queries.every((q) => !/issued|smtp|payment/i.test(q)));
});
