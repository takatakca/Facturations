'use strict';

// Non-secret build identifier exposed by /health and /ready so that the deployed revision can be checked from outside.
// Both sources must agree when configured. A stale override must not hide a different deployment.
// Accepts only a lowercase hexadecimal commit hash of 7–40 characters (a public Git SHA); anything else,
// including absence, yields null so the server reports 'unknown' instead of echoing arbitrary text.
const SHA = /^[0-9a-f]{7,40}$/;

function normalizeBuildId(raw) {
  if (typeof raw !== 'string') return null;
  const value = raw.trim().toLowerCase();
  return SHA.test(value) ? value : null;
}

function buildIdentifier(env = process.env) {
  let build = null;
  for (const name of ['FACTURATIONS_BUILD_ID', 'SOURCE_COMMIT']) {
    const raw = env?.[name];
    if (raw === undefined || raw === '') continue;
    const value = normalizeBuildId(raw);
    if (!value || (build !== null && build !== value)) return null;
    build = value;
  }
  return build;
}

module.exports = { buildIdentifier, normalizeBuildId };
