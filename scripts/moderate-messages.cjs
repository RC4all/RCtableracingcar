/* Owner-only tool. The token must be supplied through the environment, never a URL. */
'use strict';
const blob = require('@vercel/blob');
const { PREFIX } = require('../lib/messages.cjs');
(async () => {
  if (!process.env.BLOB_READ_WRITE_TOKEN) throw new Error('BLOB_READ_WRITE_TOKEN manquant dans l’environnement.');
  const [command, id] = process.argv.slice(2);
  if (!['list', 'delete'].includes(command) || (command === 'delete' && !/^[a-f0-9-]{36}$/.test(id || ''))) {
    throw new Error('Usage : pnpm messages list | pnpm messages delete UUID');
  }
  const auth = { token: process.env.BLOB_READ_WRITE_TOKEN };
  let cursor;
  do {
    const page = await blob.list({ prefix: PREFIX, limit: 100, cursor, ...auth });
    for (const item of page.blobs) {
      if (command === 'delete') {
        if (item.pathname.endsWith('-' + id + '.json')) {
          await blob.del(item.pathname, auth);
          console.log('Message supprimé.');
          return;
        }
      } else {
        const result = await blob.get(item.pathname, { access: 'private', useCache: false, ...auth });
        if (result?.statusCode === 200) console.log(JSON.stringify(await new Response(result.stream).json()));
      }
    }
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);
  if (command === 'delete') throw new Error('Message introuvable.');
})().catch(error => { console.error(error.message); process.exitCode = 1; });
