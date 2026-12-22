'use strict';
// The LIC login names the PC by its hardware profile (owner, 2026-11-30: "인터넷 회선기준으로 좀 그렇지않나? 외부에서
// 사용하는데?"): index.html sends PFDevice.hint() with the key, so a registered PC is known again on any network after its
// browser data was cleared. The profile is the same in Edge and Chrome of one PC and never names the screen or the network.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { webcrypto } = require('node:crypto');

const root = path.join(__dirname, '..');
const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
assert.ok(index.includes("body:JSON.stringify({token,deviceLabel:PFDevice.label(),deviceHint:PFDevice.hint()})"), 'the login sends the PC profile');
assert.match(index, /LIC 하나는 PC 한 대에서 사용합니다\. 한 번 등록한 PC는 사무실·외부 어디서 접속하든 계속 쓸 수 있고/);
assert.doesNotMatch(index, /회선|같은 사무실/, 'the PC, never its network');

const source = fs.readFileSync(path.join(root, 'assets', 'pathfinder', 'device-registration.js'), 'utf8');
function hint(ua, gpu) {
  const gl = { getExtension: () => ({ UNMASKED_RENDERER_WEBGL: 37446 }), RENDERER: 7937, getParameter: key => (key === 37446 ? gpu : '') };
  const context = { URL, Request, Headers, Uint8Array, crypto: webcrypto,
    navigator: { userAgent: ua, maxTouchPoints: 0, hardwareConcurrency: 8, deviceMemory: 16, platform: 'Win32', userAgentData: { platform: 'Windows' } },
    location: { href: 'https://pathfinder.scenergy.co.kr/index.html', origin: 'https://pathfinder.scenergy.co.kr', protocol: 'https:' },
    localStorage: { getItem: () => null, setItem() {} }, fetch: () => Promise.resolve({ ok: true }),
    document: { cookie: '', createElement: () => ({ getContext: kind => (kind === 'webgl' ? gl : null) }) } };
  context.window = context;
  vm.runInNewContext(source, context);
  const locked=context.PFDevice.errorMessage({msg:'device_pc_locked'},403);
  assert.match(locked,/처음 등록한 PC/);
  assert.match(locked,/기기 리셋/);
  assert.doesNotMatch(locked,/시간 뒤|자동으로 등록/);
  assert.match(context.PFDevice.errorMessage({msg:'device_already_registered',retryAfter:7200},403),/2시간 뒤/);
  return context.PFDevice.hint();
}
const gpu = 'ANGLE (Intel, Intel(R) Iris(R) Xe Graphics (0x00009A49) Direct3D11 vs_5_0 ps_5_0, D3D11)';
const chrome = hint('Windows Chrome/200', gpu);
assert.equal(chrome, 'Windows|8|16|0|angle (intel, intel(r) iris(r) xe graphics direct3d11 vs_5_0 ps_5_0, d3d11)');
assert.equal(hint('Windows Chrome/200 Edg/200', gpu), chrome, 'Edge on the same PC');
assert.notEqual(hint('Windows Chrome/200', 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11 vs_5_0 ps_5_0, D3D11)'), chrome, 'another PC');
assert.equal(hint('Windows Chrome/200', ''), '', 'no GPU model: no profile');
console.log('PASS login device hint: the key login names the PC by its hardware profile, the same in Edge and Chrome, never the network');
