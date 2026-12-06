const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const express = require('express');
const { safeErrorHandler } = require('../middleware/errorMiddleware');

describe('Safe API Error Handler (BUG-006)', () => {
  let server;
  let baseUrl;

  before(async () => {
    const app = express();
    app.use(express.json());
    app.post('/echo', (req, res) => res.json({ data: req.body }));
    app.get('/boom', () => {
      throw new Error('Database secret connection string leaked');
    });
    app.use(safeErrorHandler);

    await new Promise((resolve) => {
      server = http.createServer(app);
      server.listen(0, '127.0.0.1', () => {
        baseUrl = `http://127.0.0.1:${server.address().port}`;
        resolve();
      });
    });
  });

  after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
  });

  it('returns controlled 400 JSON without stack trace on malformed JSON body', async () => {
    const res = await fetch(`${baseUrl}/echo`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{invalid-json',
    });
    assert.equal(res.status, 400);
    const text = await res.text();
    assert.ok(!text.includes('node_modules'));
    assert.ok(!text.includes('SyntaxError'));
    assert.deepEqual(JSON.parse(text), { error: 'Invalid JSON request payload' });
  });

  it('returns generic 500 JSON without internal error message or stack trace', async () => {
    const res = await fetch(`${baseUrl}/boom`);
    assert.equal(res.status, 500);
    const text = await res.text();
    assert.ok(!text.includes('secret'));
    assert.ok(!text.includes('at '));
    assert.deepEqual(JSON.parse(text), { error: 'Internal server error' });
  });
});
