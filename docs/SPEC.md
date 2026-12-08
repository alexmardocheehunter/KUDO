# Spec — Flamme, sondages de compliments (pilote campus)

Dec 8, 2026 · @Alex Mardochée

## Vision et objectif du pilote

Flamme (nom provisoire) est une application web où les étudiants d'une même promo votent anonymement pour des compliments, puis partagent leurs « flammes » en statut WhatsApp et sur TikTok. Le pilote doit prouver en 4 semaines que cette boucle fait venir de nouveaux étudiants sans publicité payante.

- **Hypothèse à valider** : un étudiant qui reçoit une flamme la partage, et ce partage fait inscrire ses camarades.
- **Objectif second** : constituer une audience de 18-29 ans, réutilisable pour les soirées jubensha et, plus tard, pour des partenariats.
- **Hors périmètre V1** : application native, monétisation, IA conversationnelle, API WhatsApp.

## Cible et règles de base

Le pilote vise uniquement les 18 ans et plus, inscrits dans une université, une grande école ou un BTS. Les lycées sont exclus en V1 : la principale application concurrente, NGL, a été interdite aux mineurs aux États-Unis après des abus ([Engadget](https://www.engadget.com/ngl-becomes-the-first-app-banned-from-hosting-minors-by-the-ftc-171524202.html)).

- **Unité de jeu = la promo** : établissement + filière + niveau + année (ex. Université FHB, Droit, L3, 2026-2027).
- **Contrôle d'âge** : case « J'ai 18 ans ou plus » à cocher à l'inscription, obligatoire pour jouer.
- **Seuil d'ouverture** : une promo s'ouvre à 20 inscrits (réglable). Avant, l'écran affiche le compteur et pousse à inviter.
- **Que du positif** : questions choisies dans une banque validée, aucun texte libre entre joueurs.
- **Gratuit** : aucune fonction payante pendant le pilote.

## Inscription et connexion sans friction

Le joueur joue d'abord et sécurise son compte ensuite : aucun mot de passe, aucun formulaire long, aucune connexion demandée avant le premier vote.

1. **Lien d'invitation** : la promo est déjà remplie (établissement, filière, niveau).
2. **Une seule question** : prénom affiché, garçon ou fille (un tap), case « J'ai 18 ans ou plus ».
3. **Compte anonyme créé en silence** (connexion anonyme de Supabase) : le joueur vote tout de suite.
4. **Après la première session** : fenêtre d'installation, puis fenêtre de notifications (section suivante).
5. **Le reste vient plus tard, au fil de l'usage** : la photo et le surnom de classe quand il veut, et la sécurisation du compte avec Google dès la première flamme reçue (« Ne perds pas tes flammes »).

**Le piège des navigateurs intégrés.** Un lien ouvert depuis TikTok ou Instagram s'affiche dans leur navigateur interne, où Google refuse la connexion (erreur `disallowed_useragent`, [Google Developers Blog](https://developers.googleblog.com/2021/06/upcoming-security-changes-to-googles-oauth-2.0-authorization-endpoint.html)). Règles :

- détecter ce navigateur intégré par son user agent ;
- y masquer le bouton Google et proposer « Ouvrir dans Chrome » ou « Ouvrir dans Safari » ;
- le compte anonyme fonctionne partout, donc le joueur peut toujours voter.

**Session permanente.** Le joueur ne se reconnecte jamais, sauf s'il vide son navigateur ou change de téléphone :

- jeton de rafraîchissement longue durée (Supabase), renouvelé à chaque visite ;
- invitation à installer l'application sur l'écran d'accueil après la première session ;
- un compte encore anonyme disparaît si le navigateur est vidé : d'où l'invitation à le sécuriser dès la première flamme.

**Pas de Facebook en V1** : Google suffit pour sécuriser le compte. Facebook ne s'ajoutera que si les tests montrent un vrai besoin.

## Installation, notifications et photo

L'installation et les notifications sont demandées par une fenêtre plein écran après la première session, puis à chaque ouverture tant qu'elles ne sont pas faites. Le navigateur ne permet pas de les imposer : c'est toujours le joueur qui accepte d'un clic.

**Installation sur l'écran d'accueil**

- **Android (Chrome)** : on capte la demande d'installation du navigateur ; notre fenêtre affiche « Ajouter Flamme à ton écran d'accueil », et un clic ouvre la vraie demande.
- **iPhone (Safari)** : aucune demande automatique n'existe. La fenêtre montre le geste en 2 images : Partager, puis « Sur l'écran d'accueil ».
- **Navigateur intégré (TikTok, Instagram)** : l'installation y est impossible. La fenêtre propose d'abord « Ouvrir dans Chrome » ou « Ouvrir dans Safari ».

**Notifications**

- **Notre fenêtre d'abord** : « Active les notifs pour savoir quand quelqu'un te choisit ». La vraie demande du navigateur n'apparaît qu'au clic sur « Activer ».
- **Pourquoi cet ordre** : un refus dans la demande du navigateur est définitif ; le joueur devrait ensuite aller dans les réglages de son téléphone.
- **iPhone** : les notifications ne fonctionnent qu'une fois l'application installée. L'ordre est donc toujours installation, puis notifications.
- **Insistance** : la fenêtre revient à chaque ouverture ; « Plus tard » la repousse jusqu'au lendemain. Tant que les notifications sont coupées, un bandeau rappelle « Tu as 2 flammes ! Active les notifs pour ne plus les rater ».
- **Option à tester** : réserver le détail des flammes (l'indice) aux joueurs qui ont activé les notifications.

**Photo de profil**

- Facultative, ajoutée ou changée à tout moment depuis le profil.
- Recadrée en carré et compressée sur le téléphone avant l'envoi, pour économiser la data.
- Vérifiée automatiquement avant publication (contenu inapproprié refusé).
- Visible seulement par les membres de la promo, à côté du prénom sur l'écran de sondage.

## Exigences mobile-first

Tout est conçu d'abord pour un téléphone Android d'entrée de gamme, en 3G ou 4G ; l'ordinateur passe en second.

- **Écran de référence** : 360 px de large, une action principale par écran, boutons à portée du pouce.
- **Légèreté** : pages rapides à charger, images compressées, peu de data consommée.
- **Suivi des étapes** : clic sur le lien, inscription, premier vote, installation, notifications acceptées, partage, retour à J+7.
- **Espace d'administration (web)** : gérer les questions, les promos et les ambassadeurs, traiter les signalements, suivre les indicateurs.
- **Nom de domaine** : court et facile à dire à l'oral.

## Parcours et écrans

La V1 tient en 8 écrans ; le joueur arrive sur un vote en moins d'une minute après le clic sur le lien.

| Écran | Ce qu'il montre | Action principale |
| --- | --- | --- |
| Accueil de promo | Nom de la promo, nombre d'inscrits, compteur avant ouverture | Rejoindre |
| Profil rapide | Prénom, garçon ou fille, case 18 ans ou plus | Commencer |
| Sondage | Question n/12, 4 prénoms, Mélanger, Passer | Choisir un prénom |
| Pause | Fin de session, compte à rebours avant la suivante | Inviter pour débloquer plus tôt |
| Mes flammes | Liste des compliments reçus avec l'indice (genre, filière, niveau) | Partager |
| Carte de partage | Image au format statut : compliment, promo, nombre de flammes | Partager en statut |
| Classement | Top 3 de la semaine par question, remis à zéro le lundi | Voir la question |
| Réglages | Photo de profil, sécuriser le compte, notifications, ne plus apparaître dans les sondages, signaler, bloquer, supprimer le compte | Sécuriser le compte |

## Mécanique des sondages et des flammes

Chaque session propose 12 questions positives ; chaque vote donne une flamme anonyme au prénom choisi.

- **Banque de questions** : 100 questions validées par Alex au lancement, en français avec une touche de nouchi, classées en 5 thèmes (style, humour, ambiance, ambition, entraide). Exemples : « Qui va devenir boss en premier ? », « Qui est le plus enjaillé de l'amphi ? », « Avec qui tu montes un business ? ».
- **Tirage des 4 prénoms** : membres actifs de la promo, sans le votant. Mélanger : une fois par question. Passer : autorisé sans limite.
- **Rythme** : 12 questions, puis une pause d'1 heure (réglable). Inviter un camarade débloque la session suivante tout de suite.
- **Flamme reçue** : le compliment + un indice (genre, filière, niveau du votant). Jamais son nom, et aucune option payante pour le révéler.
- **Équité** : chaque membre actif est proposé dans un nombre minimum de tirages par semaine, pour que personne ne reste à zéro flamme.
- **Classement** : top 3 par question et par semaine, remis à zéro chaque lundi.

## Limites et décisions de conception

Le jeu ne marche que si le votant reconnaît les 4 personnes proposées et ne devine pas qui l'a choisi. Chaque limite ci-dessous a une décision prise dès la V1.

| Limite | Risque | Décision V1 |
| --- | --- | --- |
| Qui peut être proposé | Afficher des camarades qui n'ont pas accepté de jouer | Seuls les inscrits de la promo apparaissent. Jamais de liste de classe importée. |
| Reconnaître la personne | « Awa K. » sans photo, ou deux Awa K. dans la promo | Prénom + initiale + photo si elle existe + surnom de classe facultatif (« Comment on t'appelle en classe ? »). Profil sans photo : rappel « Avec une photo, on te choisit plus ». |
| Grandes promos (amphis de plusieurs centaines) | On tire 4 inconnus, le vote n'a pas de sens | Bouton « Je ne connais pas » : la personne sort de tes tirages. Les tirages favorisent ceux que tu as marqués « Je connais » et ceux venus par ton lien. |
| Petites promos | Le seuil de 20 n'est jamais atteint | Après 7 jours sous le seuil, proposer d'ouvrir au niveau filière (toutes années) ou établissement. |
| Questions par genre (« le garçon le mieux habillé ») | Impossible de filtrer sans connaître le genre | Garçon ou fille demandé à l'inscription (un seul tap). Chaque question est marquée garçons, filles ou tous. |
| Thèmes sensibles | Questions de drague ou de physique : jalousies, rumeurs, couples, familles | Aucune question amoureuse ni sur le corps en V1. Style, humour, ambiance, ambition, entraide seulement. |
| Anonymat cassé en classe | Le voisin vote, ta notification arrive tout de suite : tu sais qui c'est | Flammes livrées par lots, plusieurs heures après le vote, jamais en direct. |
| Anonymat cassé par l'indice | « Une fille de L3 Droit » dans une promo de 3 filles | Indice du genre affiché seulement si la promo compte au moins 10 inscrits de ce genre. Sinon : « Quelqu'un de ta promo ». |
| Faux comptes et intrus | N'importe qui ouvre le lien et rejoint une promo | Lien par promo, diffusé par l'ambassadeur. Bouton « Cette personne n'est pas de ma promo » : 3 signalements = retrait, en attente de l'ambassadeur. |
| Usurpation | Un faux profil avec le prénom et la photo d'un camarade | Signalement « Faux profil » traité en priorité ; la vraie personne peut réclamer son nom. |
| Auto-votes par double compte | Un second compte vote pour le premier | Les votes d'un compte de moins de 48 h ne comptent pas dans le classement. Un seul compte par navigateur. |
| Concours de popularité | Ceux qui ne sont jamais choisis se sentent exclus | Seul le top 3 est public, jamais le bas du classement. Chacun ne voit que ses propres flammes. Tirages équitables. |
| Contacts du téléphone | Une application web ne peut pas lire le répertoire comme une app native | Le réseau d'amis se construit par les liens d'invitation et le bouton « Je connais », pas par les contacts. |
| Charge de modération | Alex seul face aux signalements | Ambassadeurs modérateurs de leur promo, file de signalements dans l'espace d'administration, retrait automatique au-delà de 3 signalements. |

## Partage et boucle virale

Le partage passe par le menu de partage du téléphone, sans API WhatsApp : un clic sur « Partager en statut », et l'image part vers WhatsApp, TikTok ou Instagram.

1. **Carte image** générée par le serveur au format statut (1080 × 1920) : compliment, promo, nombre de flammes, lien court.
2. **Bouton de partage** : menu de partage natif du navigateur avec l'image jointe. Repli si le téléphone ne le permet pas : télécharger l'image + lien `wa.me` avec un texte prêt.
3. **Lien d'invitation personnel** : chaque joueur a son lien, pour mesurer qui fait venir qui.
4. **Compteur d'ouverture partageable** : « 17/20 pour ouvrir L3 Droit », à poster pour remplir la promo.
5. **Récompense d'invitation** : chaque camarade inscrit débloque une session immédiate.

La boucle : vote, flamme reçue, carte partagée, ami qui clique, inscription dans sa promo, nouveau vote.

## Notifications et relances honnêtes

Flamme n'envoie jamais de faux vote ni de faux message : chaque message de l'application est signé « Flamme ». NGL a été condamnée à 5 millions de dollars pour avoir envoyé de faux messages présentés comme venant d'amis ([Engadget](https://www.engadget.com/ngl-becomes-the-first-app-banned-from-hosting-minors-by-the-ftc-171524202.html)).

Messages autorisés, toujours signés Flamme :

- « Ta promo a 3 nouveaux inscrits »
- « Nouvelle session disponible »
- « Le classement de la semaine est sorti »
- « Flamme de bienvenue de l'équipe Flamme » : un compliment de l'équipe, clairement présenté comme tel

Règles d'envoi :

- canal : notifications web (fiables sur Android ; sur iPhone seulement si l'application est ajoutée à l'écran d'accueil) et pastille dans l'application ;
- 2 notifications par jour au maximum ;
- désactivables dans les réglages.

## Acquisition : ambassadeurs et TikTok

Le lancement passe par les étudiants, pas par l'administration : les délégués de classe deviennent ambassadeurs de leur promo.

- **Ambassadeurs** : délégués et étudiants influents, trouvés dans le réseau d'Alex. Un ambassadeur par promo.
- **Kit ambassadeur** : lien de sa promo, visuel à poster en statut, modèle de vidéo TikTok de 20 secondes.
- **Récompense** : badge « Fondateur de promo » visible dans l'application, place prioritaire à la première soirée jubensha.
- **TikTok** : vidéos d'Alex et des ambassadeurs, du type « on a testé ce jeu dans notre promo », avec les réactions des étudiants.
- **Lancement simultané** : 3 à 5 établissements, 2 promos chacun, la même semaine.

* [ ] Lister 10 délégués ou étudiants influents dans 5 établissements
* [ ] Préparer le kit ambassadeur
* [ ] Tourner la vidéo TikTok de lancement

## Architecture technique

La V1 repose sur deux services : une application web Next.js hébergée sur Vercel, et Supabase pour la connexion, la base de données et le stockage des images.

&#91;embedded content: architecture V1 · 4 composants\]

Le téléphone ne parle qu'à l'application ; l'application lit et écrit dans Supabase et y dépose les cartes de partage générées.

| Table | Contenu |
| --- | --- |
| users | Prénom affiché, photo, genre, confirmation 18 ans ou plus, compte anonyme ou lié à Google, notifications activées ou non, application installée ou non |
| promos | Établissement, filière, niveau, année, seuil d'ouverture, ouverte ou non |
| memberships | Lien joueur et promo, rôle (joueur, ambassadeur) |
| questions | Texte, thème, active ou non |
| sessions | Joueur, date, questions servies |
| votes | Votant, question, prénom choisi, promo, date |
| flames | Destinataire, question, indice, partagée ou non |
| invites | Lien, parrain, inscrits venus par ce lien |
| reports | Signalements, blocages, retraits des sondages |

**Rôle de l'IA** : aucune IA dans le jeu en V1. Usage interne seulement : Claude propose des questions candidates, Alex les valide avant publication. Modération automatique des photos de profil et filtrage des prénoms injurieux.

**Coûts** : les offres gratuites de Vercel et Supabase devraient suffire au pilote ; leurs limites sont à vérifier avant le lancement.

## Sécurité, modération et données personnelles

Le design empêche le harcèlement à la source : sans texte libre, il n'y a rien de blessant à modérer entre joueurs.

- **Pas de texte libre** : seules les questions validées circulent.
- **Prénoms affichés filtrés** : liste de mots interdits à l'inscription.
- **Contrôle laissé au joueur** : signaler, bloquer, « ne plus apparaître dans les sondages », supprimer le compte et ses données.
- **Données minimales** : prénom affiché, promo, genre, surnom de classe facultatif, photo facultative visible seulement par la promo. Aucun numéro de téléphone.
- **Cadre légal** : la loi ivoirienne n° 2013-450 sur les données personnelles s'applique. Le traitement est à déclarer à l'ARTCI, et un hébergement hors du pays doit être justifié ([Kolonell](https://kolonell.com/fr/blog/chatbot-ia-service-client-b2b-abidjan-cout-2026)). Point à faire valider par un juriste.
- **Pages obligatoires** : conditions d'utilisation, politique de confidentialité, page de suppression des données.

## Indicateurs du pilote

Au bout de 4 semaines, le pilote est réussi si la boucle de partage fait venir plus de la moitié des nouveaux inscrits. Les cibles ci-dessous sont des hypothèses de départ, à ajuster après la première semaine.

| Indicateur | Cible | Seuil d'arrêt |
| --- | --- | --- |
| Promos ouvertes (20 inscrits et plus) | 10 | Moins de 3 |
| Joueurs ayant partagé au moins une carte | 20 % | Moins de 5 % |
| Nouveaux inscrits venus d'un lien partagé | Plus de 50 % | Moins de 20 % |
| Joueurs revenus 7 jours après l'inscription | 30 % | Moins de 10 % |
| Inscrits venus par joueur (coefficient viral) | 0,5 et plus | Moins de 0,1 |
| Temps entre le clic et le premier vote | Moins d'1 minute | Plus de 3 minutes |

## Feuille de route

Chaque étape ne démarre que si la précédente atteint ses cibles.

1. **V1 (2 à 3 semaines de développement)** : les 8 écrans, connexion anonyme puis Google et Facebook, cartes de partage, 100 questions, tableau de bord simple pour suivre les indicateurs.
2. **Pilote (4 semaines)** : 3 à 5 établissements, ambassadeurs, vidéos TikTok. Passage à l'étape suivante seulement si les cibles du tableau des indicateurs sont atteintes.
3. **V2** : ajout d'amis hors de la promo, saisons de questions, classements entre promos et entre écoles.
4. **Pont vers le jubensha** : bannière « Soirée enquête de ta promo », places prioritaires pour les ambassadeurs.
5. **Monétisation, plus tard** : questions sponsorisées par des marques, partenariats avec des écoles et des applications qui veulent toucher les jeunes, cartes de partage premium. Jamais de paiement pour révéler qui a voté.
