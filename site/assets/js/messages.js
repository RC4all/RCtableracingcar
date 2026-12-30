/* Public wall: contributions are saved by the Vercel function, never in the browser. */
(function () {
  'use strict';
  var form = document.getElementById('message-form');
  var wall = document.getElementById('published-messages');
  if (!form || !wall) return;
  form.querySelector('button[type="submit"]').disabled = false;
  var status = document.getElementById('message-status');
  var more = document.getElementById('messages-more');
  var cursor = null;
  var ids = new Set();
  var loaded = false;

  function note(text) { status.textContent = text; status.hidden = false; }
  function display(data, prepend) {
    if (ids.has(data.id)) return;
    ids.add(data.id);
    var article = document.createElement('article');
    article.className = 'card';
    article.style.marginBottom = '20px';
    var heading = document.createElement('h3');
    heading.className = 'h3';
    heading.textContent = data.pseudo;
    var meta = document.createElement('p');
    meta.className = 'tiny';
    meta.style.marginBlock = '8px 16px';
    var time = document.createElement('time');
    time.dateTime = data.createdAt;
    time.textContent = new Date(data.createdAt).toLocaleDateString('fr-FR');
    meta.append(document.createTextNode(data.type + ' · '), time);
    var text = document.createElement('p');
    text.style.whiteSpace = 'pre-wrap';
    text.textContent = data.message;
    article.append(heading, meta, text);
    if (prepend) wall.prepend(article); else wall.append(article);
  }
  async function load() {
    more.disabled = true;
    try {
      var response = await fetch('/api/messages' + (cursor ? '?cursor=' + encodeURIComponent(cursor) : ''), { cache: 'no-store' });
      var data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Impossible de charger les messages.');
      if (!loaded) { wall.replaceChildren(); loaded = true; }
      data.messages.forEach(function (item) { display(item, false); });
      cursor = data.cursor;
      if (!ids.size) { var empty = document.createElement('p'); empty.id = 'messages-empty'; empty.textContent = 'Le mur attend ton premier message. Lance la conversation !'; wall.append(empty); }
      more.hidden = !cursor;
    } catch (error) {
      if (!loaded) wall.textContent = 'Les messages sont momentanément indisponibles. Réessaie dans quelques instants.';
      else note('Impossible de charger la suite des messages. Réessaie.');
    } finally { more.disabled = false; }
  }
  more.addEventListener('click', load);
  form.addEventListener('submit', async function (event) {
    event.preventDefault();
    var button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    note('Envoi en cours…');
    try {
      var response = await fetch('/api/messages', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pseudo: form.elements.pseudo.value.trim(), type: form.elements.type.value,
          email: form.elements.email ? form.elements.email.value.trim() : '',
          message: form.elements.message.value.trim(), consent: form.elements.accord.checked, website: form.elements.website.value })
      });
      var data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Envoi impossible. Réessaie plus tard.');
      if (!loaded) { wall.replaceChildren(); loaded = true; }
      var empty = document.getElementById('messages-empty');
      if (empty) empty.remove();
      display(data.message, true);
      form.reset();
      note('Merci ! Ton message est publié.');
    } catch (error) {
      note(error instanceof SyntaxError || error instanceof TypeError ? 'Envoi indisponible. Ton message est conservé dans le formulaire ; réessaie plus tard.' : error.message);
    } finally { button.disabled = false; }
  });
  load();
})();
