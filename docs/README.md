# Flamme — organisation du dépôt (pilote campus)

Application web **Next.js 16 (App Router, TypeScript, Tailwind 4)** + **Supabase** (auth anonyme, Postgres, Storage), hébergée sur Vercel.
Une seule application ; le front et le back vivent dans le même projet, séparés par des **zones de propriété**.

## Documents

| Fichier | Contenu |
| --- | --- |
| `SPEC.md` | Spécification complète du produit (source de vérité fonctionnelle) |
| `BRANDING.md` + `reference-branding-dark.jpg` | Identité visuelle clair/sombre |
| `CONTRACT.md` + `../src/lib/contracts/types.ts` | Contrat d'API front ↔ back |
| `FRONTEND.md`, `BACKEND.md` | Notes de chaque agent (à tenir à jour) |

## Zones de propriété (un agent n'écrit que dans sa zone)

**Back-end** :
`supabase/**` · `src/app/api/**` · `src/lib/server/**` · `src/lib/supabase/server.ts`, `admin.ts` · `src/proxy.ts` (rafraîchissement de session ; Next 16 a renommé `middleware` en `proxy`) ·
`vercel.json` · `.env.example` · `tests/backend/**` · `docs/BACKEND.md`

**Front-end** :
`src/app/**` **sauf** `src/app/api/**` · `src/components/**` · `src/lib/api/**` (client typé + données simulées) · `src/lib/share-card/**` · `src/lib/ui/**` · `src/lib/inapp-browser.ts` · `public/**` (manifest, `sw.js`, icônes, polices) · `docs/FRONTEND.md`

**Partagé (modifications minimes et additives)** : `src/lib/contracts/types.ts`, `docs/CONTRACT.md` (+ Changelog), `package.json`/`package-lock.json` (ajout de dépendances seulement : réessayer si le verrou est pris), `docs/README.md`.

## Règles communes

1. **Next.js 16** : ce n'est pas la version que tu connais. Lire le guide concerné dans `node_modules/next/dist/docs/` avant d'écrire du code (cf. `AGENTS.md`).
2. **Pas de git** : ne lancer aucune commande `git`. L'orchestrateur commit.
3. **Pas de service distant** : ne rien créer ni modifier sur Supabase, Vercel ou autre service externe (pas d'outils MCP Supabase/Vercel). Tout est local et versionné. Aucun secret en clair ; `.env.example` avec des valeurs factices.
4. **Réseau** : seuls les registres de paquets (npm) sont accessibles. Le build ne doit dépendre d'aucun téléchargement externe (pas de `next/font/google`).
5. **`next dev` / `next build`** : réservés au **front** (un seul processus sur `.next`). Le back vérifie avec `npx tsc --noEmit` et ses tests.
6. **Langue** : interface en français ; code, noms techniques et commentaires de code en anglais ou français, mais cohérents.
7. **Mobile d'abord** : référence 360 px, Android d'entrée de gamme, 3G/4G. Pages légères, images compressées.
8. **Rapport final** (≤ 250 mots) : ce qui est fait, ce qui manque, hypothèses prises, écarts au contrat, commandes pour lancer/tester.
