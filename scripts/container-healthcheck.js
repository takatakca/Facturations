'use strict';

// Keep the request on loopback. Host and X-Forwarded-Proto must match the
// production edge guard, even though this request never leaves the container.
const http = require('node:http');
const MAX_BODY = 8192;
const port = Number(process.env.PORT || 3000);
let host = `127.0.0.1:${port}`;
try {
  if (process.env.FACTURATIONS_PUBLIC_ORIGIN) host = new URL(process.env.FACTURATIONS_PUBLIC_ORIGIN).host;
} catch {
  process.exit(1);
}

function fail() {
  process.exit(1);
}

// Docker allows five seconds. Bound the entire operation, even if the server
// keeps sending partial data. Only a complete, positive /ready response passes.
setTimeout(fail, 4000);
const request = http.request({
  host: '127.0.0.1',
  port,
  path: '/ready',
  method: 'GET',
  headers: { Host: host, 'X-Forwarded-Proto': 'https' },
}, (response) => {
  if (response.statusCode !== 200) return fail();
  const chunks = [];
  let size = 0;
  response.on('aborted', fail);
  response.on('error', fail);
  response.on('data', chunk => {
    size += chunk.length;
    if (size > MAX_BODY) return fail();
    chunks.push(chunk);
  });
  response.on('end', () => {
    if (!response.complete) return fail();
    try {
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      if (body?.ok === true && body.service === 'takatak-wave') process.exit(0);
    } catch {
      // Never print the response or parser diagnostics.
    }
    fail();
  });
});
request.on('error', fail);
request.end();
