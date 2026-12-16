'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { createDeliveryExecutor, DeliveryExecutorError } = require('../src/delivery-executor');
const { DeliveryAttemptError } = require('../src/delivery-attempt-store');

function fakeAttemptStore(provider = 'SIMULATED_EMAIL') {
  let state = 'PREPARED';
  const base = {
    id: '11111111-1111-4111-8111-111111111111',
    authorizationId: '22222222-2222-4222-8222-222222222222',
    issuedInvoiceId: '33333333-3333-4333-8333-333333333333',
    qualifiedDocumentId: '44444444-4444-4444-8444-444444444444',
    provider,
    operationKey: 'mail_test_operation_key_abcdefghijklmnopqrstuvwxyz',
  };
  const current = extra => Object.freeze({ ...base, state, ...extra });
  return {
    async get() { return current({}); },
    async start() {
      if (state !== 'PREPARED') {
        throw new DeliveryAttemptError(
          state === 'AMBIGUOUS' ? 'AMBIGUOUS_REQUIRES_RECONCILIATION' : 'INVALID_ATTEMPT_STATE',
          409
        );
      }
      state = 'IN_PROGRESS';
      return current({});
    },
    async markAmbiguous({ reasonCode }) {
      assert.equal(state, 'IN_PROGRESS');
      state = 'AMBIGUOUS';
      return current({ outcomeCode: reasonCode });
    },
    async markFailed({ reasonCode }) {
      assert.ok(['IN_PROGRESS', 'AMBIGUOUS'].includes(state));
      state = 'FAILED';
      return current({ outcomeCode: reasonCode });
    },
    async markConfirmed({ providerMessageId }) {
      assert.ok(['IN_PROGRESS', 'AMBIGUOUS'].includes(state));
      state = 'CONFIRMED';
      return current({ providerMessageId });
    },
  };
}

test('delivery adapter exception becomes AMBIGUOUS and blocks automatic retry until reconciliation', async () => {
  const attemptStore = fakeAttemptStore();
  let calls = 0;
  const executor = createDeliveryExecutor({
    attemptStore,
    adapter: {
      async sendDocument() {
        calls += 1;
        throw new Error('synthetic timeout');
      },
    },
  });

  const first = await executor.execute({
    attemptId: '11111111-1111-4111-8111-111111111111',
  });
  assert.equal(first.state, 'AMBIGUOUS');
  assert.equal(first.outcomeCode, 'ADAPTER_EXCEPTION');
  assert.equal(calls, 1);

  await assert.rejects(
    executor.execute({ attemptId: first.id }),
    error => error instanceof DeliveryAttemptError &&
      error.code === 'AMBIGUOUS_REQUIRES_RECONCILIATION' &&
      error.statusCode === 409
  );
  assert.equal(calls, 1, 'ambiguous retry must not call adapter again');

  const reconciled = await executor.reconcile({
    attemptId: first.id,
    result: {
      status: 'CONFIRMED',
      providerMessageId: 'reconciled-message-123',
    },
  });
  assert.equal(reconciled.state, 'CONFIRMED');
  assert.equal(reconciled.providerMessageId, 'reconciled-message-123');
});

test('inconclusive reconciliation keeps an ambiguous delivery blocked', async () => {
  const attemptStore = fakeAttemptStore();
  const executor = createDeliveryExecutor({
    attemptStore,
    adapter: { async sendDocument() { return { status: 'AMBIGUOUS', reasonCode: 'UNKNOWN_RESULT' }; } },
  });
  const ambiguous = await executor.execute({
    attemptId: '11111111-1111-4111-8111-111111111111',
  });
  assert.equal(ambiguous.state, 'AMBIGUOUS');

  await assert.rejects(
    executor.reconcile({
      attemptId: ambiguous.id,
      result: { status: 'AMBIGUOUS', reasonCode: 'STILL_UNKNOWN' },
    }),
    error => error instanceof DeliveryExecutorError &&
      error.code === 'RECONCILIATION_INCONCLUSIVE' &&
      error.statusCode === 409
  );
});

// Restart with the same durable state but without the original fault injection.
// Neither an IN_PROGRESS attempt nor a final one may be replayed or reconciled.
async function checkBlockedAfterRestart(attemptStore, adapter, attemptId, state) {
  const restarted = createDeliveryExecutor({ attemptStore, adapter });
  assert.equal((await attemptStore.get({ attemptId })).state, state);
  await assert.rejects(restarted.execute({ attemptId }),
    { code: 'INVALID_ATTEMPT_STATE', statusCode: 409 });
  await assert.rejects(restarted.reconcile({
    attemptId, result: { status: 'FAILED', reasonCode: 'SMTP_REJECTED' },
  }), { code: 'AMBIGUOUS_ATTEMPT_REQUIRED', statusCode: 409 });
  assert.equal((await attemptStore.get({ attemptId })).state, state);
}

test('lost response after starting a delivery leaves it blocked before the adapter is called', async () => {
  const store = fakeAttemptStore('SMTP');
  const attemptId = (await store.get()).id;
  let calls = 0;
  const adapter = { async sendDocument() { calls += 1; } };
  const executor = createDeliveryExecutor({
    adapter,
    attemptStore: {
      ...store,
      async start(input) {
        await store.start(input);
        throw new Error('synthetic lost start acknowledgement');
      },
    },
  });

  await assert.rejects(executor.execute({ attemptId }),
    { code: 'ATTEMPT_START_FAILED', statusCode: 503 });
  await checkBlockedAfterRestart(store, adapter, attemptId, 'IN_PROGRESS');
  assert.equal(calls, 0);
});

for (const committed of [false, true]) {
  const failure = committed ? 'lost confirmation acknowledgement' : 'failed confirmation write';
  test(`SMTP acceptance followed by ${failure} never triggers a second adapter call`, async () => {
    const store = fakeAttemptStore('SMTP');
    const { id: attemptId, operationKey } = await store.get();
    const providerMessageId = `<${operationKey}@example.test>`;
    const calls = [];
    const adapter = {
      async sendDocument(attempt) {
        calls.push([attempt.provider, attempt.attemptId, attempt.operationKey]);
        return { status: 'CONFIRMED', providerMessageId };
      },
    };
    const fault = new Error(failure);
    const executor = createDeliveryExecutor({
      adapter,
      attemptStore: {
        ...store,
        async markConfirmed(input) {
          assert.deepEqual(input, { attemptId, providerMessageId });
          if (committed) await store.markConfirmed(input);
          throw fault;
        },
      },
    });

    await assert.rejects(executor.execute({ attemptId }), error => error === fault);
    await checkBlockedAfterRestart(store, adapter, attemptId, committed ? 'CONFIRMED' : 'IN_PROGRESS');
    assert.deepEqual(calls, [['SMTP', attemptId, operationKey]]);
  });
}

test('lost SMTP acknowledgement and failed ambiguity write never become a definite rejection', async () => {
  const store = fakeAttemptStore('SMTP');
  const attemptId = (await store.get()).id;
  let calls = 0;
  const adapter = {
    async sendDocument() {
      calls += 1;
      return { status: 'AMBIGUOUS', reasonCode: 'SMTP_ACCEPTANCE_UNKNOWN' };
    },
  };
  const fault = new Error('synthetic ambiguity write failure');
  const executor = createDeliveryExecutor({
    adapter,
    attemptStore: {
      ...store,
      async markAmbiguous(input) {
        assert.deepEqual(input, { attemptId, reasonCode: 'SMTP_ACCEPTANCE_UNKNOWN' });
        throw fault;
      },
    },
  });

  await assert.rejects(executor.execute({ attemptId }), error => error === fault);
  await checkBlockedAfterRestart(store, adapter, attemptId, 'IN_PROGRESS');
  assert.equal(calls, 1);
});

test('an old IN_PROGRESS timestamp cannot justify replay or reconciliation while the SMTP adapter is running', async () => {
  const store = fakeAttemptStore('SMTP');
  const { id: attemptId, operationKey } = await store.get();
  const attemptStore = {
    ...store,
    async get(input) {
      const row = await store.get(input);
      return Object.freeze({ ...row, startedAt: '2000-01-01T00:00:00.000Z' });
    },
  };
  let entered, release;
  const inFlight = new Promise(resolve => { entered = resolve; });
  const gate = new Promise(resolve => { release = resolve; });
  let calls = 0;
  const adapter = {
    async sendDocument() {
      calls += 1;
      entered();
      if (calls === 1) await gate;
      return { status: 'CONFIRMED', providerMessageId: `<${operationKey}@example.test>` };
    },
  };
  const executor = createDeliveryExecutor({ attemptStore, adapter });
  const active = executor.execute({ attemptId });
  try {
    await Promise.race([inFlight, active]);
    // A second executor can see the same row before the first one finishes.
    await checkBlockedAfterRestart(attemptStore, adapter, attemptId, 'IN_PROGRESS');
    assert.equal(calls, 1);
  } finally {
    release();
    await active;
  }
  await checkBlockedAfterRestart(attemptStore, adapter, attemptId, 'CONFIRMED');
  assert.equal(calls, 1);
});
