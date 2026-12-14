'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { previewDraft, DraftValidationError } = require('../src/draft-preview');

function draft({ lines, taxes = [] }) {
  return {
    currency: 'CAD',
    customer: { name: 'Synthetic customer', email: 'customer@example.test' },
    invoiceDate: '2026-12-14',
    dueDate: '2027-01-13',
    notes: null,
    lines,
    taxes,
  };
}
const tax = (code, rateMilliPercent) => ({ code, label: code, rateMilliPercent });
const line = (quantity, unitPriceCents, discountCents = 0, taxable = true) =>
  ({ description: 'Synthetic line', quantity, unitPriceCents, discountCents, taxable });

test('rounds exact half-cent boundaries half-up for TPS and TVQ independently', () => {
  const result = previewDraft(draft({
    lines: [line(1, 10), line(1, 2000)],
    taxes: [tax('TPS', 5000), tax('TVQ', 9975)],
  }));
  assert.equal(result.taxableSubtotalCents, 2010);
  assert.deepEqual(result.taxes.map(x => x.amountCents), [
    Number((2010n * 5000n + 50000n) / 100000n),
    Number((2010n * 9975n + 50000n) / 100000n),
  ]);
  assert.equal(result.taxes[0].amountCents, 101);
  assert.equal(result.taxes[1].amountCents, 200);
});

test('discount equal to gross produces zero line value and no taxable base', () => {
  const result = previewDraft(draft({
    lines: [line(3, 1250, 3750, true), line(2, 500, 0, false)],
    taxes: [tax('TPS', 5000), tax('TVQ', 9975)],
  }));
  assert.deepEqual(result.lines.map(x => x.lineTotalCents), [0, 1000]);
  assert.equal(result.subtotalCents, 1000);
  assert.equal(result.taxableSubtotalCents, 0);
  assert.deepEqual(result.taxes.map(x => x.amountCents), [0, 0]);
  assert.equal(result.totalCents, 1000);
});

test('deterministic property sweep: integer arithmetic, tax base, and total conservation', () => {
  let seed = 0x51a7c0de;
  const next = max => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed % (max + 1);
  };
  for (let sample = 0; sample < 250; sample += 1) {
    const lines = Array.from({ length: 1 + next(5) }, () => {
      const quantity = 1 + next(25);
      const unitPriceCents = next(250000);
      const gross = quantity * unitPriceCents;
      return line(quantity, unitPriceCents, next(gross), next(1) === 1);
    });
    const taxes = [tax('TAX_A', next(100000)), tax('TAX_B', next(100000))];
    const result = previewDraft(draft({ lines, taxes }));
    const subtotal = lines.reduce((sum, item) =>
      sum + BigInt(item.quantity) * BigInt(item.unitPriceCents) - BigInt(item.discountCents), 0n);
    const taxable = lines.reduce((sum, item) => sum + (item.taxable
      ? BigInt(item.quantity) * BigInt(item.unitPriceCents) - BigInt(item.discountCents) : 0n), 0n);
    const expectedTaxes = taxes.map(item =>
      (taxable * BigInt(item.rateMilliPercent) + 50000n) / 100000n);
    assert.equal(result.subtotalCents, Number(subtotal), `subtotal sample ${sample}`);
    assert.equal(result.taxableSubtotalCents, Number(taxable), `tax base sample ${sample}`);
    assert.deepEqual(result.taxes.map(x => x.amountCents), expectedTaxes.map(Number), `tax sample ${sample}`);
    assert.equal(result.totalCents, Number(subtotal + expectedTaxes.reduce((a, b) => a + b, 0n)),
      `total sample ${sample}`);
    assert.ok(result.taxableSubtotalCents <= result.subtotalCents);
  }
});

test('aggregate subtotal and final total limits fail closed without unsafe numbers', () => {
  const maxLine = line(1000, 100000000, 0, true); // 100,000,000,000 cents
  assert.throws(() => previewDraft(draft({ lines: Array(11).fill(maxLine) })),
    error => error instanceof DraftValidationError && error.code === 'AMOUNT_TOO_LARGE');

  const atLimit = previewDraft(draft({ lines: Array(10).fill(maxLine) }));
  assert.equal(atLimit.subtotalCents, 1000000000000);
  assert.throws(() => previewDraft(draft({
    lines: Array(10).fill(maxLine),
    taxes: [tax('CUSTOM', 100000)],
  })), error => error instanceof DraftValidationError && error.code === 'AMOUNT_TOO_LARGE');
});

test('maximum tax rate, zero tax rate, and untaxed lines remain deterministic', () => {
  const result = previewDraft(draft({
    lines: [line(1, 12345, 0, true), line(1, 999, 0, false)],
    taxes: [tax('ZERO', 0), tax('MAX', 100000)],
  }));
  assert.deepEqual(result.taxes.map(x => x.amountCents), [0, 12345]);
  assert.equal(result.totalCents, 25689);
});

test('rejects unsafe integer and aggregate input edges before persistence', () => {
  assert.throws(() => previewDraft(draft({ lines: [line(Number.MAX_SAFE_INTEGER, 1)] })),
    error => error instanceof DraftValidationError && error.code === 'INVALID_QUANTITY');
  assert.throws(() => previewDraft(draft({ lines: [line(1, 100000001)] })),
    error => error instanceof DraftValidationError && error.code === 'INVALID_UNIT_PRICE');
});
