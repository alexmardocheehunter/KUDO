# Contrat front ↔ back (v2 — KUDO)

Source de vérité pour l'API HTTP entre le front-end et le back-end. Les types TypeScript sont dans
`src/lib/contracts/types.ts` (à importer, ne pas recopier). Le **front** code contre ce contrat avec un client typé
et des données simulées ; le **back** l'implémente tel quel.

**Règles de changement** : ajouts seulement (nouveau champ optionnel, nouvel endpoint). Tout changement est consigné
dans le *Changelog* en bas de ce fichier (une ligne : date, auteur front/back, quoi). Ne jamais renommer ni supprimer, **sauf la rupture v2
(2026-12-09, KUDO)** : les retraits de la v2 (genre, indices, classement, crédits/déblocage par invitation, règle des 48 h dans les réglages, photos
désactivées par défaut) sont des suppressions assumées, listées une par une dans le Changelog ; le miroir zod
(`src/lib/contracts/schemas.ts`) et `tests/backend/contract-conformance.test.ts` les vérifient à la compilation et à l'exécution.

## Conventions

- JSON sur HTTP, préfixe `/api`. Dates ISO 8601 UTC. Corps d'erreur : `ApiErrorBody` avec le bon statut HTTP
  (401 `unauthenticated`, 403 `forbidden`/`adult_required`, 404, 409, 422 `validation`/`name_not_allowed`/`photo_rejected`, 429, 500).
- **Authentification** : session Supabase en cookies (`@supabase/ssr`). Le navigateur crée le compte anonyme avec
  `getSupabaseBrowser().auth.signInAnonymously()` (`src/lib/supabase/browser.ts`), puis appelle `POST /api/join`.
  Aucun mot de passe. Liaison Google plus tard : `auth.linkIdentity({ provider: "google", options: { redirectTo: "<site>/auth/callback?next=…" } })` (côté front).
  Le retour OAuth est traité côté **serveur** par `GET /auth/callback` (échange du code, vérification que le compte reste le MÊME, redirection `303` vers `next`,
  `?auth_error=<code>` en cas d'échec : `identity_already_exists`, `access_denied`, `oauth_error`, `missing_code`, `exchange_failed`, `session_mismatch`).
- Sauf mention « public », tout endpoint exige une session. Les endpoints `/api/admin/*` exigent `isAdmin`, ou le rôle
  `ambassador` pour la portion limitée à sa promo (membres, liens, portée, photos si activées) : le serveur filtre selon le rôle.
  **v2 : les signalements (`/api/admin/reports*`) et le journal (`/api/admin/audit`) sont réservés à l'admin KUDO** (l'ambassadeur reçoit `403`).
- **Anonymat** : aucune réponse destinée à un joueur ne contient `vote_id`, `voterId`, `voter_id`, `voter`, `hint`, `hintLocked` ni `gender` (liste blanche dans
  `src/lib/server/mappers.ts`, test « scan » `tests/backend/api-anonymity-scan.test.ts`).
- **Photos désactivées par défaut** (`PHOTOS_ENABLED` absent) : `POST|DELETE /api/me/photo`, `GET /api/photos/*`, `GET /api/admin/photos`,
  `POST /api/admin/photos/*/review` répondent `410 { "error": "photos_disabled" }` (corps volontairement différent de `ApiErrorBody`), quelle que soit la session. `photoUrl` vaut toujours `null`.
- Le front ne lit **jamais** la base directement : uniquement ces endpoints (+ l'auth Supabase).
- Aucun texte libre n'est saisi par les joueurs (hors prénom, surnom de classe facultatif, filtrés côté serveur).

## Endpoints joueur

| Méthode & chemin | Corps → Réponse | Notes |
| --- | --- | --- |
| `GET /api/promos/by-invite/{code}` *(public)* | → `PromoPublic` ; 404 si code inconnu (ou `demo2026` en production Vercel) | Enregistre `referral_visit` avec le type de lien `personal` / `community` (une fois par visiteur et par lien ; ancien nom `invite_click` conservé) et pose le cookie visiteur `fl_vid`. Ni `?preview=1`, ni robot d'aperçu (WhatsApp, Facebook…) ne comptent. Le type de lien ne sort pas dans la réponse. |
| `POST /api/join` | `{ inviteCode, displayName, isAdult, classNickname? }` → `{ me: Me }` | Exige une session (anonyme suffit). `isAdult` doit être `true` sinon 403 `adult_required`. Filtre de prénoms (`name_not_allowed`). Crée le profil et l'appartenance, enregistre `join` + `signup_attributed` (type de lien, parrain si lien personnel), 409 `already_member` si déjà inscrit. Un seul compte par navigateur. **v2 : plus de `gender`** (un ancien client qui l'envoie encore n'est pas refusé : la valeur est ignorée, jamais stockée ni renvoyée). |
| `GET /api/me` | → `Me` | v2 : plus de `gender` ; `membershipStatus` (`active` \| `quarantined` \| `removed`, absent = actif) et `quarantinedUntil` (ISO, si quarantaine). Lisible aussi en quarantaine. |
| `PATCH /api/me` | `{ displayName?, classNickname?, hiddenFromPolls?, appInstalled?, notificationsEnabled? }` → `Me` | « Ne plus apparaître dans les sondages » = `hiddenFromPolls`. |
| `POST /api/me/photo` | `multipart/form-data` champ `file` (carré ≤ 512 px, JPEG/WebP ≤ ~150 Ko, compressé par le front) → `{ photoUrl }` | **v2 : `410 photos_disabled` tant que `PHOTOS_ENABLED` n'est pas `true`** (état par défaut). Si activé : 422 `photo_rejected` si modération refuse ; visible seulement des membres de la promo. |
| `DELETE /api/me/photo` | → `204` | `410 photos_disabled` par défaut (v2). |
| `DELETE /api/me` | → `204` | Supprime compte et données (page de suppression des données). |
| `PUT /api/me/push-subscription` | `{ endpoint, keys: { p256dh, auth } }` → `204` | Positionne `notificationsEnabled`. `DELETE` la retire. |
| `GET /api/me/invite` | → `InviteInfo` | Lien d'invitation personnel. |
| `GET /api/me/invite/qr` *(image)* | → `image/svg+xml` | QR du même lien personnel. Si le compte n'a pas encore de communauté, le lien mène à `/r/{code}` puis à la découverte publique. |
| `GET /api/promos/search` *(public)* | `?etablissement=&filiere=&niveau=&annee=` → `PublicPromo[]` | Retourne uniquement le libellé public, le compteur, le seuil, l'état d'ouverture et le lien générique. Limité par IP. |
| `POST /api/public-events` *(public)* | `{ event: PublicEvent }` → `204` | `landing_view`, `promo_join_intent`, `promo_create_intent`, `promo_search`, `public_qr_open`, `promo_request_started`. Cookie visiteur opaque. |
| `GET /api/qr/public` *(public, image)* | → `image/svg+xml` | QR unique vers `/decouvrir?source=public_qr`. |
| `GET /r/{code}` *(public)* | → `303 /decouvrir` | Lien personnel sans communauté. Cookie d'attribution signé par le serveur, gardé lors du choix d'une promotion. Les robots de prévisualisation ne sont pas comptés. |
| `POST /api/promo-requests` | `{ firstName, etablissement, filiere, niveau, annee, isAdult }` → `{ status }` | E-mail vérifié via Supabase obligatoire; contrôle 18+, doublons, demandes répétées et limites de débit. |
| `GET /api/promo-requests/mine` | → `PromoRequestStatus \| null` | Statut de sa demande; actualisé périodiquement sur `/creer-promotion`. |
| `POST /api/promo-requests/mine/respond` | `{ id, response }` → statut | Réponse au complément demandé par l'équipe. |
| `GET /api/admin/promo-requests` | → `AdminPromoRequest[]` | Admin seulement; filtres de statut et détection de promotion existante. |
| `POST /api/admin/promo-requests/{id}/review` | `{ action, note? }` → statut | Admin seulement; créer la promo et nommer l'initiateur, refuser ou demander un complément. |
| `GET /api/promos/{promoId}` | → `PromoPublic` | Membres de la promo seulement. Alimente le compteur « 17/20 ». |
| `GET /api/session` | → `SessionState` | État courant : `locked`, `pause`, `active`, `no_candidates`. Reprend la session en cours. `pause.invite` = lien de partage **sans promesse de déblocage** (v2 : aucun crédit, la pause finit à l'horloge). 403 `forbidden` en quarantaine ou si retiré. |
| `POST /api/session/answer` | `AnswerRequest` → `SessionState` (état suivant) | `vote` donne un Kudo (livré plus tard, par lots). `skip` illimité. `shuffle` : 1 fois par question (`shuffle_used`). Après la 12e question → `pause`. 403 `promo_not_open` / `forbidden` (quarantaine), 409 `pause_active`. |
| `POST /api/people/{userId}/relation` | `{ relation: "know" \| "unknown" }` → `204` | « Je connais » / « Je ne connais pas » (sort la personne des tirages du votant). |
| `GET /api/flames` | → `FlamesResponse` | Seulement les Kudos dont la livraison est échue. v2 : plus d'indice (`hint`, `hintLocked` supprimés) ; `kind?: "vote" \| "welcome"`. Lisible en quarantaine. |
| `POST /api/flames/{id}/seen` | → `204` | Réduit `unreadCount`. |
| `POST /api/flames/{id}/shared` | → `204` | Marque partagé (+ événement `share_completed`). |
| `GET /api/share/flame/{id}` | → `image/png` 1080×1920 | Carte de partage « Kudo », **sans photo** (v2), rendue avec `FlameCard` du front. Propriétaire du Kudo uniquement. Cache privé court. |
| `GET /api/share/promo-counter` | → `image/png` 1080×1920 | Carte « 17/20 pour ouvrir L3 Droit » de la promo du joueur (`PromoCounterCard`). |
| ~~`GET /api/leaderboard`~~ | **supprimé en v2** (404) | Le classement n'existe plus. |
| `POST /api/reports` | `{ kind: ReportKind, targetUserId }` → `204` | Réponse **toujours** `204`, identique quel que soit l'effet (aucun indice sur l'éligibilité du signaleur ni sur le seuil). Règle (en base) : 3 signaleurs distincts **éligibles** (compte ≥ 48 h, vérifié côté Auth) = **quarantaine de 24 h** (jamais de suppression) ; un signalement d'un compte < 48 h est enregistré mais ne compte pas ; 1 signalement par cible et par compte ; plafond de 3 nouvelles cibles par 24 h glissantes (`429 rate_limited`). |
| `POST /api/blocks` | `{ targetUserId }` → `204` | |
| `POST /api/events` | `{ event: ClientFunnelEvent }` → `204` | Événements déclarés par le client : `install_prompt_shown`, `install_accepted`, `notif_prompt_shown`, `notif_accepted`, `share_intent`, `share_clicked` (ancien nom, enregistré comme `share_intent`), `share_completed`, `account_secured`. `share_intent` = **intention** de partage, jamais une preuve de diffusion. Tout événement **réservé au serveur** (`join`, `first_vote`, `invite_click`, `referral_visit`, `signup_attributed`, `session_completed`, `referral_qualified`, `return_d7`) est refusé en `422 validation`. |

## Notifications push

- Le **front** enregistre `public/sw.js`, affiche sa fenêtre explicative, demande la permission navigateur, s'abonne avec la clé
  publique `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, puis appelle `PUT /api/me/push-subscription`.
- Le **back** stocke l'abonnement, envoie via `web-push` (clés VAPID en variables d'environnement), **2 notifications par jour maximum**,
  toujours signées « Kudo », charge utile = `PushPayload` (`title: "Kudo"`). Catégories : `new_kudo` (texte générique « Nouveau Kudo » : jamais de question,
  de prénom ni d'indice ; **opt-in** : seulement si les notifications sont activées ; **un seul envoi par lot livré**), `welcome`, `session_ready`, `promo_new_members`.
  **Heures calmes** 22 h – 7 h (Africa/Abidjan, réglables) : aucun envoi ; plafond de 2 par jour (jour civil Africa/Abidjan) ; pas de push pour un membre en quarantaine.
  Jamais de faux vote ni de faux message. Le classement hebdomadaire n'envoie plus rien.
- Kudos livrés **par lots, plusieurs heures après le vote**, jamais en direct. Un Kudo est visible quand `deliver_at <= now()`
  (calculé à la lecture : ne dépend pas d'un cron pour la visibilité).

## Administration (portée : admin ; ambassadeur sur sa promo)

| Méthode & chemin | Corps → Réponse |
| --- | --- |
| `GET /api/admin/kpis?days=28` | → `Kpis` (v2 : `growth` = KPI principal d'activation des parrainages + ventilation lien personnel / communauté ; `retention` = J7 strict et J7–J13, fuseau Africa/Abidjan) |
| `GET/POST /api/admin/questions` · `PATCH/DELETE /api/admin/questions/{id}` | `AdminQuestion` (POST accepte aussi un lot : `{ items: Omit<AdminQuestion,"id"\|"createdAt">[] }`) |
| `GET/POST /api/admin/promos` · `PATCH /api/admin/promos/{id}` | `AdminPromoRow` (PATCH : `openThreshold`, `scope` ; ambassadeur : `scope` seulement, sur sa promo, voir Changelog) |
| `GET /api/admin/promos/{id}/members` | liste (prénom, photo, rôle, date) ; ambassadeur : sa promo seulement |
| `POST /api/admin/promos/{id}/ambassador` · `DELETE …/ambassador` | `{ userId }` → nomme / retire l'ambassadeur |
| `POST /api/admin/promos/{id}/invite-link` | → `{ code, url }` lien de la promo à donner à l'ambassadeur |
| `GET /api/admin/reports?status=open` | → `AdminReport[]` — **admin seulement** (v2 : l'ambassadeur reçoit `403`) ; porte `eligibleReporters`, `quarantinedUntil`, `targetStatus`, jamais l'identité des signaleurs |
| `POST /api/admin/reports/{id}/resolve` | `{ action: "dismiss" \| "restore_member" \| "remove_member" }` → `204` — **admin seulement**, journalisé (`remove_photo` supprimé en v2) |
| `GET /api/admin/audit?limit=50&before={id}` | → `AdminAuditEntry[]` (plus récent d'abord, `limit` 1–200, curseur `before` = `id` exclusif) — **admin seulement** ; journal append-only des actions admin |
| `GET/PATCH /api/admin/settings` | → `AdminSettings` |
| `GET/POST /api/admin/forbidden-names` | liste / ajout de mots interdits |
| `GET /api/admin/photos?status=unchecked` · `POST /api/admin/photos/{userId}/review` | → `AdminPhoto[]` · `{ action: "approve" \| "reject" }` → `204` (ajout back, voir Changelog) ; ambassadeur : sa promo. **v2 : `410 photos_disabled` par défaut** (onglet masqué côté front) |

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
- 2026-12-09 · back · **RUPTURE v2 (KUDO)** — `GET /api/leaderboard` **supprimé** (404) ; types `LeaderboardEntry` et `LeaderboardResponse` supprimés ; `PushPayload.url` ne vaut plus `/classement` ; la catégorie push `weekly_leaderboard` n'est plus planifiée ni envoyée.
- 2026-12-09 · back · **RUPTURE v2** — genre supprimé : type `Gender` supprimé, `Me.gender` supprimé, `POST /api/join` n'a plus de `gender` (un ancien client qui l'envoie encore : valeur ignorée, jamais stockée ni renvoyée), `QuestionAudience` et `AdminQuestion.audience` supprimés (les corps de création / modification de question ignorent `audience`).
- 2026-12-09 · back · **RUPTURE v2** — indices supprimés : `Flame.hint` et `Flame.hintLocked` supprimés ; `AdminSettings.minHintGroupSize` et `hintRequiresNotifications` supprimés (refusés / ignorés par `PATCH /api/admin/settings`). Aucun Kudo ne laisse deviner son auteur.
- 2026-12-09 · back · **RUPTURE v2** — règle des 48 h retirée des réglages et du classement : `AdminSettings.newAccountVoteDelayHours` supprimé (l'ancienneté de 48 h n'est plus qu'une règle fixe de la base, appliquée aux SIGNALEURS, vérifiée depuis Auth côté serveur) ; plus aucun vote ignoré selon l'âge du compte.
- 2026-12-09 · back · **RUPTURE v2** — crédits / déblocage par invitation supprimés : la pause d'une session finit à l'horloge ; `SessionState.pause.invite` reste un lien de partage SANS promesse de déblocage ; aucune inscription par lien ne débloque la session suivante.
- 2026-12-09 · back · **RUPTURE v2** — photos désactivées par défaut (`PHOTOS_ENABLED` absent) : `POST|DELETE /api/me/photo`, `GET /api/photos/{userId}`, `GET /api/admin/photos`, `POST /api/admin/photos/{userId}/review` répondent `410` avec le corps `{ "error": "photos_disabled" }` (et non `ApiErrorBody`), même sans session ; `photoUrl` vaut toujours `null` ; les cartes de partage n'ont jamais de photo. `ReportResolveAction` perd `remove_photo`. Le code des photos reste en place derrière le drapeau.
- 2026-12-09 · back · Ajout (types) `Me.membershipStatus` devient `"active" | "quarantined" | "removed"` (absent = actif) et `Me.quarantinedUntil?: string | null` (ISO). Un membre en quarantaine (24 h, jamais de suppression) lit son profil et ses Kudos, mais reçoit `403 forbidden` sur `/api/session`, les réponses, signalements, blocages et relations.
- 2026-12-09 · back · Ajout (types) `Flame.kind?: "vote" | "welcome"` (Kudo de bienvenue de l'équipe présenté comme tel).
- 2026-12-09 · back · Ajout (types) `FunnelEvent` étendu (`share_intent`, `referral_visit`, `signup_attributed`, `session_completed`, `referral_qualified`), `ClientFunnelEvent` (sous-ensemble que le client peut déclarer via `POST /api/events`), `LinkKind` (`personal` | `community`). `POST /api/events` refuse (422) les événements réservés au serveur, dont `join` et `first_vote` (écrits par le serveur seul) ; `share_clicked` est accepté et enregistré comme `share_intent`.
- 2026-12-09 · back · Ajout (types) `Kpis.growth` (`GrowthBreakdown`/`KpiGrowth` : `activationRate` = parrainages activés / utilisateurs actifs, `activatedReferrals`, `activeUsers`, `shareIntents`, `personal` et `community` = `{ visits, signupsAttributed, activated }`) et `Kpis.retention` (`KpiRetention` : `timezone`, `d7Strict`, `d7to13`, chacun `{ cohort, retained, rate }`). `Kpis.funnel` porte désormais les 16 événements : pour les 5 événements v2, valeur de la base ou, à défaut, valeur déduite de `growth` (`session_completed` reste 0 tant que la base ne le ventile pas).
- 2026-12-09 · back · **Nouveau point d'accès** `GET /api/admin/audit` (admin seulement) + type `AdminAuditEntry` (`id`, `actorId`, `actorEmail`, `action`, `targetUserId`, `promoId`, `reportId`, `details`, `createdAt`).
- 2026-12-09 · back · `AdminReport` : champs additifs `eligibleReporters?`, `quarantinedUntil?`, `targetStatus?`. `GET /api/admin/reports` et `POST /api/admin/reports/{id}/resolve` sont **réservés à l'admin** (l'ambassadeur reçoit `403`, v1 : il avait accès à sa promo). `POST /api/reports` répond toujours `204` ; 3 signaleurs éligibles (compte ≥ 48 h) = quarantaine de 24 h (v1 : retrait automatique) ; plafond de 3 nouvelles cibles par 24 h (`429`).
- 2026-12-09 · back · `PushPayload.title` vaut `"Kudo"` (v1 : « Flamme ») ; une seule catégorie « nouveau Kudo » (`new_kudo`, remplace `flame_delivered`), texte générique, opt-in, un envoi par lot, heures calmes 22 h – 7 h, 2 par jour.
- 2026-12-09 · back · `GET /auth/callback` (Route Handler serveur, remplace la page cliente) : échange OAuth + garantie « même compte » (voir Conventions). `?auth_error=<code>` ajouté à l'URL de retour en cas d'échec. Demande au front : lire ce paramètre pour afficher une erreur explicite (`identity_already_exists` : « ce compte Google est déjà rattaché à un autre profil Kudo »).
- 2026-12-09 · back · Garde démo : le code `demo2026` répond `404` (lien inconnu) sur `GET /api/promos/by-invite/{code}` et `POST /api/join` lorsque `VERCEL_ENV=production`.
- 2026-12-09 · back · En-têtes de sécurité sur toutes les routes (`next.config.ts`) : CSP, HSTS, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`.
