import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { createEnterpriseServer } from '../../apps/enterprise-server/server.js';
import { AuditLog } from '../../apps/enterprise-server/audit.js';

const payload = text => Buffer.from(text).toString('base64');

async function fixture(t) {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'od-state-test-'));
  const dir = path.join(base, 'data');
  const open = dataDir => createEnterpriseServer({ host: '127.0.0.1', port: 0, dataDir });
  let service = await open(dir);
  t.after(async () => {
    await service.close();
    await fs.rm(base, { recursive: true, force: true });
  });
  let token;
  const request = (route, body) => fetch('http://127.0.0.1:' + service.port + '/api/v1/' + route, {
    headers: token ? { Authorization: 'Bearer ' + token } : {},
    method: body === undefined ? 'GET' : 'POST',
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const account = { email: 'example@domain.test', password: crypto.randomUUID() };
  const register = await request('auth/register', account);
  assert.equal(register.status, 200);
  token = (await register.json()).token;
  const push = (data = {}) => request('sync/push', {docId:'sheet', contentBase64:payload('v1'), ...data});
  return { request, dir, account, push, restart: async () => {
    await service.close();
    const restored = path.join(base, 'restored');
    await fs.rename(dir, restored);
    service = await open(restored);
  }};
}

test('parallel document saves accept just one writer for a revision and report conflicts', async t => {
  const { request, push } = await fixture(t);
  assert.equal((await push()).status, 200);
  const values = ['alpha','beta','gamma','delta'].map(payload);
  const results = await Promise.all(values.map(contentBase64 => push({baseVersion:1, contentBase64})));
  const codes = results.map(r => r.status);
  assert.deepEqual([...codes].sort(), [200,409,409,409]);
  const current = await request('sync/resolve',{docId:'sheet', strategy:'keep_server'});
  assert.equal((await current.json()).contentBase64, values[codes.indexOf(200)]);
  const history = await (await request('sync/history/sheet')).json();
  assert.deepEqual(history.history.map(v => v.version), [2,1]);
  assert.equal((await (await request('audit/verify')).json()).valid, true);
});

test('invalid sync inputs and unknown resolution strategies cannot create revisions', async t => {
  const { request, push } = await fixture(t);
  assert.equal((await push()).status, 200);
  for (const data of [{contentBase64:'bad encoding'}, {contentBase64:''}, {docId:'sheet name'}, {baseVersion:1.5}]) {
    assert.equal((await push(data)).status, 400);
  }
  for (const data of [{strategy:'unknown'}, {strategy:'keep_mine'}, {strategy:'branch_copy',contentBase64:'?'}]) {
    assert.equal((await request('sync/resolve', {docId:'sheet', ...data})).status,400);
  }
  assert.equal((await request('sync/push', null)).status,400);
  assert.equal((await (await request('sync/history/sheet')).json()).version,1);
});

test('unreadable or incomplete state is never treated as fresh registration', async t => {
  const { request, account, dir } = await fixture(t);
  const state = path.join(dir,'state.json');
  for (const data of ['{','{}','{"users":[],"docs":{},"idp":{}}']) {
    await fs.writeFile(state,data);
    assert.equal((await request('auth/register', account)).status,500);
    assert.equal(await fs.readFile(state,'utf8'),data);
  }
});

test('version bytes survive a restore to a different directory', async t => {
  const { request, push, restart } = await fixture(t);
  assert.equal((await push()).status,200);
  await restart();
  const saved = await request('sync/resolve',{docId:'sheet',strategy:'keep_server'});
  assert.equal(saved.status,200);
  assert.equal((await saved.json()).contentBase64,payload('v1'));
});

test('sync does not return silently corrupted bytes', async t => {
  const { request, push, dir } = await fixture(t);
  assert.equal((await push()).status,200);
  await fs.writeFile(path.join(dir,'documents','sheet_v1.bin'),'xx');
  const saved = await request('sync/resolve',{docId:'sheet',strategy:'keep_server'});
  assert.equal(saved.status,500);
  assert.equal((await saved.json()).contentBase64, undefined);
});

test('parallel audit appends preserve the complete ordered log', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'od-audit-log-'));
  t.after(() => fs.rm(dir, {recursive:true,force:true}));
  const log = new AuditLog(path.join(dir,'audit.jsonl'));
  await Promise.all(Array.from({length:12}, (_,i) => log.append({action:String(i)})));
  const check = await log.verifyChain();
  assert.equal(check.valid,true);
  assert.equal(check.entries,12);
});
