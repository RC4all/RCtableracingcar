'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { sendMessageNotification, CONTACT_EMAIL } = require('../lib/message-notification.cjs');
const { createHandler, PREFIX } = require('../lib/messages.cjs');
const env = { RESEND_API_KEY: 'test-key-not-real', MESSAGES_EMAIL_FROM: 'RC Table Racing Car <notifications@rctableracingcar.fr>' };
const message = { id: 'a173254c-a189-4b2b-b09d-bc117c50c093', pseudo: 'Pilote', type: 'Une question', message: 'Comment fabriquer un circuit ?', createdAt: '2026-11-30T12:00:00Z' };

test('envoie une alerte au même destinataire que Contact, avec un expéditeur vérifié et Reply-To privé', async () => {
  const contact = fs.readFileSync(require.resolve('../site/contact.html'), 'utf8');
  assert.ok(contact.includes(CONTACT_EMAIL));
  let captured;
  const result = await sendMessageNotification({ ...message, email: 'pilote@example.com' }, env, async (url, options) => {
    captured = { url, options, body: JSON.parse(options.body) };
    return Response.json({ id: 'provider-mail-id' });
  });
  assert.equal(result.id, 'provider-mail-id');
  assert.equal(captured.url, 'https://api.resend.com/emails');
  assert.equal(captured.options.headers.Authorization, 'Bearer ' + env.RESEND_API_KEY);
  assert.equal(captured.options.headers['Idempotency-Key'], 'rc-message/' + message.id);
  assert.equal(captured.body.from, env.MESSAGES_EMAIL_FROM);
  assert.deepEqual(captured.body.to, [CONTACT_EMAIL]);
  assert.equal(captured.body.reply_to, 'pilote@example.com');
  assert.ok(captured.body.text.includes(message.message));
  assert.ok(captured.body.text.includes('pilote@example.com'));
  assert.ok(captured.body.text.includes('https://www.rctableracingcar.fr/messages.html'));
  assert.equal(Object.hasOwn(captured.body, 'html'), false);
});
test('aucun Reply-To ajouté si le visiteur ne renseigne pas d’e-mail', async () => {
  await sendMessageNotification(message, env, async (url, options) => {
    const body = JSON.parse(options.body);
    assert.equal(Object.hasOwn(body, 'reply_to'), false);
    assert.ok(body.text.includes('Non renseigné'));
    return Response.json({ id: 'ok' });
  });
});
test('sans configuration, aucun appel réseau ni faux succès', async () => {
  let calls = 0;
  for (const config of [{}, { RESEND_API_KEY: 'key' }, { MESSAGES_EMAIL_FROM: env.MESSAGES_EMAIL_FROM }]) {
    await assert.rejects(sendMessageNotification(message, config, async () => { calls++; }), { code: 'MAIL_NOT_CONFIGURED' });
  }
  assert.equal(calls, 0);
});
test('erreurs réseau et fournisseur remontées sans inclure les secrets ni les données privées', async () => {
  await assert.rejects(sendMessageNotification(message, env, async () => { throw Error('private data'); }), { code: 'MAIL_NETWORK_ERROR' });
  await assert.rejects(sendMessageNotification(message, env, async () => new Response('private data', { status: 403 })), { code: 'MAIL_HTTP_403' });
  await assert.rejects(sendMessageNotification(message, env, async () => Response.json({})), { code: 'MAIL_INVALID_RESPONSE' });
});
test('sujet sans retours à la ligne et contenu texte uniquement', async () => {
  await sendMessageNotification({ ...message, pseudo: 'Pilote\r\nBcc: spam', message: '<img src=x onerror=alert(1)>' }, env, async (url, options) => {
    const body = JSON.parse(options.body);
    assert.ok(!/[\r\n]/.test(body.subject));
    assert.equal(Object.hasOwn(body, 'html'), false);
    assert.ok(body.text.includes('<img src=x'));
    return Response.json({ id: 'ok' });
  });
});
function memoryStore() {
  const files = new Map();
  return { files, async put(path, text) { files.set(path, text); }, async del(path) { files.delete(path); } };
}
function request() {
  return { method: 'POST', headers: { 'content-type': 'application/json', host: 'www.rctableracingcar.fr', origin: 'https://www.rctableracingcar.fr', 'x-vercel-forwarded-for': '203.0.113.1' }, body: { pseudo: 'Pilote', type: 'Une question', message: message.message, consent: true, email: 'pilote@example.com' } };
}
async function call(handler) {
  const res = { setHeader() {}, status(code) { this.code = code; return this; }, json(data) { this.data = data; return this; } };
  await handler(request(), res);
  return res;
}
test('l’alerte est attendue après stockage du message ; aucune donnée privée dans la réponse du formulaire', async () => {
  const store = memoryStore();
  let notified = false;
  const handler = createHandler(store, { ...env, BLOB_READ_WRITE_TOKEN: 'test-blob' }, async (data, config) => {
    assert.ok([...store.files.keys()].some(path => path.startsWith(PREFIX)));
    assert.equal(data.email, 'pilote@example.com');
    assert.equal(config.RESEND_API_KEY, env.RESEND_API_KEY);
    await new Promise(resolve => setImmediate(resolve));
    notified = true;
  });
  const res = await call(handler);
  assert.equal(res.code, 201);
  assert.equal(notified, true);
  assert.ok(!JSON.stringify(res.data).includes('pilote@example.com'));
});
test('un échec d’alerte ne supprime pas le message publié et ne pousse pas à le republier', async () => {
  const store = memoryStore();
  const handler = createHandler(store, { BLOB_READ_WRITE_TOKEN: 'test-blob' }, async () => { throw Error('private@example.com'); });
  const res = await call(handler);
  assert.equal(res.code, 201);
  assert.equal([...store.files.keys()].filter(path => path.startsWith(PREFIX)).length, 1);
  assert.ok(!JSON.stringify(res.data).includes('private@example.com'));
});
