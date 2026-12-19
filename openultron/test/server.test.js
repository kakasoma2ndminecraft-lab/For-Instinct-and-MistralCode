'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const os = require('node:os');
const { CpuMonitor, createApplication } = require('../server');

function request(server, pathname, method = 'GET', payload = null) {
  return new Promise((resolve, reject) => {
    const req = http.request({
      host: '127.0.0.1',
      port: server.address().port,
      path: pathname,
      method
    }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => resolve({
        status: res.statusCode,
        headers: res.headers,
        body: Buffer.concat(chunks).toString('utf8')
      }));
    });
    req.on('error', reject);
    if (payload === null) {
      req.end();
    } else {
      req.setHeader('content-type', 'application/json');
      req.end(JSON.stringify(payload));
    }
  });
}

async function withServer(run, options = {}) {
  const server = createApplication({
    apiKey: null,
    fetchImpl: async () => {
      throw new Error('Unexpected provider call');
    },
    ...options
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  try {
    return await run(server);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

function providerReply(model = 'mistral-5-0-nano', content = 'Hello from Mistral') {
  return {
    ok: true,
    status: 200,
    json: async () => ({
      model,
      choices: [{ message: { content } }]
    })
  };
}

test('CPU load is calculated from consecutive time samples', () => {
  const samples = [
    { idle: 100, total: 1000 },
    { idle: 150, total: 1100 }
  ];
  const monitor = new CpuMonitor(() => samples.shift() || null);
  monitor.sample();
  assert.equal(monitor.snapshot().loadPercent, null);
  monitor.sample();
  assert.equal(monitor.snapshot().loadPercent, 50);
});

test('system API returns OS metrics and no model before the first reply', async () => {
  await withServer(async (server) => {
    const before = process.uptime();
    const response = await request(server, '/api/system');
    assert.equal(response.status, 200);
    assert.match(response.headers['content-type'], /application\/json/);
    const stats = JSON.parse(response.body);
    assert.equal(stats.model, 'No reply yet');
    assert.equal(stats.ram.totalBytes, os.totalmem());
    assert.ok(stats.ram.usedBytes >= 0);
    assert.ok(stats.ram.usedBytes <= stats.ram.totalBytes);
    assert.ok(stats.uptimeSeconds >= before);
    assert.ok(stats.cpu.loadPercent === null
      || (stats.cpu.loadPercent >= 0 && stats.cpu.loadPercent <= 100));
    assert.ok(!Number.isNaN(Date.parse(stats.timestamp)));
  });
});

test('server serves the HUD with the model selector and live polling', async () => {
  await withServer(async (server) => {
    const response = await request(server, '/');
    assert.equal(response.status, 200);
    assert.match(response.headers['content-type'], /text\/html/);
    assert.match(response.body, /function createOrb\(canvas, opts\)/);
    assert.match(response.body, /fetch\('\/api\/system'/);
    assert.match(response.body, /setInterval\(refreshSystem, 2000\)/);
    assert.match(response.body, /<select id="model-selector"/);
    assert.match(response.body, /value="mistral-5-0-nano" selected/);
    assert.match(response.body, /JSON\.stringify\(\{text, model\}\)/);
    assert.match(response.body, /modelEl\.textContent = result\.model/);
    assert.equal((response.body.match(/<option[^>]*disabled[^>]*>/g) || []).length, 4);
    assert.doesNotMatch(response.body, /55 \+ Math\.random/);
  });
});

test('command API calls Mistral with the selected model and tracks the reply model', async () => {
  let captured;
  await withServer(async (server) => {
    const response = await request(server, '/api/command', 'POST', {
      text: 'Hello',
      model: 'mistral-5-0-nano'
    });
    assert.equal(response.status, 200);
    assert.deepEqual(JSON.parse(response.body), {
      reply: 'Hello from Mistral',
      model: 'mistral-5-0-nano'
    });
    assert.equal(captured.url, 'https://api.mistral.ai/v1/chat/completions');
    assert.equal(captured.options.method, 'POST');
    assert.equal(captured.options.headers.Authorization, 'Bearer test-key');
    assert.deepEqual(JSON.parse(captured.options.body), {
      model: 'mistral-5-0-nano',
      messages: [{ role: 'user', content: 'Hello' }]
    });
    const system = await request(server, '/api/system');
    assert.equal(JSON.parse(system.body).model, 'mistral-5-0-nano');
  }, {
    apiKey: 'test-key',
    fetchImpl: async (url, options) => {
      captured = { url, options };
      return providerReply();
    }
  });
});

test('locked models are rejected without a provider call', async () => {
  let calls = 0;
  await withServer(async (server) => {
    for (const model of ['mistral-large-4', 'mistral-5-flash', 'deepseek-v4-1-flash', 'glm-5-3']) {
      const response = await request(server, '/api/command', 'POST', { text: 'Hello', model });
      assert.equal(response.status, 403);
      assert.match(JSON.parse(response.body).error, /plan upgrade/);
    }
    const unknown = await request(server, '/api/command', 'POST', { text: 'Hello', model: 'unknown' });
    assert.equal(unknown.status, 400);
    assert.equal(calls, 0);
    const system = await request(server, '/api/system');
    assert.equal(JSON.parse(system.body).model, 'No reply yet');
  }, {
    apiKey: 'test-key',
    fetchImpl: async () => {
      calls += 1;
      return providerReply();
    }
  });
});

test('missing MISTRAL_API_KEY returns a plain backend error without a reply', async () => {
  let calls = 0;
  await withServer(async (server) => {
    const response = await request(server, '/api/command', 'POST', {
      text: 'Hello',
      model: 'mistral-5-0-nano'
    });
    assert.equal(response.status, 503);
    assert.match(JSON.parse(response.body).error, /No assistant backend is configured/);
    assert.equal(calls, 0);
  }, {
    apiKey: null,
    fetchImpl: async () => {
      calls += 1;
      return providerReply();
    }
  });
});

test('a locked model in a provider response is never recorded as a reply model', async () => {
  await withServer(async (server) => {
    const response = await request(server, '/api/command', 'POST', {
      text: 'Hello',
      model: 'mistral-5-0-nano'
    });
    assert.equal(response.status, 502);
    const system = await request(server, '/api/system');
    assert.equal(JSON.parse(system.body).model, 'No reply yet');
  }, {
    apiKey: 'test-key',
    fetchImpl: async () => providerReply('mistral-large-4', 'not a usable reply')
  });
});

test('health endpoint and unknown API routes have JSON responses', async () => {
  await withServer(async (server) => {
    const health = await request(server, '/api/health');
    assert.equal(health.status, 200);
    assert.deepEqual(JSON.parse(health.body), { ok: true });
    const missing = await request(server, '/api/missing');
    assert.equal(missing.status, 404);
    assert.deepEqual(JSON.parse(missing.body), { error: 'Not found' });
  });
});
