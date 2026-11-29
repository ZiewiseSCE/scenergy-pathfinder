'use strict';
// admin.html (owner, 2026-11-30: "라이센스 발급페이지에서 라이센스 복사할수있게 복사버튼도 만들어줘"): a copy button for the
// newly issued key and for every key of the list; the list names every registered browser of a LIC (up to deviceLimit).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'admin.html'), 'utf8');
const source = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]).find(s => s.includes('createLicense'));
assert.ok(source, 'admin script');
assert.match(html, /<button type="button" class="btn small" id="copyCreated" data-copy-key="" hidden>키 복사<\/button>/);

function element(id) {
  const classes = new Set();
  return { id, innerText: '', innerHTML: '', textContent: '', value: '', hidden: false, dataset: {}, children: [],
    classList: { add: n => classes.add(n), remove: n => classes.delete(n), toggle: (n, on) => (on ? classes.add(n) : classes.delete(n)), contains: n => classes.has(n) },
    appendChild(child) { this.children.push(child); }, closest() { return this; } };
}
function page({ clipboard = true, responses = {} } = {}) {
  const els = {}, listeners = {}, copied = [], timers = [];
  const get = id => (els[id] = els[id] || element(id));
  get('copyCreated').hidden = true; get('days').value = '365'; get('note').value = '고객 A';
  class Element {}
  const document = { getElementById: get, addEventListener: (type, fn) => { listeners[type] = fn; },
    createElement: tag => Object.assign(element(tag), { style: {}, setAttribute() {}, select() {}, remove() {} }),
    body: { appendChild() {} }, execCommand: () => { copied.push('execCommand'); return true; } };
  const context = { document, Element, URLSearchParams, location: { search: '' }, localStorage: { getItem: () => 'session', setItem() {}, removeItem() {} },
    navigator: clipboard ? { clipboard: { writeText: async text => { copied.push(text); } } } : {}, window: { isSecureContext: true },
    setTimeout: (fn, ms) => { timers.push([fn, ms]); }, confirm: () => true, prompt: () => '30', Date, JSON, String, Number, Array, Promise,
    fetch: async (url, init) => { const key = url.replace('https://pathfinder-api.ziewise.com', ''); const data = responses[key] || { ok: false };
      return { ok: data.ok !== false, status: 200, json: async () => data }; } };
  vm.runInNewContext(source, context);
  const click = async button => { button.constructor = Element; Object.setPrototypeOf(button, Element.prototype); await listeners.click({ target: button }); };
  return { context, els, get, copied, timers, click };
}
const settle = async () => { for (let i = 0; i < 8; i++) await new Promise(setImmediate); };

(async () => {
  // issuing a key shows it and arms the copy button beside it
  let p = page({ responses: { '/api/admin/license/create': { ok: true, token: 'LIC-new-key-0001', expires_at: '2027-11-30T00:00:00+00:00' },
    '/api/admin/licenses': { ok: true, items: [] }, '/api/auth/whoami': { ok: true, authenticated: true } } });
  await settle();
  await p.context.createLicense(); await settle();
  assert.equal(p.get('createdBox').innerText, 'LIC-new-key-0001 | expires: 2027-11-30T00:00:00+00:00');
  const copy = p.get('copyCreated');
  assert.equal(copy.hidden, false); assert.equal(copy.dataset.copyKey, 'LIC-new-key-0001');
  await p.click(copy);
  assert.deepEqual(p.copied, ['LIC-new-key-0001'], 'only the key, not the expiry text');
  assert.equal(copy.textContent, '복사됨'); assert.match(p.get('msg').innerHTML, /라이선스 키를 복사했습니다/);
  p.timers.at(-1)[0](); assert.equal(copy.textContent, '키 복사', 'the label comes back');

  // every row of the list has its own copy button; a LIC lists every registered browser, most recent first
  const items = [{ token: 'LIC-a"><b>', expires_at: 'e', created_at: 'c', note: '', deviceLimit: 3, device: { label: 'Windows · Edge' },
    devices: [{ id: '1', label: 'Windows · Edge', registeredAt: 1790000000, lastSeenAt: 1790003600 }, { id: '2', label: 'Windows · Chrome', registeredAt: 1789000000, lastSeenAt: 1789000000 }] },
  { token: 'LIC-unused', expires_at: 'e', created_at: 'c', note: '', deviceLimit: 3, device: null, devices: [] }];
  p = page({ responses: { '/api/admin/licenses': { ok: true, items }, '/api/auth/whoami': { ok: true, authenticated: true } } });
  await settle(); await p.context.refreshList(); await settle();
  const rows = p.get('list').children.map(tr => tr.innerHTML);
  assert.equal(rows.length, 2);
  assert.match(rows[0], /<span class="mono">LIC-a&quot;&gt;&lt;b&gt;<\/span><button type="button" class="btn small" data-copy-key="LIC-a&quot;&gt;&lt;b&gt;">복사<\/button>/, 'the key is escaped');
  assert.match(rows[0], /LIC · 브라우저 최대 3개<ul class="device-list"><li>Windows · Edge<br><small>등록 .*최근 사용 .*<\/small><\/li><li>Windows · Chrome/);
  assert.match(rows[1], /LIC · 브라우저 최대 3개<br>첫 로그인 시 자동 등록/);
  assert.equal(p.context.deviceCell({ device: { label: 'Mac · Safari', registeredAt: 1, lastSeenAt: 2 } }).startsWith('LIC · 브라우저 1개<ul'), true, 'an older server answer still reads');
  const rowButton = Object.assign(element('row'), { textContent: '복사', dataset: { copyKey: 'LIC-unused' } });
  await p.click(rowButton);
  assert.deepEqual(p.copied, ['LIC-unused']);

  // no clipboard API (old browser, blocked): the selection fallback
  p = page({ clipboard: false, responses: { '/api/auth/whoami': { ok: true, authenticated: true } } });
  await settle();
  const fallback = Object.assign(element('row'), { textContent: '복사', dataset: { copyKey: 'LIC-x' } });
  await p.click(fallback);
  assert.deepEqual(p.copied, ['execCommand']); assert.equal(fallback.textContent, '복사됨');
  console.log('PASS admin license copy: the issued key and every listed key copy with one click; every registered browser is listed');
})().catch(error => { console.error(error); process.exit(1); });
