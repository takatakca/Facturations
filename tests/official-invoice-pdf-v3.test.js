'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { previewDraft } = require('../src/draft-preview');
const { renderIssuedInvoicePdf, encodePdfWinAnsi } = require('../src/official-invoice-pdf');
const { renderIssuedInvoicePdfV3, PDF_V3_RENDER_VERSION } = require('../src/official-invoice-pdf-v3');
const { computeIssuerProfileHash } = require('../src/issuer-profile-store');

const historicalIssuerProfile = {
  version: 3, state: 'VERIFIED', profileHash: 'a'.repeat(64),
  legalName: 'Exemple fictif / Fictional example / Ejemplo ficticio', displayName: 'Test de rendu',
  addressLines: ['100 Example Avenue'], city: 'Montréal', region: 'QC',
  postalCode: 'H0H 0H0', countryCode: 'CA', contactEmail: 'billing@example.test',
  taxRegistrations: [
    { scheme: 'GST', registrationNumber: 'SYNTHETIC-GST-001' },
    { scheme: 'QST', registrationNumber: 'SYNTHETIC-QST-001' },
  ],
};
// The legacy fixture uses the exact historical fingerprint 'a'*64; a new v3
// document must instead use the verified canonical hash of its profile fields.
const issuerProfile = Object.freeze({
  ...historicalIssuerProfile,
  profileHash: computeIssuerProfileHash(historicalIssuerProfile),
});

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

test('v3 issued renderer requires explicit language and preserve original provider and CAD values', () => {
  const labels = {
    fr: ['FACTURE / INVOICE', 'Fournisseur', 'Échéance', 'rabais', 'Taxes'],
    en: ['INVOICE / FACTURE', 'Provider', 'Due date', 'discount', 'Taxes'],
    es: ['FACTURA / INVOICE', 'Proveedor', 'Vencimiento', 'descuento', 'Impuestos'],
  };
  for (const language of Object.keys(labels)) {
    for (const provider of ['FACTURATIONS', 'WAVE']) {
      const invoice = fixture({ provider, name: 'Lucía Peña', notes: '¡Gracias! (ensayo) > Tj ET' });
      const options = { language, invoice, issuerProfile };
      const preview = renderIssuedInvoicePdfV3(options);
      assert.equal(preview.renderVersion, PDF_V3_RENDER_VERSION);
      assert.deepEqual(preview, renderIssuedInvoicePdfV3(options));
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
      assert.ok(page[1] === encoded(banner));
      assert.ok(!page.join(' ').includes('Aperçu de validation'));
    }
  }
});

test('v3 rejects language fallbacks, invalid profiles, unsupported characters and altered accounting', () => {
  const invoice = fixture();
  for (const language of [undefined, 'EN', 'de', 'constructor', ['fr']]) {
    assert.throws(() => renderIssuedInvoicePdfV3({ invoice, language }),
      { code: 'PDF_V3_LANGUAGE_REQUIRED' });
  }
  const render = (input, profile = issuerProfile) =>
    renderIssuedInvoicePdfV3({ invoice: input, language: 'fr', issuerProfile: profile });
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
  const pages = readPages(renderIssuedInvoicePdfV3({ invoice, language: 'en', issuerProfile }).bytes);
  const page = pages.flat();
  for (const suffix of ['FINX', 'FINY', 'FINZ']) assert.ok(page.join('').includes(wide + suffix));
  // 52 ten-point W glyphs at 944/1000 em fit into 495 pt. A 53rd would not.
  assert.ok(page.includes('W'.repeat(52)));
  assert.ok(!page.some(row => row.includes('W'.repeat(53))));
  assert.ok(!page.includes('1.'));
  const narrow = 'i'.repeat(150);
  const other = renderIssuedInvoicePdfV3({ invoice: fixture({ name: narrow }), language: 'en', issuerProfile });
  assert.ok(readPages(other.bytes)[0].includes(narrow));
});

test('every page carries the official v3 title and keeps every full description with its actual calculation', () => {
  const invoice = fixture({ count: 50, description: 'W'.repeat(240) + 'item' });
  for (const profile of [issuerProfile]) {
    const { bytes } = renderIssuedInvoicePdfV3({ invoice, language: 'es', issuerProfile: profile });
    const pages = readPages(bytes);
    assert.ok(pages.length > 1);
    let next = 1;
    pages.forEach((page, index) => {
      assert.equal(page[1], encoded('FACTURA / INVOICE'));
      // The reference from page one must be visibly repeated on every
      // continuation page, not hidden in metadata or dropped by pagination.
      if (index > 0) {
        assert.equal(page[2], encoded('Referencia: TEST-1001'));
      }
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

test('v3 prints two measured reference lines on continuation pages without truncating', () => {
  const invoice = fixture({ count: 50, description: 'Service synthétique ' });
  invoice.officialInvoiceNumber = 'W'.repeat(56);
  const { bytes } = renderIssuedInvoicePdfV3({ invoice, language: 'es', issuerProfile });
  const pages = readPages(bytes);
  assert.ok(pages.length > 1);
  const streams = [...bytes.toString('ascii').matchAll(/\nstream\n([\s\S]*?)\nendstream/g)]
    .map(([, stream]) => stream);
  assert.equal(streams.length, pages.length);
  for (const [index, page] of pages.entries()) {
    if (index === 0) continue;
    assert.equal(page[1], encoded('FACTURA / INVOICE'));
    const header = page.slice(2, 4).join('').replace(/\s/gu, '');
    assert.equal(header, encoded('Referencia:' + invoice.officialInvoiceNumber));
    // The two header baselines (744/732 pt) are above the first body baseline
    // (700 pt), with no loss of the 80 pt bottom margin.
    assert.match(streams[index], /1 0 0 1 50 744 Tm </);
    assert.match(streams[index], /1 0 0 1 50 732 Tm </);
    assert.match(streams[index], /1 0 0 1 50 700 Tm </);
  }
});

test('v3 refuses identifiers that exceed reserved continuation header space', () => {
  const invoice = fixture({ count: 50 });
  invoice.officialInvoiceNumber = 'W'.repeat(250);
  assert.throws(() => renderIssuedInvoicePdfV3({ invoice, language: 'fr', issuerProfile }),
    { code: 'PDF_V3_CONTINUATION_REF_TOO_LONG', statusCode: 409 });
});

test('historical v1 and v2 synthetic bytes retain the pre-preview SHA-256 fingerprints', () => {
  const invoice = fixture();
  const original = structuredClone(invoice);
  for (const [profile, expected] of [
    [null, '1aa01fb619ac6d2b9f971166035d0ad11366b8d6172d9b8900f7712a045aa842'],
    [historicalIssuerProfile, '4bc09f5f0fbf3ff6ea319a8eebb1ca18e2bb59fdfe4cdc0dda99b4dbe13cd0fb'],
  ]) {
    const pdf = renderIssuedInvoicePdf(invoice, profile);
    assert.equal(createHash('sha256').update(pdf).digest('hex'), expected);
  }
  assert.deepEqual(invoice, original);
});


test('v3 refuses absent or non-verified issuers and remains an explicitly opt-in version', () => {
  const invoice = fixture();
  assert.throws(() => renderIssuedInvoicePdfV3({ invoice, language: 'fr' }),
    { code: 'VERIFIED_ISSUER_PROFILE_REQUIRED' });
  assert.throws(() => renderIssuedInvoicePdfV3({ invoice, language: 'fr',
    issuerProfile: { ...issuerProfile, state: 'DRAFT' } }),
  { code: 'VERIFIED_ISSUER_PROFILE_REQUIRED' });
  const { renderVersion, bytes } = renderIssuedInvoicePdfV3({ invoice, language: 'fr', issuerProfile });
  assert.equal(renderVersion, 'invoice-pdf-v3-issuer-winansi');
  assert.equal(bytes.subarray(0, 8).toString('ascii'), '%PDF-1.4');
  assert.ok(bytes.subarray(-32).toString('ascii').includes('%%EOF'));
  assert.deepEqual(renderIssuedInvoicePdfV3({ invoice, language: 'fr', issuerProfile }).bytes, bytes);
  const text = readPages(bytes).flat().join(' ');
  assert.ok(text.includes(encoded('Fournisseur: FACTURATIONS')));
  assert.ok(!text.includes(encoded('Fournisseur: WAVE')));
});

test('v3 rejects VERIFIED issuer profiles whose canonical identity hash has drifted', () => {
  const invoice = fixture();
  const render = profile =>
    renderIssuedInvoicePdfV3({ invoice, language: 'fr', issuerProfile: profile });
  assert.equal(issuerProfile.profileHash, computeIssuerProfileHash(issuerProfile));
  for (const altered of [
    historicalIssuerProfile, // a syntactically valid but unverified hash
    { ...issuerProfile, legalName: 'Autre entité fictive' },
    { ...issuerProfile, addressLines: ['999 Example Boulevard'] },
    { ...issuerProfile, taxRegistrations: [
      { scheme: 'GST', registrationNumber: 'SYNTHETIC-GST-CHANGED' },
      ...issuerProfile.taxRegistrations.slice(1),
    ] },
    { ...issuerProfile, profileHash: 'b'.repeat(64) },
  ]) {
    assert.throws(() => render(altered),
      { code: 'PDF_V3_ISSUER_PROFILE_HASH_MISMATCH', statusCode: 409 });
  }
  // A profile is still a pure fixture. Owner, tenant and verification provenance
  // need independent checks by the future authorized issuer-binding store.
  assert.ok(render(issuerProfile).bytes.length > 500);
});

test('v3 preserves existing notes validation and encodes text safely as hex', () => {
  // previewDraft rejects newlines in notes. The v3 candidate must never weaken
  // that existing immutable snapshot invariant merely to improve PDF layout.
  assert.throws(() => fixture({ notes: 'Première ligne\nDeuxième ligne' }),
    { code: 'INVALID_NOTES' });
  const invoice = fixture({ notes: 'Merci (essai) > Tj ET' });
  const pdf = renderIssuedInvoicePdfV3({ invoice, language: 'fr', issuerProfile }).bytes;
  const text = readPages(pdf).flat().join(' ');
  assert.ok(text.includes(encoded(invoice.snapshot.notes)));
  assert.ok(!pdf.toString('ascii').includes('Merci (essai) > Tj ET'));
});

test('oversized verified identity blocks fail closed instead of overlapping pages', () => {
  const invoice = fixture();
  const oversized = { ...issuerProfile, legalName: 'W'.repeat(5000) };
  // Keep the canonical identity signature valid to exercise the next independent
  // boundary: refusal of a profile block too tall to fit one PDF page.
  const giant = { ...oversized, profileHash: computeIssuerProfileHash(oversized) };
  assert.throws(() => renderIssuedInvoicePdfV3({ invoice, language: 'fr', issuerProfile: giant }),
    { code: 'PDF_V3_BLOCK_TOO_TALL' });
});

test('legacy stores remain explicitly on their existing immutable render versions', () => {
  const { ISSUED_INVOICE_PDF_RENDER_VERSION } = require('../src/issued-invoice-document-store');
  const { QUALIFIED_INVOICE_PDF_RENDER_VERSION } = require('../src/qualified-invoice-document-store');
  assert.equal(ISSUED_INVOICE_PDF_RENDER_VERSION, 'invoice-pdf-v1-winansi');
  assert.equal(QUALIFIED_INVOICE_PDF_RENDER_VERSION, 'invoice-pdf-v2-issuer-winansi');
  assert.notEqual(PDF_V3_RENDER_VERSION, ISSUED_INVOICE_PDF_RENDER_VERSION);
  assert.notEqual(PDF_V3_RENDER_VERSION, QUALIFIED_INVOICE_PDF_RENDER_VERSION);
});
