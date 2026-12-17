'use strict';

// Isolated, opt-in PDF v3 candidate. Historical v1/v2 renderers and archives remain unchanged.
// This module is NOT wired to issuance, PDF stores, downloads or delivery.
const { validateIssuedInvoice, validateIssuerProfile, encodePdfWinAnsi, OfficialInvoicePdfError } =
  require('./official-invoice-pdf');
const { computeIssuerProfileHash } = require('./issuer-profile-store');

const RENDER_VERSION = 'invoice-pdf-v3-issuer-winansi';

// Standard PDF Helvetica advance widths in 1/1000 em, WinAnsi codes 0x20..0xff.
// Courier has a constant width. The same fonts are declared in the PDF resources.
const HELVETICA = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278,
  556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556,
  1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778,
  667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556,
  333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556,
  556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584, 350,
  556, 350, 222, 556, 333, 1000, 556, 556, 333, 1000, 667, 333, 1000, 350, 611, 350,
  350, 222, 222, 333, 333, 350, 556, 1000, 333, 1000, 500, 333, 944, 350, 500, 667,
  278, 333, 556, 556, 556, 556, 260, 556, 333, 737, 370, 556, 584, 333, 737, 333,
  400, 584, 333, 333, 333, 556, 537, 278, 333, 333, 365, 556, 834, 834, 834, 611,
  667, 667, 667, 667, 667, 667, 1000, 722, 667, 667, 667, 667, 278, 278, 278, 278,
  722, 722, 778, 778, 778, 778, 778, 584, 778, 722, 722, 722, 722, 667, 667, 611,
  556, 556, 556, 556, 556, 556, 889, 500, 556, 556, 556, 556, 278, 278, 278, 278,
  556, 556, 556, 556, 556, 556, 556, 584, 611, 556, 556, 556, 556, 500, 556, 500,
];
const HELVETICA_BOLD = [
  278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278,
  556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611,
  975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778,
  667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556,
  333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611,
  611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584, 350,
  556, 350, 278, 556, 500, 1000, 556, 556, 333, 1000, 667, 333, 1000, 350, 611, 350,
  350, 278, 278, 500, 500, 350, 556, 1000, 333, 1000, 556, 333, 944, 350, 500, 667,
  278, 333, 556, 556, 556, 556, 280, 556, 333, 737, 370, 556, 584, 333, 737, 333,
  400, 584, 333, 333, 333, 611, 556, 278, 333, 333, 365, 556, 834, 834, 834, 611,
  722, 722, 722, 722, 722, 722, 1000, 722, 667, 667, 667, 667, 278, 278, 278, 278,
  722, 722, 778, 778, 778, 778, 778, 584, 778, 722, 722, 722, 722, 667, 667, 611,
  556, 556, 556, 556, 556, 556, 889, 556, 556, 556, 556, 556, 278, 278, 278, 278,
  611, 611, 611, 611, 611, 611, 611, 584, 611, 611, 611, 611, 611, 556, 611, 556,
];

const LABELS = {
  fr: {
    banner: 'FACTURE / INVOICE', page: 'Page',
    reference: 'Référence', provider: 'Fournisseur', id: 'Identifiant fournisseur',
    confirmed: 'Confirmation', issuer: 'Émetteur', profile: 'Profil', customer: 'Client',
    date: 'Date de facture', due: 'Échéance', items: 'Détails', discount: 'rabais',
    subtotal: 'Sous-total', taxes: 'Taxes', total: 'Total', notes: 'Notes',
  },
  en: {
    banner: 'INVOICE / FACTURE', page: 'Page',
    reference: 'Reference', provider: 'Provider', id: 'Provider ID',
    confirmed: 'Confirmation', issuer: 'Issuer', profile: 'Profile', customer: 'Customer',
    date: 'Invoice date', due: 'Due date', items: 'Details', discount: 'discount',
    subtotal: 'Subtotal', taxes: 'Taxes', total: 'Total', notes: 'Notes',
  },
  es: {
    banner: 'FACTURA / INVOICE', page: 'Página',
    reference: 'Referencia', provider: 'Proveedor', id: 'ID del proveedor',
    confirmed: 'Confirmación', issuer: 'Emisor', profile: 'Perfil', customer: 'Cliente',
    date: 'Fecha de factura', due: 'Vencimiento', items: 'Detalles', discount: 'descuento',
    subtotal: 'Subtotal', taxes: 'Impuestos', total: 'Total', notes: 'Notas',
  },
};

const PRINT_WIDTH = 495; // A4, 50 pt margin on either side.
const BODY_TOP = 724;
// Reserve a separate header area on every continuation page for up to two
// measured reference lines. Do not push body text into the footer margin.
const CONTINUATION_BODY_TOP = 700;
const BODY_BOTTOM = 80;

function rows(text, font = 'F1', size = 10) {
  // One WinAnsi byte per supported character. Measure before splitting, keeping
  // whole words when possible and breaking a long identifier without truncation.
  // Notes may contain newlines. Preserve them as separate rows rather than
  // allowing a control byte into a PDF text instruction.
  const widths = font === 'F1' ? HELVETICA : HELVETICA_BOLD;
  const result = [];
  for (const paragraph of text.replace(/\r\n?/gu, '\n').split('\n')) {
    if (!paragraph) {
      result.push({ text: ' ', font, size, height: size + 4 });
      continue;
    }
    const bytes = encodePdfWinAnsi(paragraph);
    let start = 0;
    while (start < bytes.length) {
      let end = start;
      let lastSpace = -1;
      let width = 0;
      while (end < bytes.length) {
        width += size * (font === 'F3' ? 600 : widths[bytes[end] - 32]);
        if (width > PRINT_WIDTH * 1000) break;
        if (bytes[end] === 32) lastSpace = end;
        end++;
      }
      if (end === start) throw new OfficialInvoicePdfError('PDF_V3_GLYPH_TOO_WIDE', 409);
      if (end < bytes.length && bytes[end] !== 32 && lastSpace > start &&
          !/^\d+\.$/u.test(paragraph.slice(start, lastSpace))) end = lastSpace;
      result.push({ text: paragraph.slice(start, end), font, size, height: size + 4 });
      start = end;
      while (bytes[start] === 32) start++;
    }
  }
  return result;
}

// Format already checked integer values, preserving all cents and rate digits.
function scaled(integer, places) {
  const digits = String(integer).padStart(places + 1, '0');
  return digits.slice(0, -places) + '.' + digits.slice(-places);
}

function money(cents) {
  return scaled(cents, 2) + ' CAD';
}

function layout(invoice, profile, label) {
  const snapshot = invoice.snapshot;
  const pages = [[]];
  let y = BODY_TOP;

  function block(...groups) {
    const lines = groups.flat();
    const height = lines.reduce((sum, line) => sum + line.height, 0);
    if (height > BODY_TOP - BODY_BOTTOM) throw new OfficialInvoicePdfError('PDF_V3_BLOCK_TOO_TALL', 409);
    if (y - height < BODY_BOTTOM) {
      if (height > CONTINUATION_BODY_TOP - BODY_BOTTOM) {
        throw new OfficialInvoicePdfError('PDF_V3_BLOCK_TOO_TALL', 409);
      }
      pages.push([]);
      y = CONTINUATION_BODY_TOP;
    }
    for (const line of lines) {
      pages.at(-1).push({ ...line, y });
      y -= line.height;
    }
    y -= 5;
  }

  const heading = text => rows(text, 'F2', 12);
  block(
    heading(label.reference + ' ' + invoice.officialInvoiceNumber),
    rows(label.provider + ': ' + invoice.provider, 'F2'),
    rows(label.id + ': ' + invoice.providerInvoiceId, 'F3', 9),
    rows(label.confirmed + ': ' + invoice.providerConfirmedAt),
    rows(label.date + ': ' + snapshot.invoiceDate + '     ' + label.due + ': ' + snapshot.dueDate)
  );

  if (profile) {
    block(
      heading(label.issuer), rows(profile.legalName, 'F2'),
      ...(profile.displayName === profile.legalName ? [] : [rows(profile.displayName)]),
      ...profile.addressLines.map(address => rows(address)),
      rows([profile.city, profile.region, profile.postalCode, profile.countryCode].join(' ')),
      ...[profile.contactEmail, profile.contactPhone].filter(Boolean).map(value => rows(value)),
      ...profile.taxRegistrations.map(r => rows(r.scheme + ': ' + r.registrationNumber, 'F3', 9)),
      rows(label.profile + ' v' + profile.version + '   SHA-256: ' + profile.profileHash, 'F3', 8)
    );
  }

  const customer = snapshot.customer;
  block(heading(label.customer), rows(customer.name), rows(customer.email),
    customer.address ? rows(customer.address) : []);

  const totals = [
    rows(label.subtotal + ': ' + money(snapshot.subtotalCents), 'F3'),
    ...snapshot.taxes.map(tax => rows(tax.label + ' (' + tax.code + ') ' +
      scaled(tax.rateMilliPercent, 3) + '%: ' + money(tax.amountCents), 'F3', 9)),
    rows(label.taxes + ': ' + money(snapshot.taxTotalCents), 'F3'),
    heading(label.total + ': ' + money(snapshot.totalCents))
  ];

  snapshot.lines.forEach((line, index) => {
    const discount = line.discountCents ? ' - ' + label.discount + ' ' + money(line.discountCents) : '';
    block(
      index === 0 ? heading(label.items) : [],
      rows((index + 1) + '. ' + line.description, 'F2'),
      rows(line.quantity + ' x ' + money(line.unitPriceCents) + discount + ' = ' +
        money(line.lineTotalCents), 'F3', 9),
      ...(index === snapshot.lines.length - 1 ? totals : [])
    );
  });

  if (snapshot.notes) block(heading(label.notes), rows(snapshot.notes));
  return pages;
}

// Hex strings keep all variable text out of PDF instructions.
function pageStream(page, index, count, label, continuationReference) {
  const commands = ['0.024 0.051 0.122 rg 0 757 595 85 re f',
    '0.122 0.545 1 rg 0 754 595 3 re f', 'BT', '1 1 1 rg'];
  function write({ text, font, size, y }) {
    commands.push('/' + font + ' ' + size + ' Tf 1 0 0 1 50 ' + y + ' Tm <' +
      encodePdfWinAnsi(text).toString('hex') + '> Tj');
  }
  write({ text: 'GROUPE TAKATAK', font: 'F2', size: 10, y: 810 });
  write({ text: label.banner, font: 'F2', size: 16, y: 778 });
  commands.push('0.043 0.106 0.239 rg');
  // Every continuation page must identify its own invoice. The measured
  // reference fits in at most two lines in the unused space below the banner,
  // never inside the body or outside the printable margin.
  if (index > 0) {
    continuationReference.forEach((line, i) => {
      write({ text: line.text, font: 'F2', size: 9, y: 744 - 12 * i });
    });
  }
  page.forEach(write);
  commands.push('0.082 0.396 0.847 rg');
  write({ text: label.page + ' ' + (index + 1) + ' / ' + count + '     ' + RENDER_VERSION,
    font: 'F2', size: 9, y: 40 });
  commands.push('ET', '');
  return commands.join('\n');
}

// Dedicated versioned PDF writer; all variable text is escaped as WinAnsi hex.
// No delivery or immutable archive is created by this pure function.
function writePdfV3(pages, label, language, continuationReference) {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R /Lang (' + language + ') >>',
    '<< /Type /Pages /Count ' + pages.length + ' /Kids [' +
      pages.map((_, index) => (6 + index * 2) + ' 0 R').join(' ') + '] >>',
    ...['Helvetica', 'Helvetica-Bold', 'Courier'].map(font =>
      '<< /Type /Font /Subtype /Type1 /BaseFont /' + font + ' /Encoding /WinAnsiEncoding >>'),
  ];
  pages.forEach((page, index) => {
    const stream = pageStream(page, index, pages.length, label, continuationReference);
    objects.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] ' +
      '/Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R >> >> /Contents ' +
      (7 + index * 2) + ' 0 R >>');
    objects.push('<< /Length ' + stream.length + ' >>\nstream\n' + stream + 'endstream');
  });

  let pdf = '%PDF-1.4\n';
  const count = objects.length + 1;
  let xref = 'xref\n0 ' + count + '\n0000000000 65535 f \n';
  objects.forEach((object, i) => {
    xref += String(pdf.length).padStart(10, '0') + ' 00000 n \n';
    pdf += (i + 1) + ' 0 obj\n' + object + '\nendobj\n';
  });
  return Buffer.from(pdf + xref + 'trailer\n<< /Size ' + count +
    ' /Root 1 0 R >>\nstartxref\n' + pdf.length + '\n%%EOF\n', 'ascii');
}

function renderIssuedInvoicePdfV3({ invoice, language, issuerProfile } = {}) {
  if (typeof language !== 'string' || !Object.hasOwn(LABELS, language)) {
    throw new OfficialInvoicePdfError('PDF_V3_LANGUAGE_REQUIRED', 409);
  }
  // Require an immutable, internally consistent issued snapshot and a VERIFIED
  // issuer identity. No production storage, recipient or payment may be inferred.
  const snapshot = validateIssuedInvoice(invoice);
  const profile = validateIssuerProfile(issuerProfile);
  // VERIFIED is a workflow status, not proof that the passed profile fields
  // still correspond to the canonical issuer identity. Fail closed before PDF
  // generation on stale or tampered identity/tax-registration fields.
  // The authorized archive store must additionally verify tenant/binding.
  if (computeIssuerProfileHash(profile) !== profile.profileHash) {
    throw new OfficialInvoicePdfError('PDF_V3_ISSUER_PROFILE_HASH_MISMATCH', 409);
  }
  const label = LABELS[language];
  const pages = layout({ ...invoice, snapshot }, profile, label);
  // Avoid losing the identifying reference on pages 2+ of a long invoice.
  // If the reference cannot fit in the reserved two-line header, reject the
  // candidate rather than truncating or letting it overlap the first item.
  const continuationReference = pages.length > 1
    ? rows(label.reference + ': ' + invoice.officialInvoiceNumber, 'F2', 9)
    : [];
  if (continuationReference.length > 2) {
    throw new OfficialInvoicePdfError('PDF_V3_CONTINUATION_REF_TOO_LONG', 409);
  }
  const bytes = writePdfV3(pages, label, language, continuationReference);
  if (bytes.length > 2_097_152) {
    throw new OfficialInvoicePdfError('PDF_V3_TOO_LARGE', 409);
  }
  if (bytes.subarray(0, 8).toString('ascii') !== '%PDF-1.4' ||
      !bytes.subarray(-32).toString('ascii').includes('%%EOF')) {
    throw new OfficialInvoicePdfError('PDF_V3_RENDER_FAILED', 500);
  }
  // Returning the version with the bytes forces future archiving code to opt in
  // explicitly rather than silently replacing v1/v2 or changing their hashes.
  return Object.freeze({ renderVersion: RENDER_VERSION, bytes });
}

module.exports = { renderIssuedInvoicePdfV3, PDF_V3_RENDER_VERSION: RENDER_VERSION };
