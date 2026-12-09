# Contrat front ↔ back (v1)

Source de vérité pour l'API HTTP entre le front-end et le back-end. Les types TypeScript sont dans
`src/lib/contracts/types.ts` (à importer, ne pas recopier). Le **front** code contre ce contrat avec un client typé
et des données simulées ; le **back** l'implémente tel quel.

**Règles de changement** : ajouts seulement (nouveau champ optionnel, nouvel endpoint). Tout changement est consigné
dans le *Changelog* en bas de ce fichier (une ligne : date, auteur front/back, quoi). Ne jamais renommer ni supprimer.

## Conventions

- JSON sur HTTP, préfixe `/api`. Dates ISO 8601 UTC. Corps d'erreur : `ApiErrorBody` avec le bon statut HTTP
  (401 `unauthenticated`, 403 `forbidden`/`adult_required`, 404, 409, 422 `validation`/`name_not_allowed`/`photo_rejected`, 429, 500).
- **Authentification** : session Supabase en cookies (`@supabase/ssr`). Le navigateur crée le compte anonyme avec
  `getSupabaseBrowser().auth.signInAnonymously()` (`src/lib/supabase/browser.ts`), puis appelle `POST /api/join`.
  Aucun mot de passe. Liaison Google plus tard : `auth.linkIdentity({ provider: "google" })` (côté front).
- Sauf mention « public », tout endpoint exige une session. Les endpoints `/api/admin/*` exigent `isAdmin`, ou le rôle
  `ambassador` pour la portion limitée à sa promo (signalements, membres) : le serveur filtre selon le rôle.
- Le front ne lit **jamais** la base directement : uniquement ces endpoints (+ l'auth Supabase).
- Aucun texte libre n'est saisi par les joueurs (hors prénom, surnom de classe facultatif, filtrés côté serveur).

## Endpoints joueur

| Méthode & chemin | Corps → Réponse | Notes |
| --- | --- | --- |
| `GET /api/promos/by-invite/{code}` *(public)* | → `PromoPublic` ; 404 si code inconnu | Enregistre l'événement `invite_click` (une fois par visiteur, cookie `fl_vid` posé par le serveur). Sert aussi les aperçus de lien (WhatsApp/TikTok). |
| `POST /api/join` | `{ inviteCode, displayName, gender, isAdult, classNickname? }` → `{ me: Me }` | Exige une session (anonyme suffit). `isAdult` doit être `true` sinon 403 `adult_required`. Filtre de prénoms (`name_not_allowed`). Crée le profil et l'appartenance, relie le parrain, 409 `already_member` si déjà inscrit. Un seul compte par navigateur. |
| `GET /api/me` | → `Me` | |
| `PATCH /api/me` | `{ displayName?, classNickname?, hiddenFromPolls?, appInstalled?, notificationsEnabled? }` → `Me` | « Ne plus apparaître dans les sondages » = `hiddenFromPolls`. |
| `POST /api/me/photo` | `multipart/form-data` champ `file` (carré ≤ 512 px, JPEG/WebP ≤ ~150 Ko, compressé par le front) → `{ photoUrl }` | 422 `photo_rejected` si modération refuse. Visible seulement des membres de la promo. |
| `DELETE /api/me/photo` | → `204` | |
| `DELETE /api/me` | → `204` | Supprime compte et données (page de suppression des données). |
| `PUT /api/me/push-subscription` | `{ endpoint, keys: { p256dh, auth } }` → `204` | Positionne `notificationsEnabled`. `DELETE` la retire. |
| `GET /api/me/invite` | → `InviteInfo` | Lien d'invitation personnel. |
| `GET /api/promos/{promoId}` | → `PromoPublic` | Membres de la promo seulement. Alimente le compteur « 17/20 ». |
| `GET /api/session` | → `SessionState` | État courant : `locked`, `pause`, `active`, `no_candidates`. Reprend la session en cours. |
| `POST /api/session/answer` | `AnswerRequest` → `SessionState` (état suivant) | `vote` donne une flamme (livrée plus tard, par lots). `skip` illimité. `shuffle` : 1 fois par question (`shuffle_used`). Après la 12e question → `pause`. 403 `promo_not_open`, 409 `pause_active`. |
| `POST /api/people/{userId}/relation` | `{ relation: "know" \| "unknown" }` → `204` | « Je connais » / « Je ne connais pas » (sort la personne des tirages du votant). |
| `GET /api/flames` | → `FlamesResponse` | Seulement les flammes dont la livraison est échue. |
| `POST /api/flames/{id}/seen` | → `204` | Réduit `unreadCount`. |
| `POST /api/flames/{id}/shared` | → `204` | Marque partagée (+ événement `share_completed`). |
| `GET /api/share/flame/{id}` | → `image/png` 1080×1920 | Carte de partage, rendue avec `FlameCard` du front. Propriétaire de la flamme uniquement. Cache privé court. |
| `GET /api/share/promo-counter` | → `image/png` 1080×1920 | Carte « 17/20 pour ouvrir L3 Droit » de la promo du joueur (`PromoCounterCard`). |
| `GET /api/leaderboard` | → `LeaderboardResponse` | Top 3 par question, semaine en cours, promo du joueur. Les votes de comptes de moins de 48 h ne comptent pas. |
| `POST /api/reports` | `{ kind: ReportKind, targetUserId }` → `204` | Au 3e signalement distinct : retrait automatique, en attente de l'ambassadeur. |
| `POST /api/blocks` | `{ targetUserId }` → `204` | |
| `POST /api/events` | `{ event: FunnelEvent }` → `204` | Suivi des étapes (`join` et `first_vote` sont aussi déduits côté serveur ; `return_d7` uniquement serveur). |

## Notifications push

- Le **front** enregistre `public/sw.js`, affiche sa fenêtre explicative, demande la permission navigateur, s'abonne avec la clé
  publique `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, puis appelle `PUT /api/me/push-subscription`.
- Le **back** stocke l'abonnement, envoie via `web-push` (clés VAPID en variables d'environnement), **2 notifications par jour maximum**,
  toujours signées « Flamme », charge utile = `PushPayload`. Messages autorisés : voir SPEC § « Notifications et relances honnêtes ».
  Jamais de faux vote ni de faux message.
- Flammes livrées **par lots, plusieurs heures après le vote**, jamais en direct. Une flamme est visible quand `deliver_at <= now()`
  (calculé à la lecture : ne dépend pas d'un cron pour la visibilité).

## Administration (portée : admin ; ambassadeur sur sa promo)

| Méthode & chemin | Corps → Réponse |
| --- | --- |
| `GET /api/admin/kpis?days=28` | → `Kpis` |
| `GET/POST /api/admin/questions` · `PATCH/DELETE /api/admin/questions/{id}` | `AdminQuestion` (POST accepte aussi un lot : `{ items: Omit<AdminQuestion,"id"\|"createdAt">[] }`) |
| `GET/POST /api/admin/promos` · `PATCH /api/admin/promos/{id}` | `AdminPromoRow` (PATCH : `openThreshold`, `scope` ; ambassadeur : `scope` seulement, sur sa promo, voir Changelog) |
| `GET /api/admin/promos/{id}/members` | liste (prénom, photo, rôle, date) ; ambassadeur : sa promo seulement |
| `POST /api/admin/promos/{id}/ambassador` · `DELETE …/ambassador` | `{ userId }` → nomme / retire l'ambassadeur |
| `POST /api/admin/promos/{id}/invite-link` | → `{ code, url }` lien de la promo à donner à l'ambassadeur |
| `GET /api/admin/reports?status=open` | → `AdminReport[]` (ambassadeur : sa promo) |
| `POST /api/admin/reports/{id}/resolve` | `{ action: "dismiss" \| "remove_member" \| "restore_member" }` → `204` |
| `GET/PATCH /api/admin/settings` | → `AdminSettings` |
| `GET/POST /api/admin/forbidden-names` | liste / ajout de mots interdits |
| `GET /api/admin/photos?status=unchecked` · `POST /api/admin/photos/{userId}/review` | → `AdminPhoto[]` · `{ action: "approve" \| "reject" }` → `204` (ajout back, voir Changelog) ; ambassadeur : sa promo |

Création de compte admin : l'admin se connecte avec Google (compte lié) ; son e-mail doit figurer dans la variable `ADMIN_EMAILS`.

## Répartition des responsabilités sur les cartes de partage

- **Front** : composants JSX `FlameCard` et `PromoCounterCard` dans `src/lib/share-card/` (compatibles satori / `next/og` :
  `display:flex`, styles en ligne, polices `.woff`/`.ttf` locales, pas de CSS externe), props = `FlameCardProps` / `PromoCounterCardProps`.
- **Back** : routes `GET /api/share/*` (autorisation, données, rendu `ImageResponse` 1080×1920, en-têtes de cache). Tant que les composants du front
  n'existent pas, le back utilise un rendu provisoire dans `src/lib/server/share-card-fallback.tsx`.

## Changelog

*(une ligne par changement : `AAAA-MM-JJ · front|back · description`)*

- 2026-12-08 · front · Ajout (types) `AdminPromoCreate` (corps de `POST /api/admin/promos`), `AdminMember` (réponse de `GET /api/admin/promos/{id}/members`), `AdminForbiddenName` (`GET` → `AdminForbiddenName[]`, `POST { word }` → `AdminForbiddenName`). Formes déduites par le front, à aligner côté back si besoin.
- 2026-12-08 · front · Paramètre optionnel `?preview=1` sur `GET /api/promos/by-invite/{code}` : appelé par le rendu serveur du front (métadonnées OpenGraph, aperçus de lien) ; **le back ne doit pas enregistrer `invite_click` dans ce cas** (le navigateur du visiteur refait l'appel sans `preview`, ce qui pose le cookie `fl_vid`). Sans prise en charge côté back, le paramètre est simplement ignoré.
- 2026-12-08 · front · Paramètre optionnel `?theme=dark|light` sur `GET /api/share/flame/{id}` et `GET /api/share/promo-counter` (le front n'en envoie pas pour l'instant ; voir la ligne back du 2026-12-09 : le thème par défaut est désormais `light`).
- 2026-12-08 · front · Champ optionnel `Flame.seen?: boolean` (flamme déjà vue). Le front l'utilise pour afficher « Nouvelle » ; s'il est absent, il suppose que les `unreadCount` flammes les plus récentes sont non lues.
- 2026-12-08 · back · Ajout (types) `Me.membershipStatus?: "active" | "removed"` : absent = actif ; `removed` = retiré (3 signalements distincts, en attente de l'ambassadeur). Un joueur retiré reçoit `403` sur `/api/session` et ne figure plus dans les tirages.
- 2026-12-08 · back · Ajout (types) `AdminSettings` : `flameBatchMinutes?`, `minDrawsPerWeek?`, `widenAfterDays?`, `welcomeFlameEnabled?`, `pushFlameEnabled?` (tous optionnels, réglables par `PATCH /api/admin/settings`) ; `Kpis.sampleSizes?` (tailles d'échantillon : `playersInWindow`, `playersTotal`, `joinsInWindow`, `d7Cohort`, `clickToFirstVote`) ; `AdminMember.status?: "active" | "removed"`.
- 2026-12-08 · back · Ajout (types) `ReportResolveAction` : `POST /api/admin/reports/{id}/resolve` accepte aussi `remove_photo` (masque la photo de la cible) en plus de `dismiss`, `remove_member`, `restore_member`.
- 2026-12-08 · back · **Nouveau point d'accès** `GET /api/photos/{userId}?v={version}` : les photos sont dans un bucket Supabase PRIVÉ ; `Me.photoUrl`, `Candidate.photoUrl`, `LeaderboardEntry.photoUrl`, `AdminMember.photoUrl`, etc. valent désormais `/api/photos/{userId}?v={version}` (chemin relatif, cookies de session requis, réponse `private`, `nosniff`). Seuls les membres du périmètre de la personne (et l'admin) y accèdent ; sinon `404`. `?v=` change à chaque nouvelle photo : le navigateur peut la garder 24 h.
- 2026-12-08 · back · `GET /api/me` répond `404 not_found` tant que la personne n'a pas rejoint de promo (le front envoie alors vers l'inscription) ; pour un admin sans profil joueur, un `Me` synthétique (`isAdmin: true`) est renvoyé.
- 2026-12-08 · back · `POST /api/join` répond `201` avec `{ me }` (le front peut traiter tout `2xx` comme un succès). Conflit « un compte existe déjà sur ce navigateur » : `409 conflict`. Un navigateur = un compte (cookie `fl_vid`, désactivable avec `SINGLE_ACCOUNT_PER_BROWSER=0` pour des tests manuels).
- 2026-12-08 · back · `POST /api/admin/promos/{id}/invite-link` accepte `{ rotate: true }` (admin uniquement) : révoque l'ancien lien et en crée un nouveau. Sans corps : renvoie le lien actuel (le crée s'il n'existe pas). `GET /api/admin/promos` et `GET …/members`, `GET /api/admin/reports` sont ouverts à l'ambassadeur, limités à SA promo (contrôlé en base).
- 2026-12-08 · back · `POST /api/admin/forbidden-names` : `{ word }` → un objet `AdminForbiddenName` ; `{ words: string[] }` → un tableau. Les mots sont stockés sous forme normalisée (minuscules, sans accents, lettres répétées réduites).
- 2026-12-08 · back · `GET|POST /api/admin/questions` : `POST { items: [...] }` renvoie un tableau (`201`) et ignore les doublons ; un doublon seul renvoie `409 conflict`. `DELETE` est définitif si la question n'a jamais servi, sinon elle est archivée (désactivée) pour que les flammes déjà reçues restent lisibles.
- 2026-12-08 · back · Route interne **hors contrat front** : `GET|POST /api/cron/dispatch` (en-tête `Authorization: Bearer ${CRON_SECRET}`) : entretien + envoi des notifications push. Appelée par pg_cron/pg_net (toutes les 15 min) et, en filet de sécurité, par le cron quotidien de `vercel.json`. La visibilité des flammes n'en dépend pas.
- 2026-12-08 · back · Précisions de comportement (sans changement de forme) : `GET /api/session` renvoie `status: "locked"` sous le seuil (`promo.missing` = inscrits manquants) ; rejouer une réponse déjà prise renvoie l'état courant (idempotent) ; `409 pause_active` si l'on répond à une session non débloquée ; `PushPayload.url` vaut `/flammes`, `/sondage` ou `/classement`.
- 2026-12-09 · back · Ajout (types) `AdminPhoto` + `PhotoReviewAction` : **nouveaux points d'accès** `GET /api/admin/photos?status=unchecked|approved` (défaut `unchecked`) → `AdminPhoto[]` (`userId`, `displayName`, `photoUrl`, `promoId`, `promoLabel?`, `createdAt`, plus anciennes d'abord, 200 au plus ; admin : toutes les promos, ambassadeur : sa promo) et `POST /api/admin/photos/{userId}/review` `{ action: "approve" | "reject" }` → `204` (`approve` → statut `approved` ; `reject` → photo supprimée du stockage et statut `rejected` ; les signalements « photo inappropriée » ouverts de la personne sont clos). `403` hors périmètre de l'ambassadeur, `404` si la personne n'a pas de photo, `409` si la photo a déjà été retirée par un modérateur (`approve`). Interim en attendant une modération automatique (décision d'Alex).
- 2026-12-09 · back · Ajout (types) `AdminSettings.pushQuietStartHour?` et `pushQuietEndHour?` (heures calmes des notifications, heure UTC = Abidjan, 0-23, défaut 22 et 7 ; début = fin désactive les heures calmes). Lecture/écriture par `GET/PATCH /api/admin/settings`. `pushFlameEnabled?` (déjà dans le type) est lisible et modifiable par ces mêmes routes.
- 2026-12-09 · back · **Thème par défaut des cartes de partage : `light` (fond beige)** sur `GET /api/share/flame/{id}` et `GET /api/share/promo-counter` ; `?theme=dark` seulement si demandé explicitement, toute autre valeur retombe sur `light`. Aucun autre thème par défaut dans le back.
- 2026-12-09 · back · `PATCH /api/admin/promos/{id}` est ouvert à l'**ambassadeur de la promo**, pour le champ `scope` seulement (SPEC « petites promos » : élargir à la filière ou à l'établissement ; `PromoPublic.scope` disait déjà « décision admin/ambassadeur »). Garde-fous vérifiés en base : l'ambassadeur ne peut **élargir** que si `PromoPublic.suggestWiden` est vrai (promo toujours fermée après `widenAfterDays` jours, le compte repart à chaque changement), il peut **resserrer** à tout moment, et `openThreshold` reste réservé à l'admin. Réponses : `403` si ce n'est pas sa promo, si l'élargissement n'est pas encore proposé ou si le corps contient `openThreshold` ; `422` pour un `scope` inconnu. Aucun changement de type. Rien n'est partagé pour autant : deux promos ne se voient que si **les deux** ont élargi.
- 2026-12-09 · front · Aucun changement de forme. Le front consomme `AdminPhoto` / `PhotoReviewAction` (onglet Photos, admin et ambassadeur), `AdminSettings.pushQuiet*` (heures calmes) et affiche toute autre clé numérique ou booléenne d'`AdminSettings` inconnue de lui dans une carte « Autres paramètres ». « Ma promo » (ambassadeur) n'envoie que `{ scope }` à `PATCH /api/admin/promos/{id}` et lit `Me.promo.suggestWiden`. Motif de signalement `claim_name` proposé dans le menu du sondage. Cartes de partage et aperçu de lien : thème clair par défaut (le front n'envoie toujours pas `?theme=`).
