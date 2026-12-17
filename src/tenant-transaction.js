'use strict';

// Establishes a server-derived tenant context for one PostgreSQL transaction.
// The custom GUC is defense in depth for future RLS policies, not protection
// against arbitrary SQL execution or a compromised runtime role.
function validateBusinessId(value) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > 200) {
    throw new TypeError('Dedicated business ID required');
  }
  return value.trim();
}

async function withTenantTransaction(pool, businessId, work, { readOnlyRepeatableRead = false } = {}) {
  if (!pool || typeof pool.connect !== 'function') {
    throw new TypeError('Dedicated PostgreSQL pool required');
  }
  if (typeof work !== 'function') {
    throw new TypeError('Tenant transaction callback required');
  }
  if (typeof readOnlyRepeatableRead !== 'boolean') {
    throw new TypeError('Tenant transaction mode must be boolean');
  }
  const tenant = validateBusinessId(businessId);
  const client = await pool.connect();
  let begun = false;
  let commitAttempted = false;
  let releaseError = null;
  try {
    await client.query(readOnlyRepeatableRead ? 'BEGIN READ ONLY ISOLATION LEVEL REPEATABLE READ' : 'BEGIN');
    begun = true;
    const context = await client.query(
      "SELECT set_config('app.business_id', $1, true) AS business_id",
      [tenant]
    );
    if (!context.rows || !context.rows[0] || context.rows[0].business_id !== tenant) {
      throw new Error('TENANT_CONTEXT_NOT_ESTABLISHED');
    }
    const result = await work(client);
    commitAttempted = true;
    await client.query('COMMIT');
    begun = false;
    return result;
  } catch (error) {
    // BEGIN or COMMIT may have reached PostgreSQL even when its response
    // was lost. Never recycle such a connection or retry the callback.
    if (!begun || commitAttempted) releaseError = error;
    if (begun) {
      try {
        await client.query('ROLLBACK');
      } catch (rollbackError) {
        // A connection with an uncertain transaction state must not return
        // to the pool. node-postgres destroys the client when release(error)
        // receives an error.
        releaseError = rollbackError;
      }
    }
    throw error;
  } finally {
    client.release(releaseError);
  }
}

module.exports = { withTenantTransaction };
