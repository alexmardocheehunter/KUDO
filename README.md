# Kudo

Kudo : plateforme de reconnaissance sociale pour les communautés (pilote : promotions étudiantes, 18 ans et plus). On vote pour des
prénoms, on reçoit des Kudos (compliments anonymes), on les partage en statut WhatsApp ou TikTok. Mobile d'abord (écran de référence : 360 px).
Plan et décisions de la finalisation : `docs/KUDO-PLAN.md` ; rapport des agents : `docs/KUDO-HANDOFF.md`.

- **Front** : Next.js 16 (App Router, Cache Components), React 19, Tailwind 4, TypeScript. Interface en français, thème **clair
  (beige) par défaut**, sombre en option. PWA (installation, notifications push).
- **Back** : routes `src/app/api/*` + Supabase (base, authentification, stockage). Hébergement visé : Vercel.
- **Contrat front / back** : `docs/CONTRACT.md` et `src/lib/contracts/types.ts`.

## Prérequis

- Node.js 20.9 ou plus récent, npm.
- Pour le mode réel seulement : un projet Supabase et des clés VAPID (voir `docs/BACKEND.md`).

## Démarrer

```bash
npm i
```

### Mode simulé (sans Supabase)

Tout le front tourne contre un faux serveur dans le navigateur (l'état est gardé dans `localStorage`). Idéal pour voir les
écrans ou travailler sur l'interface.

```bash
NEXT_PUBLIC_API_MOCKS=1 npm run dev
```

Ouvre `http://localhost:3000/j/fhb-droit-l3` (promo à 17/20 qui s'ouvre toute seule) ou `/j/esatic-rt-l3` (promo ouverte).
L'espace admin est sur `/admin` (bouton « Entrer en mode démo »). Détails, paramètres de débogage et codes de démo :
`docs/FRONTEND.md`.

### Mode réel

```bash
cp .env.example .env.local   # puis remplir (Supabase, VAPID, ADMIN_EMAILS, CRON_SECRET)
npm run dev
```

Mise en place de Supabase, des variables et du déploiement : `docs/BACKEND.md`.

## Scripts

| Commande | Rôle |
| --- | --- |
| `npm run dev` | Serveur de développement |
| `npm run build` / `npm start` | Build de production et serveur |
| `npm run lint` | ESLint |
| `npx tsc --noEmit` | Vérification des types |
| `npm run test:backend` | Tests du back (Vitest) |

## Arborescence

```
src/app/            Routes : (app) joueur, j/[code] invitation, admin, pages légales, api/ (back), mock/ (aperçus simulés)
src/components/     ui/ (design system), app/ (écrans du joueur), admin/, legal/
src/lib/api/        Client HTTP typé, endpoints, mode simulé (mock/), endpoints admin (admin.ts)
src/lib/ui/         Thème, plateforme, PWA, partage, image, suivi
src/lib/share-card/ Cartes de partage 1080×1920 et aperçu de lien (satori / next/og)
src/lib/contracts/  Types partagés front / back
src/lib/server/     Logique serveur (back)
public/             manifest, service worker, icônes, page hors ligne
supabase/           Migrations, tâche planifiée, jeu de données
docs/               SPEC, CONTRACT, FRONTEND, BACKEND, BRANDING, captures d'écran
```

## Documentation

- `docs/SPEC.md` : la spécification du pilote.
- `docs/FRONTEND.md` : routes, composants, mode simulé, décisions, poids du JS.
- `docs/BACKEND.md` : API, base, variables d'environnement, déploiement.
- `docs/CONTRACT.md` : le contrat entre front et back (avec son changelog).
- `docs/BRANDING.md` : identité visuelle et jetons de design.
