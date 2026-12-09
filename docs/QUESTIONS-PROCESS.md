# Questions : audit et processus d'ajout

## Décisions appliquées (audit des 100 questions)

- Critères : formulation positive, français naturel (touche ivoirienne quand elle sert), compréhension immédiate, aucune sexualisation ni question amoureuse,
  aucune comparaison dévalorisante du corps ou de caractéristiques personnelles, ton adapté à une communauté adulte.
- Résultat : les 100 questions sont conservées. Les **16 questions ciblées par genre** (n° 2, 3, 7, 8, 14, 15, 19, 20, 33, 34, 53, 54, 75, 76, 96, 97) sont reformulées
  en questions neutres, public « Tous ». Quand deux versions (garçon/fille) devenaient identiques, la seconde a été réécrite pour garder une question distincte
  (ex. n° 3 « Qui a le plus de goût dans sa façon de s'habiller ? », n° 54 « Qui lance la danse dès que la musique démarre ? »).
- Les 100 restent **inactives** : aucune activation automatique. L'admin les active une par une (espace admin > Questions) après validation.
- Le vocabulaire reste celui du pilote étudiant (amphi, promo, fac, révisions). Pour d'autres types de communautés (associations, équipes), prévoir un jeu de questions
  génériques dédié avant d'ouvrir ces communautés ; rien n'est hardcodé côté code (les questions sont des données).

## Source de vérité

`supabase/seed/questions-candidates.json` → `node supabase/seed/build-questions.mjs` génère `questions-candidates.sql` et `docs/QUESTIONS-A-VALIDER.md`.
Ne jamais modifier les fichiers générés à la main.

## Stock et répétitions

Un joueur actif consomme environ 36 questions par jour (3 sessions de 12). Avec 100 questions, les répétitions apparaissent vers J+3.
Le sélecteur (`fl_pick_questions`) préfère les questions non utilisées depuis 7 jours, mais **ne bloque jamais** une session si le stock inédit est épuisé : il rejoue alors les moins récentes.
Un ajout de 50 questions (150 au total) retarde les répétitions sans les supprimer pour les joueurs les plus actifs ; viser 150 avant la semaine 2, puis 250+ avant la semaine 3.

## Processus d'ajout de 50 questions validées (à finir avant la semaine 2 du pilote)

1. **J-10** : rédiger 60 candidates (10 % de marge) dans `questions-candidates.json` (thèmes `style`, `humour`, `ambiance`, `ambition`, `entraide`, `audience: "all"`), en équilibrant les 5 thèmes (≈ 10 par thème).
2. **Relecture** avec la grille ci-dessus (une personne ne relit pas ses propres questions). Écarter toute question qui classe des personnes sur l'apparence physique.
3. `node supabase/seed/build-questions.mjs`, relire `docs/QUESTIONS-A-VALIDER.md`, cocher OK/rejeté.
4. **Chargement sans redéploiement** : l'admin importe les questions validées par lot (`POST /api/admin/questions`, `{ items: [...] }`, doublons ignorés, créées inactives).
5. **Activation** par l'admin question par question (chaque activation est journalisée). Ne pas activer plus de 25 questions d'un coup, pour observer les réponses des joueurs.
6. **Contrôle** : la veille du jour 8, vérifier dans l'espace admin que le stock actif inédit couvre au moins 3 jours.
