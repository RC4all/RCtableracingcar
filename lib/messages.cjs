'use strict';
const { createHmac, randomUUID } = require('node:crypto');
const { sendMessageNotification } = require('./message-notification.cjs');
const PREFIX = 'messages/published/';
const TYPES = ['Un message', 'Une question', 'Un avis'];
const OPTIONS = { access: 'private', addRandomSuffix: false, allowOverwrite: false, contentType: 'application/json', cacheControlMaxAge: 60 };

// Only these fields may leave the server; email stays in the private Blob.
function publicMessage(data) {
  return { id: data.id, pseudo: data.pseudo, type: data.type, message: data.message, createdAt: data.createdAt };
}

function createHandler(store, env = process.env, notify = sendMessageNotification) {
  return async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const send = (status, data) => res.status(status).json(data);
    if (!['GET', 'POST'].includes(req.method)) {
      res.setHeader('Allow', 'GET, POST');
      return send(405, { error: 'Méthode non autorisée.' });
    }
    if (!env.BLOB_READ_WRITE_TOKEN) return send(503, { error: 'Les messages ne sont pas encore disponibles. Réessaie plus tard.' });
    // Pass the token explicitly: storage access remains exclusively server-side.
    const auth = { token: env.BLOB_READ_WRITE_TOKEN };
    try {
      if (req.method === 'GET') {
        const cursor = req.query?.cursor;
        if (cursor && (typeof cursor !== 'string' || cursor.length > 2048)) return send(400, { error: 'Page invalide.' });
        const page = await store.list({ prefix: PREFIX, limit: 30, cursor: cursor || undefined, ...auth });
        const messages = await Promise.all(page.blobs.map(async blob => {
          const result = await store.get(blob.pathname, { access: 'private', useCache: false, ...auth });
          if (!result || result.statusCode !== 200) return null;
          const data = await new Response(result.stream).json();
          return publicMessage(data);
        }));
        res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=15');
        return send(200, { messages: messages.filter(Boolean), cursor: page.hasMore ? page.cursor : null });
      }
      if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || '')) return send(415, { error: 'Format de message invalide.' });
      const origin = req.headers.origin;
      if (origin && origin !== 'https://' + req.headers.host && origin !== 'http://' + req.headers.host) return send(403, { error: 'Origine non autorisée.' });
      if (Number(req.headers['content-length'] || 0) > 12000) return send(413, { error: 'Message trop long.' });
      let body = req.body;
      if (typeof body === 'string') {
        try { body = JSON.parse(body); } catch { return send(400, { error: 'Message invalide.' }); }
      }
      if (!body || typeof body !== 'object' || Array.isArray(body)) return send(400, { error: 'Message invalide.' });
      if (Buffer.byteLength(JSON.stringify(body)) > 12000) return send(413, { error: 'Message trop long.' });
      const pseudo = typeof body.pseudo === 'string' ? body.pseudo.trim() : '';
      const message = typeof body.message === 'string' ? body.message.trim() : '';
      if (body.email !== undefined && typeof body.email !== 'string') return send(400, { error: 'Adresse e-mail invalide.' });
      const email = (body.email || '').trim();
      if (email && (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
        return send(400, { error: 'Vérifie ton adresse e-mail ou laisse ce champ vide.' });
      }
      if (body.website) return send(400, { error: 'Envoi refusé.' });
      if (pseudo.length < 2 || pseudo.length > 40 || message.length < 10 || message.length > 1500 || !TYPES.includes(body.type) || body.consent !== true) {
        return send(400, { error: 'Vérifie ton pseudo, ton message et ton accord de publication.' });
      }
      // Vercel overwrites x-vercel-forwarded-for. Never trust a client-supplied x-forwarded-for.
      const ip = req.headers['x-vercel-forwarded-for'] || req.socket?.remoteAddress;
      if (!ip) return send(503, { error: 'Envoi indisponible. Réessaie plus tard.' });
      const digest = createHmac('sha256', env.BLOB_READ_WRITE_TOKEN).update(String(ip)).digest('hex');
      const slot = Math.floor(Date.now() / 300000);
      const ratePath = `messages/rate/${digest}-${slot}.json`;
      try {
        await store.put(ratePath, '{}', { ...OPTIONS, ...auth, ttlDays: 1 });
      } catch (error) {
        // Distinguish an occupied slot from a storage outage without relying on SDK error strings.
        const existing = await store.get(ratePath, { access: 'private', useCache: false, ...auth });
        if (existing) {
          if (existing.stream) await existing.stream.cancel();
          res.setHeader('Retry-After', '300');
          return send(429, { error: 'Merci de patienter cinq minutes avant de laisser un autre message.' });
        }
        throw error;
      }
      const now = Date.now();
      const data = { id: randomUUID(), pseudo, type: body.type, message, createdAt: new Date(now).toISOString() };
      if (email) data.email = email;
      // Reverse timestamp orders newest messages first in Blob's pathname listing.
      const path = `${PREFIX}${String(9999999999999 - now).padStart(13, '0')}-${data.id}.json`;
      try {
        await store.put(path, JSON.stringify(data), { ...OPTIONS, ...auth });
      } catch (error) {
        await store.del(ratePath, auth).catch(() => {});
        throw error;
      }
      // Await the alert before Vercel ends the invocation. Publication stays successful
      // if mail fails, so a visitor is never encouraged to post the same message twice.
      try {
        await notify(data, env);
      } catch (error) {
        const code = error.name === 'NotificationError' ? error.code : 'MAIL_FAILED';
        console.warn('Messages notification failed:', code, 'message:', data.id);
      }
      return send(201, { message: publicMessage(data) });
    } catch (error) {
      // Do not log message content, IPs, tokens or SDK URLs.
      console.error('Messages storage failure:', error.name);
      return send(503, { error: 'Le service est temporairement indisponible. Ton message n’a pas été confirmé ; réessaie plus tard.' });
    }
  };
}
module.exports = { createHandler, PREFIX };
