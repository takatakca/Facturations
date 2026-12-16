'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { previewDraft } = require('../src/draft-preview');
const { renderIssuedInvoicePdf, encodePdfWinAnsi } = require('../src/official-invoice-pdf');
const { renderInvoiceValidationPreview } = require('./support/invoice-pdf-validation-preview');

const issuerProfile = {
  version: 3, state: 'VERIFIED', profileHash: 'a'.repeat(64),
  legalName: 'Exemple fictif / Fictional example / Ejemplo ficticio', displayName: 'Test de rendu',
  addressLines: ['100 Example Avenue'], city: 'Montréal', region: 'QC',
  postalCode: 'H0H 0H0', countryCode: 'CA', contactEmail: 'billing@example.test',
  taxRegistrations: [
    { scheme: 'GST', registrationNumber: 'SYNTHETIC-GST-001' },
    { scheme: 'QST', registrationNumber: 'SYNTHETIC-QST-001' },
  ],
};

function fixture({ provider = 'FACTURATIONS', count = 1, name = 'Élodie Exemple',
  description = 'Révision du résumé à Montréal', notes = 'Merci — essai fictif sans valeur.' } = {}) {
  const snapshot = previewDraft({
    customer: { name, email: 'client@example.test', address: '123, rue de Montréal, Québec' },
    currency: 'CAD', invoiceDate: '2026-09-25', dueDate: '2026-10-25', notes,
    lines: Array.from({ length: count }, (_, i) => ({
      description: count === 1 ? description : description + (i + 1),
      quantity: 2, unitPriceCents: 5500, discountCents: 1000, taxable: true,
    })),
    taxes: [
      { code: 'TPS', label: 'TPS', rateMilliPercent: 5000 },
      { code: 'TVQ', label: 'TVQ', rateMilliPercent: 9975 },
    ],
  });
  return {
    provider, providerInvoiceId: provider.toLowerCase() + '-22222222-2222-4222-8222-222222222222',
    officialInvoiceNumber: 'TEST-1001', providerConfirmedAt: '2026-09-25T14:30:00.000Z',
    status: 'ISSUED_CONFIRMED', deliveryState: 'NOT_AUTHORIZED', snapshot,
  };
}

// Inspect the actual generated streams. Keep raw WinAnsi bytes comparable on
// platforms without Poppler or Windows-1252 support in TextDecoder.
function readPages(bytes) {
  const pdf = bytes.toString('ascii');
  assert.match(pdf, /^%PDF-1\.4/);
  const xrefOffset = Number(/startxref\n(\d+)\n%%EOF/.exec(pdf)[1]);
  assert.equal(pdf.slice(xrefOffset, xrefOffset + 4), 'xref');
  const pages = Array.from(pdf.matchAll(/\nstream\n([\s\S]*?)\nendstream/g), ([, stream]) =>
    Array.from(stream.matchAll(/<([0-9a-f]+)> Tj/g), ([, hex]) => Buffer.from(hex, 'hex').toString('latin1')));
  assert.equal(pages.length, Number(/\/Count (\d+)/.exec(pdf)[1]));
  return pages;
}

const encoded = value => encodePdfWinAnsi(value).toString('latin1');

test('validation previews require one explicit language and preserve original provider and CAD values', () => {
  const labels = {
    fr: ['Aperçu de validation — Sans valeur de facture', 'Fournisseur', 'Échéance', 'rabais', 'Taxes'],
    en: ['Validation preview — Not an invoice', 'Provider', 'Due date', 'discount', 'Taxes'],
    es: ['Vista previa de validación — Sin valor de factura', 'Proveedor', 'Vencimiento', 'descuento', 'Impuestos'],
  };
  for (const language of Object.keys(labels)) {
    for (const provider of ['FACTURATIONS', 'WAVE']) {
      const invoice = fixture({ provider, name: 'Lucía Peña', notes: '¡Gracias! (ensayo) > Tj ET' });
      const options = { language, invoice, issuerProfile };
      const preview = renderInvoiceValidationPreview(options);
      assert.equal(preview.kind, 'VALIDATION_PREVIEW_ONLY');
      assert.deepEqual(preview, renderInvoiceValidationPreview(options));
      const [page] = readPages(preview.bytes);
      const [banner, heading, due, discount, taxes] = labels[language];
      for (const text of [banner, heading + ': ' + provider, due + ': 2026-10-25',
        'Lucía Peña', invoice.snapshot.notes, issuerProfile.legalName,
        '2 x 55.00 CAD - ' + discount + ' 10.00 CAD = 100.00 CAD',
        'TPS (TPS) 5.000%: 5.00 CAD', 'TVQ (TVQ) 9.975%: 9.98 CAD',
        taxes + ': 14.98 CAD', 'Total: 114.98 CAD']) {
        assert.ok(page.some(row => row.includes(encoded(text))), text);
      }
      assert.ok(!page.join(' ').includes(provider === 'WAVE' ? 'FACTURATIONS' : 'WAVE'));
      assert.doesNotMatch(page.join(' '), /VERIFIED|ISSUED_CONFIRMED|FACTURE \/ INVOICE/);
    }
  }
});

test('preview rejects language fallbacks, invalid profiles, unsupported characters and altered accounting', () => {
  const invoice = fixture();
  for (const language of [undefined, 'EN', 'de', 'constructor', ['fr']]) {
    assert.throws(() => renderInvoiceValidationPreview({ invoice, language }),
      { code: 'PREVIEW_LANGUAGE_REQUIRED' });
  }
  const render = (input, profile) =>
    renderInvoiceValidationPreview({ invoice: input, language: 'fr', issuerProfile: profile });
  assert.throws(() => render({ ...invoice, provider: 'OTHER' }), { code: 'ISSUED_INVOICE_REQUIRED' });
  assert.throws(() => render(invoice, { ...issuerProfile, state: 'DRAFT' }),
    { code: 'VERIFIED_ISSUER_PROFILE_REQUIRED' });
  assert.throws(() => render(fixture({ name: 'Client 🙂' })), { code: 'UNSUPPORTED_PDF_CHARACTER' });
  const tax = fixture();
  tax.snapshot.taxes[0].amountCents++;
  assert.throws(() => render(tax), { code: 'ISSUED_SNAPSHOT_TAX_MISMATCH' });
  const line = fixture();
  line.snapshot.lines[0].lineTotalCents++;
  assert.throws(() => render(line), { code: 'ISSUED_SNAPSHOT_LINE_MISMATCH' });
  invoice.snapshot.totalCents++;
  assert.throws(() => render(invoice), { code: 'ISSUED_SNAPSHOT_TOTAL_MISMATCH' });
});

test('wide Helvetica glyphs wrap by measured advances and narrow glyphs fit without clipping', () => {
  const wide = 'W'.repeat(84);
  const invoice = fixture({ name: wide + 'FINX', description: wide + 'FINY', notes: wide + 'FINZ' });
  const [page] = readPages(renderInvoiceValidationPreview({ invoice, language: 'en' }).bytes);
  for (const suffix of ['FINX', 'FINY', 'FINZ']) assert.ok(page.join('').includes(wide + suffix));
  // 52 ten-point W glyphs at 944/1000 em fit into 495 pt. A 53rd would not.
  assert.ok(page.includes('W'.repeat(52)));
  assert.ok(!page.some(row => row.includes('W'.repeat(53))));
  assert.ok(!page.includes('1.'));
  const narrow = 'i'.repeat(150);
  const other = renderInvoiceValidationPreview({ invoice: fixture({ name: narrow }), language: 'en' });
  assert.ok(readPages(other.bytes)[0].includes(narrow));
});

test('every page carries the warning and keeps every full description with its actual calculation', () => {
  const invoice = fixture({ count: 50, description: 'W'.repeat(240) + 'item' });
  for (const profile of [null, issuerProfile]) {
    const { bytes } = renderInvoiceValidationPreview({ invoice, language: 'es', issuerProfile: profile });
    const pages = readPages(bytes);
    assert.ok(pages.length > 1);
    let next = 1;
    pages.forEach((page, index) => {
      assert.equal(page[1], encoded('Vista previa de validación — Sin valor de factura'));
      assert.ok(page.at(-1).startsWith(encoded('Página ' + (index + 1) + ' / ' + pages.length)));
      const starts = page.filter(row => /^\d+\. W/.test(row)).length;
      const ends = page.filter(row => row.endsWith(' = 100.00 CAD')).length;
      assert.equal(ends, starts);
      for (let i = 0; i < starts; i++, next++) {
        const group = next + '. ' + invoice.snapshot.lines[next - 1].description +
          '2 x 55.00 CAD - descuento 10.00 CAD = 100.00 CAD';
        assert.ok(page.join('').includes(group));
      }
    });
    assert.equal(next, 51);
    const totals = pages.find(page => page.includes('Total: 5748.75 CAD'));
    assert.ok(totals.join('').includes('50. ' + invoice.snapshot.lines[49].description));
  }
});

test('historical v1 and v2 synthetic bytes retain the pre-preview SHA-256 fingerprints', () => {
  const invoice = fixture();
  const original = structuredClone(invoice);
  for (const [profile, expected] of [
    [null, '1aa01fb619ac6d2b9f971166035d0ad11366b8d6172d9b8900f7712a045aa842'],
    [issuerProfile, '4bc09f5f0fbf3ff6ea319a8eebb1ca18e2bb59fdfe4cdc0dda99b4dbe13cd0fb'],
  ]) {
    renderInvoiceValidationPreview({ invoice, language: 'fr', issuerProfile: profile });
    const pdf = renderIssuedInvoicePdf(invoice, profile);
    assert.equal(createHash('sha256').update(pdf).digest('hex'), expected);
  }
  assert.deepEqual(invoice, original);
});
