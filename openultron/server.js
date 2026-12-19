'use strict';

const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const indexFile = path.join(__dirname, 'public', 'index.html');
const MODEL_CATALOG = Object.freeze([
  { id: 'mistral-5-0-nano', label: 'Mistral 5 Nano', locked: false },
  { id: 'mistral-large-4', label: 'Mistral Large 4', locked: true },
  { id: 'mistral-5-flash', label: 'Mistral 5 Flash', locked: true },
  { id: 'deepseek-v4-1-flash', label: 'DeepSeek V4.1 Flash', locked: true },
  { id: 'glm-5-3', label: 'GLM-5.3', locked: true }
]);
const DEFAULT_MODEL = MODEL_CATALOG[0].id;

function readCpuTimes() {
  const cpus = os.cpus();
  if (!cpus.length) return null;

  const times = { idle: 0, total: 0 };
  for (const cpu of cpus) {
    const value = cpu.times;
    times.idle += value.idle;
    times.total += value.user + value.nice + value.sys + value.idle + value.irq;
  }
  return times;
}

class CpuMonitor {
  constructor(readTimes = readCpuTimes) {
    this.readTimes = readTimes;
    this.previous = null;
    this.latest = null;
    this.timer = null;
    this.waiters = new Set();
  }

  sample() {
    const next = this.readTimes();
    if (!next) return this.latest;
    if (this.previous) {
      const totalDelta = next.total - this.previous.total;
      const idleDelta = next.idle - this.previous.idle;
      if (totalDelta > 0 && idleDelta >= 0 && idleDelta <= totalDelta) {
        this.latest = {
          loadPercent: ((totalDelta - idleDelta) / totalDelta) * 100,
          measuredAt: new Date().toISOString()
        };
      }
    }
    this.previous = next;
    if (this.latest) {
      for (const waiter of this.waiters) {
        clearTimeout(waiter.timer);
        waiter.resolve(this.snapshot());
      }
      this.waiters.clear();
    }
    return this.latest;
  }

  start() {
    if (this.timer) return;
    this.sample();
    this.timer = setInterval(() => this.sample(), 1000);
    this.timer.unref();
  }

  async ready() {
    if (this.latest) return this.snapshot();
    return new Promise((resolve) => {
      const waiter = { resolve, timer: null };
      waiter.timer = setTimeout(() => {
        this.waiters.delete(waiter);
        resolve(this.snapshot());
      }, 2000);
      this.waiters.add(waiter);
      this.sample();
    });
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    for (const waiter of this.waiters) {
      clearTimeout(waiter.timer);
      waiter.resolve(this.snapshot());
    }
    this.waiters.clear();
  }

  snapshot() {
    if (!this.latest) return { loadPercent: null, measuredAt: null };
    return { ...this.latest };
  }
}

function getSystemStats(monitor, lastReplyModel = null) {
  const totalBytes = os.totalmem();
  const freeBytes = os.freemem();
  const usedBytes = Math.max(0, totalBytes - freeBytes);

  return {
    cpu: monitor.snapshot(),
    ram: {
      usedBytes,
      totalBytes,
      freeBytes,
      usedPercent: totalBytes > 0 ? (usedBytes / totalBytes) * 100 : null
    },
    model: lastReplyModel || 'No reply yet',
    uptimeSeconds: process.uptime(),
    timestamp: new Date().toISOString()
  };
}

async function readCommandPayload(req) {
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (Buffer.byteLength(body) > 8192) {
      const error = new Error('Request body is too large');
      error.statusCode = 413;
      throw error;
    }
  }

  let payload;
  try {
    payload = JSON.parse(body);
  } catch {
    const error = new Error('Invalid JSON body');
    error.statusCode = 400;
    throw error;
  }
  if (!payload || typeof payload.text !== 'string' || !payload.text.trim()) {
    const error = new Error('text must be a non-empty string');
    error.statusCode = 400;
    throw error;
  }
  if (payload.text.length > 2000) {
    const error = new Error('text is too long');
    error.statusCode = 413;
    throw error;
  }
  if (payload.model !== undefined && typeof payload.model !== 'string') {
    const error = new Error('model must be a string');
    error.statusCode = 400;
    throw error;
  }
  return {
    text: payload.text,
    model: payload.model === undefined ? DEFAULT_MODEL : payload.model
  };
}

function providerError(message) {
  const error = new Error(message);
  error.statusCode = 502;
  error.publicMessage = message;
  return error;
}

async function callMistral({ apiKey, model, text, fetchImpl }) {
  if (typeof fetchImpl !== 'function') throw providerError('Mistral API client is unavailable');

  let response;
  try {
    response = await fetchImpl('https://api.mistral.ai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model,
        messages: [{ role: 'user', content: text }]
      })
    });
  } catch {
    throw providerError('Mistral API request failed');
  }

  let payload;
  try {
    payload = await response.json();
  } catch {
    throw providerError('Mistral API returned invalid JSON');
  }
  if (!response.ok) {
    throw providerError(`Mistral API request failed (HTTP ${response.status})`);
  }

  const content = payload && payload.choices && payload.choices[0]
    ? payload.choices[0].message && payload.choices[0].message.content
    : null;
  const reply = typeof content === 'string'
    ? content
    : Array.isArray(content)
      ? content.map((part) => typeof part === 'string' ? part : part && part.text ? part.text : '').join('')
      : '';
  if (!reply.trim()) throw providerError('Mistral API returned an empty reply');

  const responseModel = payload.model && typeof payload.model === 'string' ? payload.model : model;
  const actualModel = MODEL_CATALOG.find((item) => item.id === responseModel);
  if (!actualModel || actualModel.locked) {
    throw providerError('Mistral API returned an unexpected model');
  }
  return { reply, model: responseModel };
}

function sendJson(res, statusCode, value, method) {
  const body = JSON.stringify(value);
  res.writeHead(statusCode, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store'
  });
  res.end(method === 'HEAD' ? undefined : body);
}

function sendText(res, statusCode, value, method) {
  res.writeHead(statusCode, {
    'content-type': 'text/plain; charset=utf-8',
    'content-length': Buffer.byteLength(value),
    'cache-control': 'no-store'
  });
  res.end(method === 'HEAD' ? undefined : value);
}

async function handleRequest(req, res, context) {
  const method = req.method || 'GET';
  let pathname;
  try {
    pathname = new URL(req.url, 'http://localhost').pathname;
  } catch {
    sendText(res, 400, 'Bad request\n', method);
    return;
  }

  if (pathname === '/api/command') {
    if (method !== 'POST') {
      sendJson(res, 405, { error: 'Method not allowed' }, method);
      return;
    }
    const { text, model } = await readCommandPayload(req);
    const selectedModel = MODEL_CATALOG.find((item) => item.id === model);
    if (!selectedModel) {
      sendJson(res, 400, { error: 'Unknown model' }, method);
      return;
    }
    if (selectedModel.locked) {
      sendJson(res, 403, { error: `${selectedModel.label} requires a plan upgrade.` }, method);
      return;
    }
    if (!context.apiKey) {
      sendJson(res, 503, { error: 'No assistant backend is configured. Set MISTRAL_API_KEY to enable it.' }, method);
      return;
    }

    try {
      const result = await callMistral({
        apiKey: context.apiKey,
        model: selectedModel.id,
        text,
        fetchImpl: context.fetchImpl
      });
      context.lastReplyModel = result.model;
      sendJson(res, 200, { reply: result.reply, model: result.model }, method);
    } catch (error) {
      const statusCode = Number.isInteger(error.statusCode) ? error.statusCode : 502;
      sendJson(res, statusCode, { error: error.publicMessage || 'Mistral API request failed' }, method);
    }
    return;
  }

  if (pathname === '/api/system' || pathname === '/api/health') {
    if (method !== 'GET' && method !== 'HEAD') {
      sendJson(res, 405, { error: 'Method not allowed' }, method);
      return;
    }
    if (pathname === '/api/health') {
      sendJson(res, 200, { ok: true }, method);
      return;
    }
    await context.monitor.ready();
    sendJson(res, 200, getSystemStats(context.monitor, context.lastReplyModel), method);
    return;
  }

  if (pathname === '/' || pathname === '/index.html') {
    if (method !== 'GET' && method !== 'HEAD') {
      sendText(res, 405, 'Method not allowed\n', method);
      return;
    }
    const body = await fs.promises.readFile(indexFile);
    res.writeHead(200, {
      'content-type': 'text/html; charset=utf-8',
      'content-length': body.length,
      'cache-control': 'no-cache'
    });
    res.end(method === 'HEAD' ? undefined : body);
    return;
  }

  if (pathname.startsWith('/api/')) {
    sendJson(res, 404, { error: 'Not found' }, method);
    return;
  }
  sendText(res, 404, 'Not found\n', method);
}

function createApplication(options = {}) {
  const context = {
    monitor: new CpuMonitor(),
    apiKey: Object.prototype.hasOwnProperty.call(options, 'apiKey')
      ? options.apiKey
      : process.env.MISTRAL_API_KEY || null,
    fetchImpl: Object.prototype.hasOwnProperty.call(options, 'fetchImpl')
      ? options.fetchImpl
      : globalThis.fetch,
    lastReplyModel: null
  };

  context.monitor.start();
  const server = http.createServer((req, res) => {
    handleRequest(req, res, context).catch((error) => {
      if (!res.headersSent) {
        const statusCode = Number.isInteger(error.statusCode) ? error.statusCode : 500;
        const message = statusCode < 500 ? error.message : 'Internal server error';
        sendJson(res, statusCode, { error: message }, req.method);
      } else {
        res.destroy(error);
      }
    });
  });
  server.on('close', () => context.monitor.stop());
  return server;
}

if (require.main === module) {
  const port = Number.parseInt(process.env.PORT || '3000', 10);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error('PORT must be an integer between 0 and 65535');
  }
  const server = createApplication();
  server.listen(port, '127.0.0.1', () => {
    const address = server.address();
    console.log(`Open Ultron running at http://127.0.0.1:${address.port}`);
  });
  const shutdown = () => server.close(() => process.exit(0));
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

module.exports = { CpuMonitor, MODEL_CATALOG, createApplication, getSystemStats, readCpuTimes };
