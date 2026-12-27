# 0014 — Le client est découpé par écran, autour d'un état partagé unique

- **Statut** : Acceptée
- **Date** : 27/12/2026
- **Décideur** : Pierre (directive : « découpe main.ts »)

## Contexte

`src/main.ts` faisait 8 696 lignes : tous les écrans, la boucle, les entrées,
le compte, la fin de partie. 86 variables de premier niveau y étaient lisibles
et modifiables de partout, et rien ne disait lesquelles l'étaient vraiment. Un
écran ne se lisait pas sans faire défiler les autres, et une dizaine de
commentaires décrivaient une fonction déplacée depuis à des centaines de lignes de là.

L'ADR 0010 prévoit de migrer les écrans vers React un par un. Ce n'est pas
possible tant qu'un écran n'a pas de frontière.

## Décision

- **`src/app/`** porte le client, un module par écran ou par sujet (34
  modules). `src/main.ts` ne garde que la séquence de démarrage, 200 lignes.
- **`src/app/etat.ts`** porte l'objet `jeu` : les 25 variables que plusieurs
  modules écrivent (l'écran, la partie, ce qui l'a lancée). Ce qu'un seul
  module écrit reste chez lui, et un voisin qui doit le changer appelle une
  fonction (`oublieVitrine`, `oublieRival`, `reserveEnBas`).
- **`src/app/socle.ts`** crée une fois le terrain, le HUD et l'accès au DOM.
- Les modules **s'appellent en rond** (un écran lance une partie, la partie
  revient à l'écran), et c'est admis : seulement **à l'appel**, jamais pendant
  le chargement. Le socle et l'état n'importent aucun autre module d'`app/`.
- **Aucun comportement n'a changé.** Le découpage a été fait par un script qui
  suit les noms avec le vérificateur de types de TypeScript, pas à la main.

## Vérification

Instruction par instruction, commentaires et imports retirés : les 370
instructions hors état partagé sont identiques avant et après, les 25 variables
sont devenues un objet. Les 100 écouteurs sont tous posés, une fois chacun.
1 708 tests, 33 vérifications dans un vrai navigateur, 187 sur les salons.

## Conséquences

- **Poids** : +1,5 Ko gzip sur le paquet principal (196,9 → 198,4, plafond
  199). Un champ d'objet garde son nom à la minification, une variable non. Le
  prochain ajout devra donc relever le plafond, avec sa raison.
- **`src/main.ts` importe aussi des modules qu'il n'utilise pas** : ils posent
  leurs écouteurs en se chargeant. En retirer un rend des boutons muets.
- **Un test de source lit tout le client** par `tests/helpers/client.ts`, qui
  relève le dossier : une fonction peut changer de module sans le casser.
- Ce qui le garde, dans `tests/architecture.test.ts` : seul `entry.tsx` importe
  `main.ts` ; rien hors du client n'importe `src/app/` ; chaque module est
  chargé ; aucun ne lit un voisin pendant son chargement.
- **Pas fait** : `finishRun` (`fin.ts`) et `loop` (`boucle.ts`) restent de très
  longues fonctions, et `src/multi.ts` n'est pas découpé. Les scinder change du
  code, pas seulement sa place.

## Alternatives écartées

- **Un état par module, avec des accesseurs** pour chaque variable partagée :
  une cinquantaine de fonctions d'une ligne pour dire la même chose.
- **Supprimer tous les cycles** en passant les fonctions en paramètre : il
  aurait fallu réécrire la navigation en même temps que la déplacer, et un test
  rouge n'aurait plus dit lequel des deux avait cassé.

## Références

ADR 0002 (moteur pur), 0010 (React par étranglement) ; `CLAUDE.md` §4 et §12.
