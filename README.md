# RC Table Racing Car

Le guide francophone du RC racing sur table à l'échelle 1/76.
Pages statiques, avec une fonction Vercel et un stockage Blob pour le mur de messages.

**En ligne :** https://rctableracingcar.fr
**Dépôt :** `rctableracingcar.git`

---

## Structure du dépôt

```
site/                 ← ce que Vercel publie
  index.html          accueil
  *.html              19 autres pages
  assets/css/         un seul fichier de styles
  assets/js/          animations + outils interactifs + mur de messages
  img/                logo, favicon, schéma de la radio, illustrations
  img/photos/         photos optimisées (WebP + repli JPEG)
  robots.txt · sitemap.xml · llms.txt · manifest.webmanifest

build/                générateur des pages (facultatif pour déployer)
  build.py            assemble en-tête, contenu, pied de page et JSON-LD
  content.py          navigation, fragments partagés, hero animé
  pages1-4.py         contenu éditorial
  images.py           optimisation des photos sources

Images/               photos d'origine, non publiées
vercel.json           configuration du déploiement
```

## Déploiement

Vercel publie le contenu de `site/` — c'est déclaré dans `vercel.json`
(`outputDirectory`). Aucun réglage à faire dans l'interface, aucune étape de
build : chaque `git push` sur `main` déclenche une mise en ligne.

## Régénérer les pages

Nécessaire seulement si on touche aux menus, au pied de page, aux données
structurées ou au contenu éditorial — c'est-à-dire à tout ce qui est partagé
entre plusieurs pages.

```bash
cd build
python3 build.py        # réécrit les 20 pages + sitemap + robots + llms
python3 images.py       # ré-optimise Images/ vers site/img/photos/ (Pillow requis)
```

Pour une correction ponctuelle sur une seule page, éditer directement le
fichier HTML dans `site/` est plus rapide — mais penser à reporter la
modification dans `build/pages*.py`, sinon la prochaine génération l'écrasera.

## Changer de nom de domaine

1. Ajouter le domaine dans Vercel → Settings → Domains, et le passer en
   **domaine principal** (les autres adresses redirigeront vers lui en 308)
2. Modifier `DOMAIN` dans `build/build.py` (ligne 15)
3. `python3 build.py`
4. Commiter et pousser

Cela met à jour d'un coup les URL canoniques, les balises Open Graph,
`sitemap.xml`, `robots.txt`, `llms.txt` et les données structurées.

## Ce qui est en place pour le référencement

- Une URL, un `<title>` et une description rédigés par page
- URL canoniques, `hreflang`, Open Graph et Twitter Card
- 14 types de données structurées Schema.org : `WebSite`, `Organization`,
  `BreadcrumbList`, `FAQPage`, `HowTo`, `Product`, `ItemList`,
  `DefinedTermSet`, `ImageGallery`, `Blog`…
- `sitemap.xml` avec priorités et fréquences, `robots.txt`
- `llms.txt` et blocs de réponse directe pour la citation par les IA
- HTML sémantique, un seul `<h1>` par page, images en chargement différé

## Après la première mise en ligne

- [ ] Déclarer `sitemap.xml` dans la Google Search Console et Bing Webmaster Tools
- [ ] Compléter l'hébergeur dans `site/mentions-legales.html`
- [ ] Vérifier l'adresse de contact dans `site/assets/js/tools.js`
- [ ] Contrôler le rendu des aperçus sociaux (image `og:image` de chaque page)

## Licence et indépendance

Site indépendant. Aucun partenariat, aucune commission, aucun lien commercial
avec Turbo Racing, LDARC ou les revendeurs cités. Les marques et références
sont mentionnées à titre informatif, les prix sont des ordres de grandeur
constatés en 2026.


## Messages des visiteurs

`messages.html` est accessible depuis le menu Communauté. Les visiteurs publient
un pseudo et un texte sans compte ni adresse e-mail. La publication est immédiate.
Les messages sont stockés en JSON dans **Vercel Blob privé** et restent disponibles
après les redéploiements. `api/messages.js` est une fonction Vercel ; les autres
pages restent statiques. Le navigateur n’a jamais accès au jeton du stockage.

### Activation dans Vercel

1. Dans le projet Vercel, ouvrir **Storage**, créer un store **Blob privé** et le
   connecter au projet. Activer la variable de connexion `BLOB_READ_WRITE_TOKEN`
   pour les environnements voulus. Ne jamais mettre ce jeton dans un fichier de
   `site/` ni le publier dans Git.
2. Redéployer le projet. Vercel installe le SDK avec `pnpm install --frozen-lockfile`
   et publie la fonction `/api/messages` avec les pages du dossier `site/`.
3. Vérifier un envoi sur le déploiement : le message apparaît immédiatement et
   reste présent après rechargement. Sans connexion Blob, la page indique que le
   service est indisponible et conserve le texte saisi après un échec.

La fonction valide les longueurs (pseudo 2–40, texte 10–1 500), le consentement,
le type et l’origine. Un champ piège et une limite d’un envoi par tranche de cinq
minutes et par adresse réseau freinent les envois automatisés. L’adresse IP n’est
pas conservée en clair ; les clés de limitation expirent après un jour minimum.
Ce filtrage simple ne remplace pas le pare-feu Vercel en cas d’attaque distribuée.
Le texte est affiché avec `textContent` : aucun HTML fourni par un visiteur
n’est exécuté. Les pages de messages sont chargées par lots de 30.

### Retirer un message

Avec le jeton du stockage chargé dans l’environnement local (par exemple dans
`.env.local`, ignoré par Git), utiliser :

```sh
node --env-file=.env.local scripts/moderate-messages.cjs list
node --env-file=.env.local scripts/moderate-messages.cjs delete UUID_DU_MESSAGE
```

La suppression ne nécessite pas d’interface d’administration publique. Après
suppression, le cache de lecture peut prendre jusqu’à 15 secondes pour expirer.

Tests : `pnpm test`. Ils simulent le stockage sans modifier le store de production.
