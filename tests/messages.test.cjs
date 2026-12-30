'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createHandler: createMessageHandler, PREFIX } = require('../lib/messages.cjs');
const createHandler = (store, env) => createMessageHandler(store, env, async () => {});
const env = { BLOB_READ_WRITE_TOKEN: 'test-secret-not-a-real-token' };
function storage() {
  const files = new Map();
  return {
    files,
    async put(path, text, options) {
      assert.equal(options.access, 'private');
      assert.equal(options.allowOverwrite, false);
      if (files.has(path)) throw new Error('Already exists');
      files.set(path, text);
    },
    async get(path) { return files.has(path) ? { statusCode: 200, stream: new Response(files.get(path)).body } : null; },
    async del(path) { files.delete(path); },
    async list({ prefix, limit, cursor }) {
      const paths = [...files.keys()].filter(x => x.startsWith(prefix)).sort();
      const start = Number(cursor || 0);
      return { blobs: paths.slice(start, start + limit).map(pathname => ({ pathname })), hasMore: paths.length > start + limit, cursor: String(start + limit) };
    }
  };
}
function request(overrides = {}) {
  return { method: 'POST', headers: { 'content-type': 'application/json', host: 'www.rctableracingcar.fr', origin: 'https://www.rctableracingcar.fr', 'x-vercel-forwarded-for': '203.0.113.1' },
    body: { pseudo: 'Pilote', type: 'Une question', message: 'Comment fabriquer un circuit ?', consent: true }, ...overrides };
}
async function call(handler, req) {
  const res = { headers: {}, setHeader(k,v) { this.headers[k] = v; }, status(n) { this.code = n; return this; }, json(data) { this.data = data; return this; } };
  await handler(req, res);
  return res;
}
test('enregistrement privé puis lecture publique immédiate, sans fuite de jeton ou adresse réseau', async () => {
  const store = storage(); const handler = createHandler(store, env);
  const post = await call(handler, request()); assert.equal(post.code, 201);
  const get = await call(handler, request({ method: 'GET' }));
  assert.equal(get.code, 200); assert.equal(get.data.messages[0].id, post.data.message.id);
  assert.equal(get.data.messages[0].pseudo, 'Pilote');
  assert.ok(!JSON.stringify(get.data).includes('203.0.113.1'));
  assert.ok(!JSON.stringify(get.data).includes(env.BLOB_READ_WRITE_TOKEN));
  assert.equal([...store.files.keys()].filter(k=>k.startsWith(PREFIX)).length, 1);
});
test('limite les envois répétés sur la même adresse', async () => {
  const store=storage(); const h=createHandler(store,env);
  assert.equal((await call(h,request())).code,201);
  const repeat=await call(h,request()); assert.equal(repeat.code,429);assert.equal(repeat.headers['Retry-After'],'300');
});
test('deux envois concurrents ne se remplacent pas', async () => {
  const store=storage();const h=createHandler(store,env);
  const a=request();const b=request();b.headers={...b.headers,'x-vercel-forwarded-for':'203.0.113.2'};
  const results=await Promise.all([call(h,a),call(h,b)]);
  assert.deepEqual(results.map(x=>x.code),[201,201]);
  assert.equal((await call(h,request({method:'GET'}))).data.messages.length,2);
});
test('refuse les entrées invalides et le piège à robots sans écrire', async () => {
  const store=storage();const h=createHandler(store,env);
  for(const patch of [{pseudo:' '},{message:'court'},{message:'a'.repeat(1501)},{consent:false},{website:'spam'},{type:'publicité'}]){
    const req=request();req.body={...req.body,...patch};assert.equal((await call(h,req)).code,400);
  }
  assert.equal(store.files.size,0);
});
test('refuse les origines étrangères, les formulaires non JSON et les gros corps', async () => {
  const h=createHandler(storage(),env);let req=request();req.headers={...req.headers,origin:'https://autre.example'};assert.equal((await call(h,req)).code,403);
  req=request();req.headers['content-type']='text/plain';assert.equal((await call(h,req)).code,415);
  req=request();req.headers['content-length']='20000';assert.equal((await call(h,req)).code,413);
  assert.equal((await call(h,request({body:'{'}))).code,400);
});
test('stockage absent : indique une indisponibilité, sans faux succès', async () => {
  const h=createHandler(storage(),{});assert.equal((await call(h,request())).code,503);
  assert.equal((await call(h,request({method:'GET'}))).code,503);
});
test('un échec d’écriture libère la limite et conserve la possibilité de réessayer', async () => {
  const store=storage();const put=store.put;store.put=async(path,...args)=>{if(path.startsWith(PREFIX))throw new Error('Storage unavailable');return put(path,...args)};
  assert.equal((await call(createHandler(store,env),request())).code,503);
  assert.equal(store.files.size,0);
});
test('pagination : 30 messages par lot, aucun objet interne dans le mur', async () => {
  const store=storage();for(let i=0;i<31;i++)store.files.set(PREFIX+String(i).padStart(3,'0')+'.json',JSON.stringify({id:String(i),pseudo:'Pilote',message:'Un message de test',type:'Un avis',createdAt:'2026-11-30T12:00:00Z'}));
  store.files.set('messages/rate/private.json','{}');const h=createHandler(store,env);
  const first=await call(h,request({method:'GET'}));assert.equal(first.data.messages.length,30);
  const second=await call(h,request({method:'GET',query:{cursor:first.data.cursor}}));assert.equal(second.data.messages.length,1);assert.equal(second.data.cursor,null);
});

test('e-mail facultatif conservé uniquement dans le stockage privé, jamais dans les réponses publiques', async () => {
  const store = storage();
  const handler = createHandler(store, env);
  const req = request();
  req.body.email = '  pilote@example.com  ';
  const post = await call(handler, req);
  assert.equal(post.code, 201);
  const path = [...store.files.keys()].find(key => key.startsWith(PREFIX));
  assert.equal(JSON.parse(store.files.get(path)).email, 'pilote@example.com');
  assert.equal(Object.hasOwn(post.data.message, 'email'), false);
  assert.ok(!JSON.stringify(post.data).includes('pilote@example.com'));
  const get = await call(handler, request({ method: 'GET' }));
  assert.equal(get.code, 200);
  assert.equal(get.data.messages[0].id, post.data.message.id);
  assert.equal(Object.hasOwn(get.data.messages[0], 'email'), false);
  assert.ok(!JSON.stringify(get.data).includes('pilote@example.com'));
});
test('les messages sans e-mail restent acceptés', async () => {
  for (const email of [undefined, '', '   ']) {
    const store = storage();
    const req = request();
    if (email !== undefined) req.body.email = email;
    assert.equal((await call(createHandler(store, env), req)).code, 201);
    const path = [...store.files.keys()].find(key => key.startsWith(PREFIX));
    assert.equal(Object.hasOwn(JSON.parse(store.files.get(path)), 'email'), false);
  }
});
test('refuse les e-mails invalides avant toute écriture', async () => {
  const store = storage();
  const handler = createHandler(store, env);
  for (const email of ['invalide', 'pilote@', 'pilote @example.com', 'pilote@example.com\r\nBcc: spam@example.com', 'a'.repeat(250) + '@ex.fr', 12, {}, null]) {
    const req = request();
    req.body.email = email;
    const result = await call(handler, req);
    assert.equal(result.code, 400);
    assert.ok(!JSON.stringify(result.data).includes(String(email)));
  }
  assert.equal(store.files.size, 0);
});
