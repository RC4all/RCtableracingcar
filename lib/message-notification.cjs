'use strict';

// Same recipient as the Contact page. Visitors cannot choose who receives alerts.
const CONTACT_EMAIL = 'c9149t0yz@relay.firefox.com';
const WALL_URL = 'https://www.rctableracingcar.fr/messages.html';

class NotificationError extends Error {
  constructor(code) {
    super(code);
    this.name = 'NotificationError';
    this.code = code;
  }
}

async function sendMessageNotification(message, env = process.env, fetchImpl = globalThis.fetch) {
  if (!env.RESEND_API_KEY || !env.MESSAGES_EMAIL_FROM) throw new NotificationError('MAIL_NOT_CONFIGURED');
  // The sender must be a verified domain address; a visitor's address is only Reply-To.
  const subjectPseudo = message.pseudo.replace(/[\r\n\x00-\x1f\x7f]/g, ' ');
  const payload = {
    from: env.MESSAGES_EMAIL_FROM,
    to: [CONTACT_EMAIL],
    subject: '[RC Table Racing Car] Nouveau message de ' + subjectPseudo,
    text: [
      'Un nouveau message vient d’être publié sur RC Table Racing Car.',
      '',
      'Pseudo : ' + message.pseudo,
      'Type : ' + message.type,
      'Date : ' + message.createdAt,
      'E-mail pour une réponse personnelle : ' + (message.email || 'Non renseigné'),
      '',
      'Message :',
      message.message,
      '',
      'Voir le mur : ' + WALL_URL,
      'Identifiant du message : ' + message.id,
      '',
      message.email ? 'Utilise Répondre pour écrire personnellement au visiteur.' : 'Le visiteur n’a pas indiqué d’adresse pour une réponse personnelle.'
    ].join('\n')
  };
  if (message.email) payload.reply_to = message.email;
  let response;
  try {
    response = await fetchImpl('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + env.RESEND_API_KEY,
        'Content-Type': 'application/json',
        'Idempotency-Key': 'rc-message/' + message.id
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(6000)
    });
  } catch {
    throw new NotificationError('MAIL_NETWORK_ERROR');
  }
  if (!response.ok) {
    // Never log a provider response body: it may contain private addresses or tokens.
    if (response.body) await response.body.cancel();
    throw new NotificationError('MAIL_HTTP_' + response.status);
  }
  let data;
  try { data = await response.json(); } catch { throw new NotificationError('MAIL_INVALID_RESPONSE'); }
  if (!data || typeof data.id !== 'string' || !data.id) throw new NotificationError('MAIL_INVALID_RESPONSE');
  return { id: data.id };
}

module.exports = { sendMessageNotification, CONTACT_EMAIL };
