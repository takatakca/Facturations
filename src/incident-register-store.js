'use strict';

// Confidentiality incident register (Quebec Law 25), tables from migration 052.
// OWNER-only (live session re-verified in PostgreSQL), tenant-scoped,
// append-only. It records NO personal information about affected people and
// sends nothing: no notice to the authority, no message to anyone.
const crypto = require('node:crypto');

const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const TOKEN = /^[A-Za-z0-9_-]{43}$/;
const DAY = /^(20\d{2})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const CATEGORIES = Object.freeze(['IDENTITY', 'CONTACT', 'BILLING', 'PAYMENT_REFERENCE', 'CREDENTIALS', 'RECEIPTS', 'OTHER']);
const EVENT_KINDS = Object.freeze(['RISK_ASSESSED', 'AUTHORITY_NOTIFIED', 'INDIVIDUALS_NOTIFIED', 'MEASURE_TAKEN', 'CLOSED']);

class IncidentError extends Error {
  constructor(code, statusCode = 422) {
    super(code);
    this.name = 'IncidentError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

function validDay(value, code, { allowFuture = false } = {}) {
  if (typeof value !== 'string' || !DAY.test(value)) throw new IncidentError(code);
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) throw new IncidentError(code);
  if (!allowFuture && date.getTime() > Date.now() + 86400000) throw new IncidentError(code);
  return value;
}

function safeText(value, min, max, code) {
  // Newlines and tabs are allowed in narrative text; other control characters are not.
  if (typeof value !== 'string' || value.trim().length < min || value.length > max ||
      /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f‪-‮]/u.test(value)) {
    throw new IncidentError(code);
  }
  return value.trim();
}

function validateIncident(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
      Object.keys(input).sort().join(',') !== 'affectedCount,categories,circumstances,detectedOn,occurredFrom,occurredTo') {
    throw new IncidentError('INVALID_INCIDENT');
  }
  const circumstances = safeText(input.circumstances, 1, 4000, 'INVALID_CIRCUMSTANCES');
  const { categories } = input;
  if (!Array.isArray(categories) || categories.length < 1 || categories.length > CATEGORIES.length ||
      categories.some(item => !CATEGORIES.includes(item)) || new Set(categories).size !== categories.length) {
    throw new IncidentError('INVALID_CATEGORIES');
  }
  const { affectedCount } = input;
  if (affectedCount !== null && (!Number.isSafeInteger(affectedCount) || affectedCount < 0 || affectedCount > 100000000)) {
    throw new IncidentError('INVALID_AFFECTED_COUNT');
  }
  const detectedOn = validDay(input.detectedOn, 'INVALID_DETECTED_DATE');
  const occurredFrom = input.occurredFrom === null ? null : validDay(input.occurredFrom, 'INVALID_PERIOD');
  const occurredTo = input.occurredTo === null ? null : validDay(input.occurredTo, 'INVALID_PERIOD');
  if (occurredFrom && occurredTo && occurredFrom > occurredTo) throw new IncidentError('INVALID_PERIOD');
  return Object.freeze({
    circumstances, categories: Object.freeze([...categories].sort()),
    affectedCount, detectedOn, occurredFrom, occurredTo,
  });
}

function validateEvent(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
      Object.keys(input).sort().join(',') !== 'happenedOn,kind,note,seriousInjuryRisk') {
    throw new IncidentError('INVALID_EVENT');
  }
  if (!EVENT_KINDS.includes(input.kind)) throw new IncidentError('INVALID_EVENT_KIND');
  const assessed = input.kind === 'RISK_ASSESSED';
  if (assessed ? typeof input.seriousInjuryRisk !== 'boolean' : input.seriousInjuryRisk !== null) {
    throw new IncidentError('INVALID_RISK_ASSESSMENT');
  }
  const note = input.note === '' ? '' : safeText(input.note, 0, 2000, 'INVALID_NOTE');
  return Object.freeze({
    kind: input.kind, seriousInjuryRisk: input.seriousInjuryRisk, note,
    happenedOn: validDay(input.happenedOn, 'INVALID_EVENT_DATE'),
  });
}

function createIncidentStore({ pool, businessId }) {
  if (!pool || typeof pool.connect !== 'function' || typeof businessId !== 'string' ||
      !businessId.trim() || businessId.trim().length > 200) {
    throw new TypeError('Dedicated incident pool and business required');
  }
  const tenant = businessId.trim();

  async function verifyOwner(client, sessionToken, ownerId) {
    if (!TOKEN.test(sessionToken || '') || !UUID.test(ownerId || '')) throw new IncidentError('OWNER_REQUIRED', 403);
    const digest = crypto.createHash('sha256').update(sessionToken).digest();
    const result = await client.query(
      `SELECT 1 FROM facturations_staff_sessions AS s
         JOIN facturations_staff_users AS u ON u.business_id=s.business_id AND u.id=s.user_id
        WHERE s.business_id=$1 AND s.user_id=$2 AND s.token_hash=$3
          AND s.revoked_at IS NULL AND s.expires_at > now()
          AND u.enabled AND u.email_verified_at IS NOT NULL AND u.role='OWNER'`,
      [tenant, ownerId, digest]
    );
    if (!result.rows.length) throw new IncidentError('OWNER_REQUIRED', 403);
  }

  async function withOwner({ sessionToken, ownerId }, run, { write = false } = {}) {
    const client = await pool.connect();
    let transaction = false;
    try {
      if (write) { await client.query('BEGIN'); transaction = true; }
      await verifyOwner(client, sessionToken, ownerId);
      const value = await run(client);
      if (transaction) { await client.query('COMMIT'); transaction = false; }
      return value;
    } catch (error) {
      if (transaction) { try { await client.query('ROLLBACK'); } catch { /* Preserve the first error. */ } }
      throw error;
    } finally { client.release(); }
  }

  const day = value => (value instanceof Date ? value.toISOString().slice(0, 10) : value);
  const incidentRow = row => Object.freeze({
    id: row.id, circumstances: row.circumstances,
    categories: Object.freeze([...row.information_categories]),
    affectedCount: row.affected_count === null ? null : Number(row.affected_count),
    occurredFrom: row.occurred_from ? day(row.occurred_from) : null,
    occurredTo: row.occurred_to ? day(row.occurred_to) : null,
    detectedOn: day(row.detected_at),
    eventCount: row.event_count === undefined ? undefined : Number(row.event_count),
    closed: row.closed === undefined ? undefined : Boolean(row.closed),
  });

  async function listIncidents(access) {
    return withOwner(access, async client => {
      const result = await client.query(
        `SELECT i.id,i.circumstances,i.information_categories,i.affected_count,
                i.occurred_from,i.occurred_to,i.detected_at,
                (SELECT count(*) FROM facturations_incident_events e
                  WHERE e.business_id=i.business_id AND e.incident_id=i.id) AS event_count,
                EXISTS (SELECT 1 FROM facturations_incident_events e
                  WHERE e.business_id=i.business_id AND e.incident_id=i.id AND e.kind='CLOSED') AS closed
           FROM facturations_incidents i WHERE i.business_id=$1
          ORDER BY i.detected_at DESC,i.id ASC LIMIT 100`, [tenant]);
      return Object.freeze(result.rows.map(incidentRow));
    });
  }

  async function getIncident({ id, ...access }) {
    if (!UUID.test(id || '')) throw new IncidentError('INVALID_ID');
    return withOwner(access, async client => {
      const found = await client.query(
        `SELECT id,circumstances,information_categories,affected_count,occurred_from,occurred_to,detected_at
           FROM facturations_incidents WHERE business_id=$1 AND id=$2`, [tenant, id]);
      if (!found.rows.length) throw new IncidentError('NOT_FOUND', 404);
      const events = await client.query(
        `SELECT kind,serious_injury_risk,note,happened_at
           FROM facturations_incident_events WHERE business_id=$1 AND incident_id=$2
          ORDER BY id ASC LIMIT 200`, [tenant, id]);
      return Object.freeze({
        ...incidentRow(found.rows[0]),
        events: Object.freeze(events.rows.map(row => Object.freeze({
          kind: row.kind, seriousInjuryRisk: row.serious_injury_risk, note: row.note, happenedOn: day(row.happened_at),
        }))),
      });
    });
  }

  async function recordIncident({ input, ...access }) {
    const incident = validateIncident(input);
    return withOwner(access, async client => {
      const result = await client.query(
        `INSERT INTO facturations_incidents
           (business_id,circumstances,information_categories,affected_count,occurred_from,occurred_to,detected_at,recorded_by)
         VALUES ($1,$2,$3,$4,$5::date,$6::date,$7::date,$8) RETURNING id`,
        [tenant, incident.circumstances, incident.categories, incident.affectedCount,
          incident.occurredFrom, incident.occurredTo, incident.detectedOn, access.ownerId]);
      return Object.freeze({ id: result.rows[0].id });
    }, { write: true });
  }

  async function addEvent({ incidentId, input, ...access }) {
    if (!UUID.test(incidentId || '')) throw new IncidentError('INVALID_ID');
    const event = validateEvent(input);
    return withOwner(access, async client => {
      const found = await client.query(
        'SELECT 1 FROM facturations_incidents WHERE business_id=$1 AND id=$2', [tenant, incidentId]);
      if (!found.rows.length) throw new IncidentError('NOT_FOUND', 404);
      await client.query(
        `INSERT INTO facturations_incident_events
           (business_id,incident_id,kind,serious_injury_risk,note,happened_at,recorded_by)
         VALUES ($1,$2,$3,$4,$5,$6::date,$7)`,
        [tenant, incidentId, event.kind, event.seriousInjuryRisk, event.note, event.happenedOn, access.ownerId]);
      return Object.freeze({ ok: true });
    }, { write: true });
  }

  return Object.freeze({ listIncidents, getIncident, recordIncident, addEvent });
}

module.exports = { createIncidentStore, IncidentError, validateIncident, validateEvent, CATEGORIES, EVENT_KINDS };
