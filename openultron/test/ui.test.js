'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
const script = html.split('<script>')[1].split('</script>')[0];
const start = script.indexOf("const lines = document.getElementById('lines');");
const end = script.indexOf("document.getElementById('send').onclick = submit;", start);
const behaviorScript = script.slice(start, end);

function element() {
  return {
    children: [],
    parentNode: null,
    className: '',
    textContent: '',
    value: '',
    appendChild(child) {
      this.children.push(child);
      child.parentNode = this;
      return child;
    },
    append(...children) {
      for (const child of children) this.appendChild(child);
    },
    remove() {
      if (!this.parentNode) return;
      const index = this.parentNode.children.indexOf(this);
      if (index >= 0) this.parentNode.children.splice(index, 1);
      this.parentNode = null;
    },
    replaceChildren(...children) {
      for (const child of this.children) child.parentNode = null;
      this.children = [];
      for (const child of children) this.appendChild(child);
    }
  };
}

function harness(store = new Map()) {
  const lines = element();
  const hint = element();
  const input = element();
  const modelSelect = element();
  const reset = element();
  const panel = element();
  panel.appendChild(lines);
  lines.appendChild(hint);
  modelSelect.value = 'mistral-5-0-nano';
  const byId = { lines, trhint: hint, cmd: input, 'model-selector': modelSelect, reset };
  const clock = { now: 0 };
  const speedEl = { textContent: 'Not measured' };
  const modelEl = { textContent: 'No reply yet' };
  const localStorage = {
    getItem(key) {
      return store.has(key) ? store.get(key) : null;
    },
    setItem(key, value) {
      store.set(key, String(value));
    },
    removeItem(key) {
      store.delete(key);
    }
  };
  const context = vm.createContext({
    document: {
      getElementById: (id) => byId[id],
      createElement: element
    },
    localStorage,
    performance: { now: () => clock.now },
    fetch: async () => {
      clock.now = 37;
      return {
        ok: true,
        json: async () => {
          clock.now = 100;
          return { reply: 'Reply', model: 'mistral-5-0-nano' };
        }
      };
    },
    modelEl,
    speedEl
  });
  vm.runInContext(behaviorScript, context);
  return { context, lines, hint, input, reset, store, speedEl, modelEl };
}

test('SPEED measures the command fetch round trip in milliseconds', async () => {
  const h = harness();
  assert.equal(h.speedEl.textContent, 'Not measured');
  h.input.value = 'Hello';
  await h.context.submit();
  assert.equal(h.speedEl.textContent, '37 ms');
});

test('transcript lines are saved and restored from localStorage', () => {
  const first = harness();
  first.context.say('YOU', 'Hello');
  first.context.say('ULTRON', 'Hi');
  const second = harness(first.store);
  assert.equal(second.lines.children.length, 2);
  assert.deepEqual(second.lines.children.map((row) => row.children[0].textContent), ['YOU', 'ULTRON']);
  assert.deepEqual(second.lines.children.map((row) => row.children[1].textContent), ['Hello', 'Hi']);
  assert.equal(vm.runInContext('transcript.length', second.context), 2);
});

test('reset clears transcript state and storage without changing mode or orb', () => {
  const h = harness();
  h.context.say('YOU', 'Hello');
  const mode = { state: 'VISION' };
  const orb = { frame: 1 };
  h.context.mode = mode;
  h.context.orb = orb;
  vm.runInContext("document.getElementById('reset').onclick = clearTranscript;", h.context);
  h.reset.onclick();
  assert.equal(h.store.has('openultron.transcript'), false);
  assert.equal(h.lines.children.length, 1);
  assert.equal(h.lines.children[0], h.hint);
  assert.equal(vm.runInContext('transcript.length', h.context), 0);
  assert.equal(h.context.mode, mode);
  assert.equal(h.context.orb, orb);
  assert.match(script, /document\.getElementById\('reset'\)\.onclick = clearTranscript;/);
});
