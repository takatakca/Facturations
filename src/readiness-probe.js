'use strict';

function createReadinessProbe({ pool } = {}) {
  if (!pool || typeof pool.query !== 'function') {
    throw new TypeError('Dedicated PostgreSQL pool required');
  }
  let draining = false;

  async function check() {
    if (draining) return false;
    try {
      const result = await pool.query('SELECT 1 AS ok');
      if (draining || result.rows?.[0]?.ok !== 1) return false;
      // A bare SELECT 1 can succeed before any invoice migrations have run.
      // LIMIT 0 checks that essential tenant-owned tables exist AND that the
      // dedicated runtime role can SELECT them without loading customer data.
      // Migration 047 establishes the first-party catalog in this release.
      await pool.query(
        'SELECT 1 FROM public.invoice_customers AS c ' +
        'CROSS JOIN public.facturations_catalog_products AS p ' +
        'CROSS JOIN public.facturations_catalog_product_events AS e LIMIT 0'
      );
      // SIGTERM can arrive while either PostgreSQL query is in flight.
      return !draining;
    } catch {
      return false;
    }
  }

  function markDraining() {
    draining = true;
  }

  return Object.freeze({ check, markDraining });
}

module.exports = { createReadinessProbe };
