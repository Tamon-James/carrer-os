import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

const source = readFileSync(new URL('../public/assets/js/interview.js', import.meta.url), 'utf8');

function element(value = '') {
  return {
    value,
    textContent: '',
    handlers: {},
    addEventListener(name, callback) { this.handlers[name] = callback; },
  };
}

function setup() {
  const title = element('面接');
  const body = element('初期メモ');
  const state = element();
  const saveButton = element();
  const id = element('1');
  const elements = new Map([
    ['[data-draft-title]', title],
    ['[data-draft-body]', body],
    ['[data-save-state]', state],
    ['[data-save-now]', saveButton],
    ['[data-draft-id]', id],
  ]);
  const querySelector = (selector) => {
    if (!elements.has(selector)) elements.set(selector, element());
    return elements.get(selector);
  };
  const root = { querySelector, querySelectorAll: () => [], dataset: { csrf: 'test' } };
  const requests = [];
  const document = {
    querySelector: () => root,
    getElementById: () => ({ querySelector }),
    addEventListener() {},
  };
  runInNewContext(source, {
    document,
    setTimeout() {},
    clearTimeout() {},
    setInterval() {},
    fetch(_url, options) {
      return new Promise((resolve) => {
        requests.push({ payload: JSON.parse(options.body), finish(ok = true) {
          resolve({ ok, json: async () => ({ draft_id: '1', saved_at: '10:30' }) });
        } });
      });
    },
  });
  return { title, body, state, requests, save: () => saveButton.handlers.click() };
}

const flush = () => new Promise((resolve) => setImmediate(resolve));

test('saves newer edits made while the previous request is pending', async () => {
  const { title, body, requests, state, save } = setup();
  body.value = '最初の変更';
  const first = save();
  assert.equal(requests[0].payload.body, '最初の変更');

  body.value = '新しいメモ';
  title.value = '新しい件名';
  const second = save();
  assert.equal(requests.length, 1);

  requests[0].finish();
  await flush();
  assert.equal(requests.length, 2);
  assert.equal(requests[1].payload.body, '新しいメモ');
  assert.equal(requests[1].payload.title, '新しい件名');
  assert.notEqual(state.textContent, '保存済み 10:30');

  requests[1].finish();
  assert.equal(await first, true);
  assert.equal(await second, true);
  assert.equal(state.textContent, '保存済み 10:30');
  assert.equal(await save(), true);
  assert.equal(requests.length, 2);
});

test('failed saves do not mark notes saved and can be retried', async () => {
  const { body, requests, state, save } = setup();
  body.value = 'もう一度保存';
  const first = save();
  requests[0].finish(false);
  assert.equal(await first, false);
  assert.equal(state.textContent, '保存失敗');

  const retry = save();
  assert.equal(requests[1].payload.body, 'もう一度保存');
  requests[1].finish();
  assert.equal(await retry, true);
  assert.equal(state.textContent, '保存済み 10:30');
});
