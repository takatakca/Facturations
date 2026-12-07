'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID, createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const { execFileSync, spawnSync } = require('node:child_process');
const { once } = require('node:events');
const { Pool } = require('pg');
const { SMTPServer } = require('smtp-server');
const { createStaffAuthStore } = require('../src/staff-auth-store');
const { createStaffInvitationStore } = require('../src/staff-invitation-store');
const { createDraftStore } = require('../src/draft-store');
const { createDraftApprovalStore } = require('../src/draft-approval-store');
const { createIssuerProfileStore } = require('../src/issuer-profile-store');
const { createIssuanceAuthorizationStore } = require('../src/issuance-authorization-store');
const { createDeliveryAuthorizationStore } = require('../src/delivery-authorization-store');
const { createDeliveryAttemptStore } = require('../src/delivery-attempt-store');
const { createSmtpTransport, createSmtpDelivery, smtpSettings, SMTP_CONFIRMATION } = require('../src/smtp-delivery');
const { attachBrowserIssuanceAuthorization } = require('../src/browser-owner-issuance-authorization');

test('SMTP is optional and requires an authenticated TLS relay and single sender', () => {
  assert.equal(smtpSettings({}), null);
  assert.throws(() => smtpSettings({ FACTURATIONS_SMTP_HOST: 'example.test' }));
  const env = { FACTURATIONS_SMTP_HOST: 'example.test', FACTURATIONS_SMTP_USER: 'test',
    FACTURATIONS_SMTP_PASSWORD: 'fixture', FACTURATIONS_SMTP_FROM: 'owner@example.test' };
  assert.equal(smtpSettings(env).port, 465);
  assert.throws(() => smtpSettings({ ...env, FACTURATIONS_SMTP_FROM: 'a@example.test,b@example.test' }));
});

test('SMTP port 587 uses STARTTLS and other ports keep implicit TLS', () => {
  const base = { host: 'smtp.gmail.com', user: 'test', pass: 'x' };
  const starttls = createSmtpTransport({ ...base, port: 587 });
  assert.equal(starttls.options.secure, false);
  assert.equal(starttls.options.requireTLS, true);
  const implicit = createSmtpTransport({ ...base, port: 465 });
  assert.equal(implicit.options.secure, true);
  assert.equal(implicit.options.requireTLS, undefined);
});

test('owner sends one archived PDF through authenticated loopback SMTP and verifies the received MIME attachment',
  { skip: !process.env.FACTURATIONS_TEST_DATABASE_URL }, async t => {
    const db = new URL(process.env.FACTURATIONS_TEST_DATABASE_URL);
    assert.ok(['localhost','127.0.0.1'].includes(db.hostname));
    assert.equal(db.pathname, '/facturations_test');
    assert.equal(process.env.FACTURATIONS_DATABASE_URL, undefined);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'facturations-smtp-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const crt = path.join(dir, 'relay.pem'), key = path.join(dir, 'relay.key');
    execFileSync('openssl', ['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=localhost',
      '-addext','subjectAltName=IP:127.0.0.1','-keyout',key,'-out',crt], { stdio: 'ignore' });
    const mailbox = [];
    let refuse = 0;
    const smtp = new SMTPServer({
      secure: true, key: fs.readFileSync(key), cert: fs.readFileSync(crt), disableReverseLookup: true,
      onAuth(auth, session, done) {
        if (!session.secure || auth.username !== 'fixture' || auth.password !== 'fixture-only') return done(new Error('denied'));
        done(null, { user: 'fixture' });
      },
      onRcptTo(address, _session, done) {
        if (address.address !== 'client@example.test' || refuse) return done(Object.assign(new Error('refused'), { responseCode: refuse || 550 }));
        done();
      },
      onData(stream, session, done) {
        const chunks = [];
        stream.on('data', chunk => chunks.push(chunk));
        stream.on('error', done);
        stream.on('end', () => {
          const file = path.join(dir, mailbox.length + '.eml');
          fs.writeFileSync(file, Buffer.concat(chunks));
          mailbox.push({ file, envelope: session.envelope.rcptTo.map(address => address.address) });
          done(null, 'stored in loopback mailbox');
        });
      },
    });
    await new Promise(resolve => smtp.listen(0, '127.0.0.1', resolve));
    t.after(() => new Promise(resolve => smtp.close(resolve)));
    const settings = { host: '127.0.0.1', port: smtp.server.address().port, from: 'invoices@example.test',
      user: 'fixture', pass: 'fixture-only' };
    const transport = createSmtpTransport(settings, fs.readFileSync(crt));
    const pool = new Pool({ connectionString: db.toString() });
    t.after(() => pool.end());
    const scope = { pool, businessId: randomUUID() };
    const auth = createStaffAuthStore(scope), invites = createStaffInvitationStore(scope);
    const drafts = createDraftStore(scope), approvals = createDraftApprovalStore(scope);
    const issues = createIssuanceAuthorizationStore(scope), profiles = createIssuerProfileStore(scope);
    const owner = await auth.createPendingStaff({ email: randomUUID()+'@example.test', password: 'fictional-password-only', role: 'OWNER' });
    const invite = await invites.issueInvitation({ staffId: owner.id });
    await invites.redeemInvitation({ token: invite.token, password: 'fictional-password-only' });
    const session = await auth.authenticate({ email: owner.email, password: 'fictional-password-only' });
    const identity = { sessionToken: session.token, ownerId: owner.id };
    const issuer = await profiles.createVerified({ ...identity, confirmation: 'VERIFY_ISSUER_PROFILE',
      legalName: 'Fictional company', displayName: 'Fictional company', addressLines: ['100 Example'], city: 'Verdun',
      region: 'QC', postalCode: 'H0H 0H0', countryCode: 'CA', contactEmail: null, contactPhone: null,
      taxRegistrations: [], verificationMethod: 'HUMAN_DOCUMENT_REVIEW', verificationReference: 'fictional only' });
    const recipient = 'client@example.test';
    async function invoice() {
      const draft = await drafts.createDraft({ currency: 'CAD', customer: { name: 'Client', email: recipient, address: 'Example' },
        invoiceDate: '2026-12-05', dueDate: '2027-01-05', notes: 'SMTP recette',
        lines: [{ description: 'Service', unitPriceCents: 1200, quantity: 1, taxable: false }], taxes: [] }, 'smtp_' + randomUUID());
      const review = { ...identity, draftId: draft.id, expectedCustomerEmail: recipient, expectedTotalCents: 1200 };
      await approvals.approveDraft({ ...review, confirmation: 'APPROVE_DRAFT_ONLY' });
      await issues.issueNative({ ...review, confirmation: 'ISSUE_NATIVE_INVOICE', provider: 'FACTURATIONS', issuerProfileId: issuer.id });
      const pdf = await issues.getQualifiedPdf({ ...identity, draftId: draft.id });
      return { ...identity, draftId: draft.id, documentId: pdf.id, digest: pdf.contentSha256, recipient, confirmation: SMTP_CONFIRMATION };
    }
    const command = await invoice();
    let loseAcknowledgment = false;
    const delivery = createSmtpDelivery({ ...scope, from: settings.from, transport: {
      async sendMail(message) {
        const result = await transport.sendMail(message);
        if (loseAcknowledgment) throw new Error('simulated lost acknowledgment after relay acceptance');
        return result;
      },
    } });
    const simulation = await createDeliveryAuthorizationStore(scope).authorize({ ...identity, expectedRecipientEmail: recipient,
      qualifiedDocumentId: command.documentId, confirmation: 'AUTHORIZE_QUALIFIED_PDF_DELIVERY' });
    await assert.rejects(createDeliveryAttemptStore({ ...scope, provider: 'SMTP' }).prepare({ authorizationId: simulation.id }), { statusCode: 404 });
    const origin = 'https://billing.example.test';
    const server = http.createServer((_req, res) => { res.writeHead(404); res.end(); });
    attachBrowserIssuanceAuthorization(server, { origin, businessId: scope.businessId, encryptionKeyHex: 'a'.repeat(64),
      staffAuthStore: auth, draftStore: drafts, approvalStore: approvals, authorizationStore: issues, smtpDelivery: delivery });
    server.listen(0, '127.0.0.1'); await once(server, 'listening');
    t.after(() => new Promise(resolve => server.close(resolve)));
    const base = 'http://127.0.0.1:' + server.address().port + '/internal/review/' + command.draftId + '/authorize-issuance';
    const headers = { Cookie: '__Host-facturations-session=' + session.token };
    const get = async suffix => fetch(base + suffix, { headers });
    const page = await (await get('')).text();
    const form = new URLSearchParams();
    for (const match of page.matchAll(/<input type="hidden" name="([^"]+)" value="([^"]+)">/g)) form.set(match[1], match[2]);
    form.set('reviewed','yes');
    assert.equal(form.get('digest'), command.digest);
    assert.equal(form.get('recipient'), recipient);
    const submit = (override = {}, options = {}) => new Promise((resolve, reject) => {
      const body = new URLSearchParams(form);
      for (const [k,v] of Object.entries(override)) body.set(k,v);
      const req = http.request(base + '/smtp', { method: 'POST', agent: false,
        headers: { ...headers, Origin: origin, Host: new URL(origin).host, 'Content-Type': 'application/x-www-form-urlencoded', ...options } },
      res => { res.resume(); resolve(res.statusCode); });
      req.on('error', reject); req.end(body.toString());
    });
    assert.equal((await get('/smtp')).status, 405);
    assert.equal(await submit({}, { Cookie: '' }), 401);
    assert.equal(await submit({}, { Origin: 'https://elsewhere.example.test' }), 403);
    assert.equal(await submit({ csrf: 'x'.repeat(43) }), 403);
    assert.equal(await submit({ reviewed: 'no' }), 422);
    for (const change of [{ recipient: 'wrong@example.test' }, { documentId: randomUUID() },
      { digest: 'a'.repeat(64) }, { confirmation: 'AUTHORIZE_QUALIFIED_PDF_DELIVERY' }]) assert.equal(await submit(change), 409);
    assert.equal(mailbox.length, 0);
    assert.deepEqual(await Promise.all([submit(),submit()]), [303,303]);
    assert.equal(await submit(), 303);
    assert.equal(mailbox.length, 1);
    assert.deepEqual(mailbox[0].envelope, [recipient]);
    const status = await delivery.review(command.draftId);
    assert.equal(status.state, 'CONFIRMED');
    assert.match(await (await get('')).text(), /accepté par le relais SMTP/);
    const file = path.join(dir, 'archive.pdf');
    const downloaded = Buffer.from(await (await get('/pdf')).arrayBuffer());
    fs.writeFileSync(file, downloaded);
    const args = [path.resolve(__dirname,'../scripts/verify-smtp-receipt.py'),'--eml',mailbox[0].file,
      '--archive',file,'--number','FAC-1','--recipient',recipient,'--message-id',status.provider_message_id];
    const proof = JSON.parse(execFileSync('python3', args, { encoding: 'utf8' }));
    assert.deepEqual(proof, { matched: true, bytes: downloaded.length, sha256: command.digest });
    assert.equal(createHash('sha256').update(downloaded).digest('hex'), command.digest);
    t.diagnostic('Loopback SMTP receipt ' + JSON.stringify(proof));
    const exportDir = process.env.FACTURATIONS_SMTP_TEST_RECEIPT_DIR;
    if (exportDir) {
      fs.mkdirSync(exportDir, { mode: 0o700 });
      fs.copyFileSync(file, path.join(exportDir, 'FAC-1.pdf'));
      fs.copyFileSync(mailbox[0].file, path.join(exportDir, 'FAC-1.eml'));
      fs.writeFileSync(path.join(exportDir, 'receipt.json'), JSON.stringify({ ...proof,
        environment: 'SMTP loopback', number: 'FAC-1', recipient, messageId: status.provider_message_id,
        receivedMessagesAfterConcurrentSubmissions: mailbox.length }, null, 2) + '\n');
    }
    const tampered = path.join(dir, 'altered.eml');
    const encodedPrefix = downloaded.toString('base64').slice(0, 20);
    const original = fs.readFileSync(mailbox[0].file, 'utf8');
    assert.ok(original.includes(encodedPrefix));
    fs.writeFileSync(tampered, original.replace(encodedPrefix, 'A' + encodedPrefix.slice(1)));
    const alteredArgs = [...args];
    alteredArgs[2] = tampered;
    assert.match(spawnSync('python3', alteredArgs, { encoding: 'utf8' }).stderr, /PDF_BYTES_MISMATCH/);
    const otherMessage = [...args.slice(0, -1), '<other@example.test>'];
    assert.match(spawnSync('python3', otherMessage, { encoding: 'utf8' }).stderr, /MESSAGE_ID_MISMATCH/);
    for (refuse of [451,550]) {
      const rejected = await invoice();
      assert.equal((await delivery.submit(rejected)).state, 'FAILED');
      assert.equal((await delivery.submit(rejected)).outcomeCode, refuse === 451 ? 'SMTP_TEMPORARY_REJECTION' : 'SMTP_REJECTED');
    }
    assert.equal(mailbox.length, 1);
    refuse = 0; loseAcknowledgment = true;
    const uncertain = await invoice();
    assert.equal((await delivery.submit(uncertain)).state, 'AMBIGUOUS');
    assert.equal((await delivery.submit(uncertain)).state, 'AMBIGUOUS');
    assert.equal(mailbox.length, 2);
    const ambiguous = await delivery.review(uncertain.draftId);
    assert.match(ambiguous.operation_key, /^mail_/);
    await auth.revokeSession(session.token);
    assert.equal(await submit(), 401);
  });
