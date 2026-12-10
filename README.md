# Hooklip

Studio de clipping en ligne : importer une longue vidéo, repérer ses meilleurs moments, en tirer des clips verticaux sous-titrés et les publier sur YouTube, TikTok, Instagram et X, à la main ou en pilote automatique.

![Page d'accueil de Hooklip](docs/accueil.png)

Site : [hooklip.io](https://hooklip.io). Phase de test privée : les inscriptions sont fermées (`SIGNUPS_OPEN`).

## Sommaire

- [Fonctionnalités](#fonctionnalités)
- [Architecture](#architecture)
- [Rendu d'un clip](#rendu-dun-clip)
- [Détection des meilleurs moments](#détection-des-meilleurs-moments)
- [Publication](#publication)
- [Lancer en local](#lancer-en-local)
- [Mettre en ligne](#mettre-en-ligne)
- [Développer](#développer)
- [Sécurité](#sécurité)
- [Limites connues](#limites-connues)

## Fonctionnalités

Le menu suit le travail, dans l'ordre :

| Section | Page | Rôle |
| --- | --- | --- |
| Importer | Lien ou fichier | Une URL (YouTube, Twitch, Kick…) ou un ou plusieurs fichiers depuis l'ordinateur. |
| | Chaînes suivies | Chaque nouvelle vidéo d'une chaîne YouTube ou rediffusion Twitch est importée, analysée et découpée toute seule. |
| | Tendances | Les clips les plus vus des niches Twitch et Kick choisies, à importer en un clic. |
| Créer | Fast clip | Une vidéo déjà à la bonne durée : titre, quelques réglages, et c'est prêt. |
| | Mes sources | Les longues vidéos : éditeur complet, analyse des meilleurs moments, découpage en série. |
| | À valider | Les moments proposés, un par un : glisser à droite pour garder, à gauche pour jeter. |
| Publier | Vidéos prêtes | Tous les clips rendus, à publier, programmer, télécharger ou faire valider par un client (lien public sans compte). |
| | Calendrier | Les publications programmées, par mois ou en liste, avec leur statut. |
| | Pilote automatique | Un rythme choisi une fois : les vidéos jamais publiées partent seules, la mieux notée d'abord. |
| Suivi | Statistiques | Vues et « J'aime » des posts publiés. |
| Réglages | Réseaux, Compte | Comptes connectés ; clé Claude, budget, notifications push, suppression automatique, stockage. |

L'interface est en français, s'utilise sur téléphone (barre de navigation en bas, installable comme application) et propose un thème sombre.

## Architecture

```
web/      Next.js 16 (React 19, Tailwind 4) : interface, actions serveur, routes API, Prisma
worker/   Python : exécute les jobs (yt-dlp, FFmpeg, faster-whisper, OpenCV, Piper)
postgres  données et file de jobs (table "Job")
data/     fichiers partagés entre web et worker :
          data/{userId}/sources/{sourceId}/, data/{userId}/clips/{clipId}/, data/{userId}/music/
```

- Le web crée une ligne dans `Job`. Le worker la prend (`FOR UPDATE SKIP LOCKED`) et écrit sa progression dans `Job.progress`.
- Le navigateur suit la progression par SSE (`/api/events`), qui relit la base chaque seconde.
- Un seul job à la fois par utilisateur. Trois tentatives par job, puis statut `error` avec la raison.
- Les tâches de fond (chaînes suivies, tendances, pilote automatique, suppression automatique) sont lancées par le worker à intervalle régulier.

## Rendu d'un clip

Les réglages d'un clip sont un objet JSON (`Clip.edit`), décrit et validé dans `web/lib/edit.ts`. Le job `render` du worker les applique :

1. **Transcription** de l'extrait avec faster-whisper (modèle `small`, en local) quand les sous-titres, la voix de synthèse ou la coupe des silences en ont besoin. Le modèle (environ 500 Mo) est téléchargé au premier rendu et gardé dans le volume Docker `models`. `WHISPER_MODEL=medium` pour plus de précision.
2. **Cadrage** 9:16 : suivi du visage (OpenCV, lissé), centre, manuel par images clés, ou split facecam en haut / jeu en bas. Une vidéo secondaire peut être empilée.
3. **Texte incrusté** (ASS) : sous-titres karaoké ou mot par mot (police, taille, couleur, contour, position), accroche des 3 premières secondes, filigrane. Export SRT à part.
4. **Coupe des silences**, avec sous-titres recalés.
5. **Zoom** sur les pics sonores.
6. **Son** : voix de synthèse Piper en option, musique de fond (fondus, baissée quand ça parle), normalisation à -14 LUFS.
7. **Barre de progression** et **miniature**.

Sortie : 1080x1920, H.264/AAC. Un clip peut être refait avec d'autres réglages ; un **préréglage de marque** enregistre les réglages pour les clips suivants.

Logique pure dans `worker/render.py`, testée dans `worker/test_worker.py`.

## Détection des meilleurs moments

« Analyser cette vidéo » lance un job `analyze`. Chaque signal donne une valeur de 0 à 1 par tranche de 10 secondes ; le score (0 à 100) est leur moyenne pondérée.

| Signal | Source | Poids |
| --- | --- | --- |
| Claude | lit le transcript complet par tranches de 25 minutes et propose des moments (titre, raison, note) | 0,40 |
| « Most replayed » | courbe YouTube, lue par yt-dlp quand elle existe | 0,35 |
| Clips des viewers | API Twitch (Helix), si `TWITCH_CLIENT_ID` et `TWITCH_CLIENT_SECRET` sont remplis | 0,30 |
| Volume sonore | pics de volume, toujours disponible | 0,20 |

- **Sans Claude** : gratuit, quelques secondes.
- **Avec Claude** : la source est transcrite en entier, puis lue avec la clé de l'utilisateur. Le coût estimé est affiché avant ; l'analyse s'arrête si le budget mensuel est atteint. Chaque appel est compté dans Compte.
- Modèle par défaut `claude-opus-5-5`, modifiable par `CLAUDE_MODEL`. Les prix des estimations sont dans `web/lib/cost.ts` et `worker/detect.py`.

Logique pure dans `worker/detect.py`, testée dans `worker/test_worker.py`.

## Publication

1. **Réseaux** : connecter un ou plusieurs comptes par réseau (OAuth). Les jetons sont chiffrés en base et renouvelés avant chaque publication. Un jeton révoqué affiche « Reconnecte ce compte ».
2. **Publier** (sur un clip rendu), en trois temps :
   1. **Où publier** : cocher les comptes, groupés par réseau.
   2. **Textes** : écrits à la main ou proposés par Claude dans la langue choisie, avec un score de potentiel indicatif. Un bloc par réseau coché, avec ses seuls réglages.
   3. **Date** et heure.
3. Chaque publication est un job `publish` qui attend son heure. Trois tentatives si le réseau est indisponible ; un refus net (quota, autorisation, vidéo rejetée) n'est pas réessayé.
4. **Calendrier** : en attente, en cours, publié (avec le lien), brouillon TikTok, échec (avec la raison, « Réessayer » et « Télécharger le clip »).

| Réseau | Envoi | Visibilité | À savoir |
| --- | --- | --- | --- |
| YouTube | `videos.insert` en envoi « resumable » | publique, non répertoriée ou privée | vertical et 3 minutes au plus : un Short. Quota par défaut de 10 000 unités par jour, environ 6 envois. Pas de brouillon par l'API : « privée », puis publier dans YouTube Studio. |
| TikTok | Content Posting API, fichier envoyé par morceaux | celles du compte, ou brouillon | réglages exigés par TikTok : visibilité sans valeur par défaut, commentaires, duo, stitch, contenu commercial. Le brouillon arrive dans la boîte de réception TikTok (son à ajouter dans l'appli, 5 brouillons en attente au plus). |
| Instagram | conteneur `REELS`, puis `media_publish` | publique | compte professionnel ; Instagram télécharge la vidéo depuis un lien signé. 100 publications par 24 heures. |
| X | envoi du média, puis post | publique | API payante à l'usage. |

### Applications développeur

Chaque réseau demande une application créée par l'administrateur. Les identifiants vont dans `.env` (voir `.env.example`), puis `docker compose up -d`. `APP_URL` doit être l'adresse publique en https.

| Réseau | Console | Droits | Adresse de retour |
| --- | --- | --- | --- |
| YouTube | [console.cloud.google.com](https://console.cloud.google.com) : activer « YouTube Data API v3 », écran de consentement externe, ID client « Application Web » | `youtube.upload`, `youtube.readonly` | `{APP_URL}/api/oauth/youtube/callback` |
| TikTok | [developers.tiktok.com](https://developers.tiktok.com) : produits « Login Kit » et « Content Posting API » | `user.info.basic`, `video.publish`, `video.upload` | `{APP_URL}/api/oauth/tiktok/callback` |
| Instagram | [developers.facebook.com](https://developers.facebook.com) : produit « Instagram », connexion Instagram pour les entreprises | `instagram_business_basic`, `instagram_business_content_publish` | `{APP_URL}/api/oauth/instagram/callback` |
| X | [developer.x.com](https://developer.x.com) : OAuth 2.0, « Web App », Read and write | lecture et écriture | `{APP_URL}/api/oauth/x/callback` |

Avant une ouverture au public :

- **Google** : application en production et validée. En mode test, Google révoque les autorisations au bout de 7 jours.
- **TikTok** : application auditée. En Sandbox, seuls les comptes ajoutés comme utilisateurs cibles peuvent se connecter.
- **Meta** : examen de l'application pour les comptes que tu ne gères pas.

Les pages Confidentialité et Conditions, exigées par les trois plateformes, affichent `CONTACT_EMAIL`.

## Lancer en local

Prérequis : Docker Desktop.

1. Copier `.env.example` en `.env`.
2. Remplir `MASTER_KEY` et `SERVER_SALT`, chacun généré par :

   ```bash
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```

3. Mettre `SIGNUPS_OPEN=1` pour pouvoir créer un compte.
4. Démarrer :

   ```bash
   docker compose up --build
   ```

5. Ouvrir http://localhost:3000, créer un compte, puis ajouter sa clé API Claude dans Compte ([platform.claude.com](https://platform.claude.com/settings/keys)). Sans clé, l'analyse par Claude et les textes proposés sont désactivés ; le reste fonctionne.

Ne change jamais `MASTER_KEY` après la première utilisation : les clés Claude et les jetons des réseaux, chiffrés avec elle, deviendraient illisibles.

### Mode abonnement (instance personnelle)

Claude peut passer par ton abonnement Claude au lieu d'une clé API :

1. Installer [Claude Code](https://code.claude.com/docs/en/setup) et lancer `claude setup-token` (jeton valable un an).
2. Dans `.env` : ce jeton dans `CLAUDE_CODE_OAUTH_TOKEN`, l'email de ton compte Hooklip dans `SUBSCRIPTION_EMAIL`.
3. `docker compose up -d`.

Ce mode ne vaut que pour le compte `SUBSCRIPTION_EMAIL`. Les [conditions d'Anthropic](https://code.claude.com/docs/en/legal-and-compliance) interdisent de faire passer d'autres utilisateurs par un abonnement : sur une instance ouverte, les autres comptes utilisent leur propre clé API.

## Mettre en ligne

Sur un serveur Linux avec Docker et [Traefik](https://traefik.io) déjà lancé (fournisseur Docker, résolveur Let's Encrypt `letsencrypt`, entrée `websecure`). Prévoir 4 cœurs et 8 Go de RAM.

1. Faire pointer le domaine et son `www` (enregistrements `A`) vers le serveur.
2. Copier le projet sur le serveur, puis `.env.example` en `.env`.
3. Dans `.env` : `MASTER_KEY`, `SERVER_SALT`, `POSTGRES_PASSWORD` (trois valeurs aléatoires, `openssl rand -hex 32`), `DOMAIN` et `APP_URL`.
4. Lancer :

   ```bash
   docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build
   ```

Traefik obtient le certificat HTTPS seul. En production, la base et le port 3000 ne sont pas exposés. Le worker est limité à `WORKER_CPUS` cœurs (3 par défaut). En dessous de `MIN_FREE_GB` d'espace libre, imports et rendus sont refusés.

Mise à jour : copier la nouvelle version du code, puis relancer la même commande. Les migrations de la base s'appliquent au démarrage du web.

## Développer

La base et le worker dans Docker, le site en rechargement à chaud :

```bash
docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d postgres worker
```

```bash
cd web && npm install && npx prisma migrate deploy && npm run dev
```

- `web/.env` est une copie de `.env` dont `DATABASE_URL` vise le port 5433 et `DATA_DIR` vaut `../data`.
- Après un changement dans `worker/` : `docker compose -f docker-compose.yml -f docker-compose.dev.yml restart worker`.

### Tests

```bash
cd web && npm test
```

```bash
docker compose run --rm --no-deps worker python -m unittest -v
```

Le chiffrement est vérifié des deux côtés : ce que le web chiffre, le worker sait le déchiffrer.

## Sécurité

- Mots de passe hachés avec scrypt et un sel par compte. Changer de mot de passe déconnecte les autres appareils. Mot de passe oublié : lien par email (`SMTP_URL`), valable une heure et une seule fois.
- Clé Claude et jetons des réseaux chiffrés en base (AES-256-GCM avec `MASTER_KEY`), jamais renvoyés au navigateur.
- Session : jeton aléatoire dans un cookie httpOnly, seul son hash est en base.
- Chaque requête filtre par utilisateur ; les fichiers ne sont servis qu'à leur propriétaire. Les liens donnés à Instagram sont signés ; un lien de validation client contient un jeton secret.
- Inscription, connexion et changements sensibles : 5 tentatives par minute et par adresse IP.

## Limites connues

- L'adresse email n'est pas vérifiée à l'inscription.
- Le coût Claude affiché est une estimation à partir des tokens, pas la facture d'Anthropic.
- Statistiques : vues et « J'aime » pour YouTube, « J'aime » seulement pour Instagram, rien pour TikTok et X.
- TikTok : si l'envoi réussit mais que la vérification finale échoue, la publication est marquée envoyée sans lien, pour ne jamais publier deux fois.
- Twitch et Kick n'exposent pas de courbe « Most replayed » ; le chat d'une rediffusion n'est pas pris en compte.
- Un seul worker (voir le commentaire `shortcut` dans `worker/worker.py`). Stockage sur disque local, pas de S3.
- Suivi du visage : détecteur Haar d'OpenCV, fiable de face ; sans visage, le cadre reste centré.
- Transcription sur processeur : compter environ la durée du clip. Un clip dure 180 secondes au plus.
- Aperçu de l'éditeur approximatif : suivi du visage, zooms, coupe des silences et sous-titres réels ne se voient qu'au rendu.
- Coupe des silences : un cri ou un rire sans mots est coupé aussi.
- Voix de synthèse : une voix française et une anglaise.

## Rappel

N'importe que du contenu dont tu détiens les droits ou pour lequel tu as l'autorisation, et respecte les conditions d'utilisation des plateformes.
