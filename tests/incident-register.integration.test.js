'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { createStaffAuthStore } = require('../src/staff-auth-store');
const { createStaffInvitationStore } = require('../src/staff-invitation-store');
const { createIncidentStore, IncidentError } = require('../src/incident-register-store');

const DATABASE = process.env.FACTURATIONS_TEST_DATABASE_URL;
const PASSWORD = 'fictional-incident-register-password-2026';

async function identity(auth, invitations, role) {
  const email = crypto.randomUUID() + '@example.test';
  const user = await auth.createPendingStaff({ email, password: PASSWORD, role });
  const invite = await invitations.issueInvitation({ staffId: user.id });
  await invitations.redeemInvitation({ token: invite.token, password: PASSWORD });
  const session = await auth.authenticate({ email: user.email, password: PASSWORD });
  return { id: user.id, token: session.token };
}

test('isolated incident register enforces OWNER, tenant isolation and append-only history',
  { skip: !DATABASE }, async () => {
    const target = new URL(DATABASE);
    assert.ok(['localhost', '127.0.0.1'].includes(target.hostname));
    assert.equal(target.pathname, '/facturations_test');
    const { Pool } = require('pg');
    const pool = new Pool({ connectionString: DATABASE });
    const tenant = 'incidents-' + crypto.randomUUID();
    const other = 'incidents-' + crypto.randomUUID();
    try {
      const auth = createStaffAuthStore({ pool, businessId: tenant });
      const invites = createStaffInvitationStore({ pool, businessId: tenant });
      const owner = await identity(auth, invites, 'OWNER');
      const staff = await identity(auth, invites, 'STAFF');
      const ownerAccess = { sessionToken: owner.token, ownerId: owner.id };
      const store = createIncidentStore({ pool, businessId: tenant });
      const foreign = createIncidentStore({ pool, businessId: other });
      const input = {
        circumstances: 'Synthetic example.test incident', categories: ['CONTACT'], affectedCount: 2,
        detectedOn: '2026-12-01', occurredFrom: '2026-11-30', occurredTo: null,
      };
      await assert.rejects(store.recordIncident({ sessionToken: staff.token, ownerId: staff.id, input }),
        err => err instanceof IncidentError && err.statusCode === 403);
      await assert.rejects(store.listIncidents({ sessionToken: staff.token, ownerId: staff.id }),
        err => err.code === 'OWNER_REQUIRED');
      const saved = await store.recordIncident({ ...ownerAccess, input });
      const listed = await store.listIncidents(ownerAccess);
      assert.equal(listed.length, 1);
      assert.equal(listed[0].detectedOn, '2026-12-01');
      assert.equal(listed[0].closed, false);
      await assert.rejects(foreign.getIncident({ ...ownerAccess, id: saved.id }),
        err => err.code === 'OWNER_REQUIRED');
      await store.addEvent({ ...ownerAccess, incidentId: saved.id, input: { kind: 'RISK_ASSESSED', seriousInjuryRisk: false, note: 'n', happenedOn: '2026-12-02' } });
      await store.addEvent({ ...ownerAccess, incidentId: saved.id, input: { kind: 'CLOSED', seriousInjuryRisk: null, note: '', happenedOn: '2026-12-03' } });
      const detail = await store.getIncident({ ...ownerAccess, id: saved.id });
      assert.deepEqual(detail.events.map(e => e.kind), ['RISK_ASSESSED', 'CLOSED']);
      assert.equal((await store.listIncidents(ownerAccess))[0].closed, true);
      await assert.rejects(store.addEvent({ ...ownerAccess, incidentId: crypto.randomUUID(), input: { kind: 'CLOSED', seriousInjuryRisk: null, note: '', happenedOn: '2026-12-03' } }),
        err => err.code === 'NOT_FOUND' && err.statusCode === 404);
      await assert.rejects(pool.query('UPDATE facturations_incidents SET circumstances=$1 WHERE id=$2', ['x', saved.id]), /append-only/u);
      await assert.rejects(pool.query('DELETE FROM facturations_incident_events WHERE incident_id=$1', [saved.id]), /append-only/u);
    } finally { await pool.end(); }
  });
