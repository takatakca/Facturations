'use strict';

// Render only local, synthetic HTML. No cookies, live accounts, network or database.
const { spawn, spawnSync } = require('node:child_process');
const { existsSync, mkdtempSync, readFileSync, writeFileSync, rmSync } = require('node:fs');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
const { pathToFileURL } = require('node:url');
const { renderAccess, renderDetail, renderList, renderSignedOut } = require('../src/browser-client-portal');
const { renderPage: renderBankPage } = require('../src/browser-bank-import');
const invoice = {
  issuedInvoiceId: '11111111-1111-4111-8111-111111111111',
  qualifiedDocumentId: '22222222-2222-4222-8222-222222222222',
  officialInvoiceNumber: 'FAC-' + '1'.repeat(48),
  invoiceDate: '2026-12-10', dueDate: '2026-12-31', totalCents: 123456789,
  qualifiedDocumentSha256: 'a'.repeat(64),
  payment: {
    paidCents: 0, refundedCents: 0, netPaidCents: 0, balanceCents: 123456789,
    financialState: 'REFUND_EXCEEDS_PAYMENTS', proofScope: 'SYNTHETIC_ONLY', externallyVerified: false,
  },
};
const bankData = {
  transactions: [
    { id: '33333333-3333-4333-8333-333333333333', date: '2026-12-14', description: 'INTERAC REF SYNTHETIC CREDIT', amount_cents: '12500' },
    { id: '44444444-4444-4444-8444-444444444444', date: '2026-12-13', description: 'PAPETERIE SYNTHETIQUE', amount_cents: '-11498' },
  ],
  expenses: [
    { id: '55555555-5555-4555-8555-555555555555', date: '2026-12-13', vendor: 'Papeterie Synthetique', total_cents: '11498' },
  ],
};
const frames = [];
for (const lang of ['fr', 'en', 'es']) {
  const pages = {
    access: renderAccess(lang, 'T'.repeat(43)),
    signedOut: renderSignedOut(lang),
    list: renderList({invoices:[invoice],nextCursor:'eyJwYWdlIjoyfQ'}, lang),
    detail: renderDetail(invoice, lang),
    bank: renderBankPage({ data: bankData, lang, csrf: 'C'.repeat(43),
      importSummary: { accepted: 3, rejected: 1, persisted: 2 }, resultKind: 'IMPORT_CREATED' }),
  };
  for (const [name, html] of Object.entries(pages)) {
    for (const width of [320, 375, 768, 1024]) {
      const src = html.replaceAll('&', '&amp;').replaceAll('"', '&quot;');
      frames.push(`<iframe title="${lang}-${name}-${width}" width="${width}" height="1800" srcdoc="${src}"></iframe>`);
    }
  }
}
const fixture = `<!doctype html><meta charset="utf-8"><body>${frames.join('')}
<script>
addEventListener('load', () => {
  const failures = [];
  for (const frame of document.querySelectorAll('iframe')) {
    const doc = frame.contentDocument;
    const isBank = frame.title.includes('-bank-');
    const expectedNavLinks = isBank ? 3 : 2;
    const overflow = doc.documentElement.scrollWidth > doc.documentElement.clientWidth ||
      [...doc.querySelectorAll('main, article, h1, h2, h3, .number, .metric, .button, button, fieldset, select, textarea')]
        .some(el => el.scrollWidth > el.clientWidth + 1);
    let focusRule = false;
    for (const sheet of [...doc.styleSheets]) {
      try {
        if ([...sheet.cssRules].some(rule => String(rule.selectorText || '').includes(':focus-visible'))) focusRule = true;
      } catch {}
    }
    const focusables = [...doc.querySelectorAll('a[href],button,input:not([type="hidden"]):not([disabled]),select:not([disabled]),textarea:not([disabled]),summary')];
    let focusFailure = focusables.length === 0;
    for (const el of focusables) {
      el.focus();
      if (doc.activeElement !== el) { focusFailure = true; break; }
    }
    const badTabIndex = [...doc.querySelectorAll('[tabindex]')].some(el => Number(el.getAttribute('tabindex')) > 0);
    const bankBoundaryMissing = isBank && (!doc.querySelector('.credit-note') ||
      !doc.querySelector('select[name="expenseDraftId"] option[value=""][selected][disabled]') ||
      !doc.querySelector('fieldset legend'));
    const accessibleInvoiceMissing = frame.title.includes('-list-') &&
      (!doc.querySelector('article[aria-labelledby] h3') ||
       ![...doc.querySelectorAll('a.button')].some(a => /FAC-/.test(a.textContent)));
    if (!doc.querySelector('main h1') || doc.querySelectorAll('nav a').length !== expectedNavLinks ||
        overflow || !focusRule || focusFailure || badTabIndex || bankBoundaryMissing || accessibleInvoiceMissing) {
      failures.push(frame.title);
    }
  }
  document.body.textContent = failures.length ? 'FAIL ' + failures.join(' ') : 'PASS ' + document.querySelectorAll('iframe').length;
});
</script>`;

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}
async function waitForDevToolsPort(profile) {
  const file = join(profile, 'DevToolsActivePort');
  for (let i = 0; i < 200; i++) {
    if (existsSync(file)) {
      const [port] = readFileSync(file, 'utf8').trim().split(/\r?\n/);
      if (/^\d+$/.test(port)) return Number(port);
    }
    await sleep(50);
  }
  throw new Error('Chrome DevTools port did not become available');
}
async function cdpPage(binary, html, label) {
  const dir = mkdtempSync(join(tmpdir(), 'facturations-keyboard-'));
  const profile = join(dir, 'profile');
  const path = join(dir, label + '.html');
  writeFileSync(path, html);
  const child = spawn(binary, [
    '--headless=new','--no-sandbox','--disable-gpu','--disable-dev-shm-usage','--disable-extensions',
    '--disable-background-networking','--no-first-run','--no-default-browser-check',
    '--remote-debugging-port=0','--user-data-dir=' + profile,pathToFileURL(path).href,
  ], { stdio: ['ignore','ignore','ignore'], detached: process.platform !== 'win32' });
  const kill = () => {
    if (!child.pid) return;
    try {
      if (process.platform !== 'win32') process.kill(-child.pid, 'SIGKILL');
      else child.kill('SIGKILL');
    } catch (error) {
      if (error.code !== 'ESRCH') throw error;
    }
  };
  try {
    const port = await waitForDevToolsPort(profile);
    let targets = [];
    for (let i = 0; i < 100; i++) {
      targets = await fetch('http://127.0.0.1:' + port + '/json/list').then(r => r.json());
      if (targets.some(t => t.type === 'page' && t.url.startsWith('file:'))) break;
      await sleep(50);
    }
    const target = targets.find(t => t.type === 'page' && t.url.startsWith('file:'));
    if (!target?.webSocketDebuggerUrl) throw new Error('Chrome page target unavailable for keyboard smoke');
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(new Error('CDP WebSocket timeout')),5000);
      ws.addEventListener('open',()=>{clearTimeout(timer);resolve();},{once:true});
      ws.addEventListener('error',()=>{clearTimeout(timer);reject(new Error('CDP WebSocket error'));},{once:true});
    });
    let next=1;
    const pending=new Map();
    ws.addEventListener('message',event=>{
      const msg=JSON.parse(event.data);
      if (!msg.id || !pending.has(msg.id)) return;
      const {resolve,reject}=pending.get(msg.id); pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message)); else resolve(msg.result||{});
    });
    const send=(method,params={})=>new Promise((resolve,reject)=>{
      const id=next++;pending.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}));
    });
    const evaluate=async expression=>{
      const out=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
      if (out.exceptionDetails) throw new Error('Runtime evaluation failed in keyboard smoke');
      return out.result?.value;
    };
    await send('Page.bringToFront');
    for (let i=0;i<100;i++) {
      if (await evaluate('document.readyState === "complete"')) break;
      await sleep(25);
    }
    const expected=await evaluate(`(() => {
      const nodes=[...document.querySelectorAll('a[href],button,input:not([type="hidden"]):not([disabled]),select:not([disabled]),textarea:not([disabled]),summary')];
      return nodes.filter(el => {
        const s=getComputedStyle(el),r=el.getBoundingClientRect();
        return s.visibility!=='hidden' && s.display!=='none' && r.width>0 && r.height>0;
      }).map((el,index)=>{el.dataset.focusSmoke=String(index);return {index,tag:el.tagName,name:el.getAttribute('name')||'',text:(el.textContent||'').trim().slice(0,80)};});
    })()`);
    if (!Array.isArray(expected) || expected.length < 3) throw new Error(label + ': too few keyboard focus targets');
    await evaluate('document.activeElement && document.activeElement.blur()');
    for (const item of expected) {
      await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Tab',code:'Tab',windowsVirtualKeyCode:9,nativeVirtualKeyCode:9});
      await send('Input.dispatchKeyEvent',{type:'keyUp',key:'Tab',code:'Tab',windowsVirtualKeyCode:9,nativeVirtualKeyCode:9});
      const actual=await evaluate(`(() => {
        const el=document.activeElement;
        const s=getComputedStyle(el);
        return {id:el?.dataset?.focusSmoke ?? null,outlineStyle:s.outlineStyle,outlineWidth:s.outlineWidth};
      })()`);
      if (actual.id !== String(item.index)) throw new Error(label + ': native Tab order mismatch at ' + item.index);
      if (actual.outlineStyle === 'none' || parseFloat(actual.outlineWidth) < 2) {
        throw new Error(label + ': keyboard focus indicator missing at ' + item.index);
      }
    }
    ws.close();
    return expected.length;
  } finally {
    kill();
    if (child.exitCode===null && child.signalCode===null) {
      await Promise.race([
        new Promise(resolve=>child.once('close',resolve)),
        sleep(5000),
      ]);
    }
    rmSync(dir,{recursive:true,force:true,maxRetries:10,retryDelay:100});
  }
}
async function checkKeyboardFocus(binary) {
  const portal=renderList({invoices:[invoice],nextCursor:'eyJwYWdlIjoyfQ'},'fr');
  const bank=renderBankPage({data:bankData,lang:'fr',csrf:'C'.repeat(43),
    importSummary:{accepted:3,rejected:1,persisted:2},resultKind:'IMPORT_CREATED'});
  const portalCount=await cdpPage(binary,portal,'portal-list');
  const bankCount=await cdpPage(binary,bank,'banking');
  console.log('PASS: native Chromium Tab order and visible keyboard focus ('+portalCount+' portal targets, '+bankCount+' banking targets)');
}

function checkPortalLayout(binary) {
  const dir = mkdtempSync(join(tmpdir(), 'facturations-portal-'));
  try {
    const path = join(dir, 'layout.html');
    writeFileSync(path, fixture);
    const args = ['--headless=new', '--disable-gpu', '--disable-dev-shm-usage', '--disable-extensions', '--disable-background-networking', '--no-first-run',
      '--user-data-dir=' + join(dir, 'profile'), '--dump-dom', pathToFileURL(path).href];
    const result = spawnSync(binary, args,
      { encoding: 'utf8', timeout: 30000, maxBuffer: 6 * 1024 * 1024 });
    if (result.error) throw result.error;
    if (result.status !== 0) throw new Error('Chromium failed to render the local portal/banking fixture');
    const summary = result.stdout.match(/<body>([^<]+)<\/body>/)?.[1];
    if (summary !== 'PASS ' + frames.length) throw new Error(summary || 'Incomplete portal/banking layout test');
    console.log('PASS: ' + frames.length + ' portal/banking layouts with DOM-order focus smoke (FR/EN/ES, 320/375/768/1024px)');
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
}

if (require.main === module) checkPortalLayout(process.env.CHROME_BIN || 'chromium');
module.exports = { checkPortalLayout, checkKeyboardFocus };
