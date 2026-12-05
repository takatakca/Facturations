'use strict';

// Legal Québec sales-tax rates, in milli-percent (5000 = 5.000 %).
//   TPS / GST : 5 %      (federal)
//   TVQ / QST : 9.975 %  (Québec)
// The retired Wave account displayed these two labels inverted ("TPS 9,975 %",
// "TVQ 5 %", docs/CARTE-WAVE-2026-12-04.md). Nothing here is copied from Wave:
// a tax NAMED after one of these taxes must carry that tax's legal rate, so an
// inverted pair can never reach an immutable draft, an approval or a PDF.
// Applicability (which lines are taxable, exemptions, other provinces) remains
// a human review; other tax codes are not constrained by this module.
const QUEBEC_SALES_TAXES = Object.freeze([
  Object.freeze({ code: 'TPS', label: 'TPS', rateMilliPercent: 5000 }),
  Object.freeze({ code: 'TVQ', label: 'TVQ', rateMilliPercent: 9975 }),
]);

const LEGAL_RATE_BY_NAME = Object.freeze({ TPS: 5000, GST: 5000, TVQ: 9975, QST: 9975 });

// "TPS", "tvq", "GST/TPS", "TVQ (Québec)", "Example QST" → the taxes named.
function namedTaxes(value) {
  if (typeof value !== 'string') return [];
  return value.toUpperCase().split(/[^A-Z0-9]+/u).filter(word => Object.hasOwn(LEGAL_RATE_BY_NAME, word));
}

/**
 * True when a tax named TPS/GST/TVQ/QST (by code or by label) carries the
 * legal rate of every tax it names. A tax that names none is not constrained.
 */
function hasLegalQuebecRate({ code, label, rateMilliPercent }) {
  return [...namedTaxes(code), ...namedTaxes(label)]
    .every(name => LEGAL_RATE_BY_NAME[name] === rateMilliPercent);
}

module.exports = { QUEBEC_SALES_TAXES, LEGAL_RATE_BY_NAME, hasLegalQuebecRate };
