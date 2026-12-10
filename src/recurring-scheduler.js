'use strict';

// Recurring DRAFT scheduler. Generates DRAFT invoices from templates the OWNER already
// approved. It never issues, e-mails, charges or reminds. Off unless explicitly enabled.
// "Today" is the calendar date in America/Toronto so a 23:30 run does not drift a day.

const MIN_INTERVAL_MS = 60 * 1000;
const MAX_INTERVAL_MS = 24 * 60 * 60 * 1000;

function torontoDate(now) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(now);
  const get = (type) => parts.find((p) => p.type === type).value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

function createRecurringScheduler({
  store, intervalMs = 60 * 60 * 1000, now = () => new Date(), logger = console,
  setIntervalImpl = setInterval, clearIntervalImpl = clearInterval,
} = {}) {
  if (!store || typeof store.planDueDraftsAutomatic !== 'function') {
    throw new TypeError('Recurring store with planDueDraftsAutomatic required');
  }
  if (!Number.isInteger(intervalMs) || intervalMs < MIN_INTERVAL_MS || intervalMs > MAX_INTERVAL_MS) {
    throw new TypeError('Scheduler interval must be 1 minute to 24 hours');
  }
  let timer = null;
  let running = false;

  // Never throws and never overlaps itself; log carries counts and an error code only.
  async function tick() {
    if (running) return { skipped: true };
    running = true;
    try {
      const asOf = torontoDate(now());
      const drafts = await store.planDueDraftsAutomatic({ asOf });
      if (drafts.length) logger.info(`recurring-scheduler: ${drafts.length} draft(s) planned for ${asOf}`);
      return { skipped: false, asOf, drafts: drafts.length };
    } catch (error) {
      logger.error(`recurring-scheduler: run failed (${error && error.code ? error.code : 'ERROR'})`);
      return { skipped: false, error: error && error.code ? error.code : 'ERROR' };
    } finally {
      running = false;
    }
  }

  function start() {
    if (timer) return false;
    timer = setIntervalImpl(() => { tick(); }, intervalMs);
    if (timer && typeof timer.unref === 'function') timer.unref();
    return true;
  }

  function stop() {
    if (!timer) return false;
    clearIntervalImpl(timer);
    timer = null;
    return true;
  }

  return Object.freeze({ tick, start, stop });
}

module.exports = { createRecurringScheduler, torontoDate };
