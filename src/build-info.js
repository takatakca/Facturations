'use strict';

// Non-secret build identifier exposed by /health so that the deployed revision can be checked from outside.
// Source, in order: FACTURATIONS_BUILD_ID (explicit), SOURCE_COMMIT (set by some platforms at build/deploy).
// Accepts only a lowercase hexadecimal commit hash of 7–40 characters (a public Git SHA); anything else,
// including absence, yields null so that /health reports 'unknown' instead of echoing arbitrary text.
const SHA = /^[0-9a-f]{7,40}$/;

function normalizeBuildId(raw) {
  if (typeof raw !== 'string') return null;
  const value = raw.trim().toLowerCase();
  return SHA.test(value) ? value : null;
}

function buildIdentifier(env = process.env) {
  for (const name of ['FACTURATIONS_BUILD_ID', 'SOURCE_COMMIT']) {
    const value = normalizeBuildId(env?.[name]);
    if (value !== null) return value;
  }
  return null;
}

module.exports = { buildIdentifier, normalizeBuildId };
