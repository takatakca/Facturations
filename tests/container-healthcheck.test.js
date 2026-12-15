'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { once } = require('node:events');
const { spawn } = require('node:child_process');
const { createServer } = require('../src/server');

const script = require.resolve('../scripts/container-healthcheck');
const ready = '{"ok":true,"service":"takatak-wave"}';

async function listen(t, server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  return server.address().port;
}

async function probe(port, expected) {
  const child = spawn(process.execPath, [script], {
    env: { PORT: String(port), FACTURATIONS_PUBLIC_ORIGIN: 'https://billing.example.test:8443' },
    timeout: 10000,
  });
  let output = '';
  for (const stream of [child.stdout, child.stderr]) {
    stream.on('data', chunk => { output += chunk; });
  }
  const [code, signal] = await once(child, 'close');
  assert.equal(signal, null);
  assert.equal(output, '');
  assert.equal(code, expected);
}

test('container probe follows the actual readiness result without a database', async t => {
  let available = true;
  const server = createServer({ config: {}, readinessCheck: async () => available });
  const port = await listen(t, server);
  await probe(port, 0);
  available = false;
  await probe(port, 1);
});

test('probe sends GET /ready on loopback with proxy headers and accepts a split response', async t => {
  const port = await listen(t, http.createServer((req, res) => {
    assert.equal(req.method, 'GET');
    assert.equal(req.url, '/ready');
    assert.equal(req.headers.host, 'billing.example.test:8443');
    assert.equal(req.headers['x-forwarded-proto'], 'https');
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.write(ready.slice(0, 8));
    res.end(ready.slice(8, -1) + ',"build":"unknown"}');
  }));
  await probe(port, 0);
});

test('probe rejects bad HTTP status, false readiness, wrong service and oversized JSON', async t => {
  for (const [status, body] of [
    [503, ready], [302, ready], [200, '<html>unavailable</html>'], [200, 'null'],
    [200, '{"ok":false,"service":"takatak-wave"}'], [200, '{"ok":"true","service":"takatak-wave"}'],
    [200, '{"ok":true,"service":"another"}'], [200, ready + ' '.repeat(8192)],
  ]) {
    const port = await listen(t, http.createServer((req, res) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(body);
    }));
    await probe(port, 1);
  }
});

test('complete JSON in a truncated HTTP response is not a successful probe', async t => {
  const port = await listen(t, http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Length': ready.length + 1 });
    res.write(ready, () => res.destroy());
  }));
  await probe(port, 1);
});

test('a stalled response fails within the probe deadline, before the child watchdog', async t => {
  const port = await listen(t, http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.write(ready);
  }));
  await probe(port, 1);
});
