# 0013 — Le catalogue vit en base ; le code le lit dans un module généré au build

- **Statut** : Acceptée
- **Date** : 16/12/2026
- **Décideur** : Pierre (directive : « je ne veux pas que regle, carte etc
  recopie des constantes du code, je veux que ce soit stocké en base puis
  utilisé par le code »). Deux choix tranchés par lui parmi ceux proposés :
  lecture **à la construction** (et non au démarrage), et **données
  seulement** dans la table des règles (le jugement reste du code).

## Contexte

Les tables `regle`, `carte`, `chapitre`, `skin` (ADR 0011) étaient un MIROIR
du code : `ONE_RULES`, `CHAPITRES`, `SKINS` et les tables de textes de
`src/i18n.ts` faisaient foi, et `tests/migrations` vérifiait que le
remplissage de la base les recopiait. `regle` ne portait que `code`, `piege`
et `maintien`.

Trois contraintes du projet interdisent au jeu de LIRE la base pendant une
partie, et elles ont été rappelées avant de décider :

1. **Une règle n'est pas que de la donnée.** `forbids`, `judge`, `transform`
   sont des fonctions ; LE MENTEUR, L'ÉCLAIR, LA SECONDE ou LE GAUCHER ont un
   comportement propre qui ne se paramètre pas.
2. **Le jeu ne dépend jamais de la base** (décision n°12) : il se joue sans
   compte et hors ligne, et le serveur de salons Fly n'a pas de base.
3. **Tout le monde joue le même catalogue au même instant** (décision n°3) :
   client, rejeu `verifyRun` sur Vercel et salons sur Fly. Un catalogue lu au
   démarrage changerait sous un onglet resté ouvert — la panne du 30/09
   (front et salons désaccordés), en pire. `VERSION_CONTENU` se calcule sur le
   catalogue : le modifier en base sans le savoir couperait la comparabilité
   des scores.

## Décision

1. **La base est la source des DONNÉES du catalogue.** Migration
   `2_catalogue_en_base` : `regle` gagne `ordre`, `nom_fr`/`nom_en`,
   `brief_fr`/`brief_en`, `brief_court_fr`/`brief_court_en`, remplis À
   L'IDENTIQUE depuis le code du jour, avec leurs CHECK (brief court ≤ 31
   caractères : la largeur mesurée du bandeau à 375 px). `carte.image`,
   `chapitre.numero` et `skin` (`prix`, `ordre`) l'étaient déjà.
2. **Le code lit un module GÉNÉRÉ, commité.** `npm run catalogue:genere`
   (`scripts/catalogue.mjs`) lit la base (`DIRECT_URL`, sinon
   `DATABASE_URL`) et écrit `src/engine/catalogue.genere.ts`, pur, stable
   octet pour octet. Le moteur, l'i18n, le parcours, la boutique et les images
   de cartes en dérivent. Commité parce que le build Vercel, l'image Fly et la
   CI doivent tous le lire SANS accès à la base — et que chaque changement de
   catalogue doit se relire dans un diff.
3. **Le comportement reste du code, rattaché au `code`** (`COMPORTEMENTS`,
   `src/engine/rules/index.ts`). Une ligne en base sans comportement fait
   échouer le chargement du moteur ; un style sans dessin ne compile pas
   (`TERRAINS: Record<SkinId, …>`, `SkinId` dérivé du catalogue).
4. **Changer le catalogue = une migration, puis la régénération.** Ainsi
   chaque environnement (prod, CI, poste) reçoit le même catalogue par le même
   chemin que le schéma.

## Conséquences

- La CI refuse un module qui ne correspond plus aux migrations (job « base »,
  `npm run catalogue:verifie` ; et `tests/depot-contrat.test.ts` sur
  PostgreSQL). `tests/catalogue.test.ts` garde la couture données ↔
  comportement sans base.
- `regle.ordre` est du JEU (« le suivant du catalogue » des remplaçants
  d'appareil, mélange des salons) : le changer change des parties.
- Une modification faite À LA MAIN dans l'éditeur de Supabase n'atteint pas le
  jeu tant qu'elle n'est pas régénérée, et la CI la contredira tant qu'elle
  n'est pas dans une migration. C'est le prix de la reproductibilité.
- Hors périmètre, délibérément : `mode_jeu` et `mode_jeu_regle` ne sont lus
  par aucun code (le pool d'un salon se décide sur l'appareil, en code) ; les
  noms affichés des styles restent dans l'i18n. Les y mettre est une ligne de
  plus dans le générateur, le jour où un besoin le demande.
- Mesuré : catalogue joué identique avant/après (règles, ordre, textes FR/EN,
  chapitres, styles), `VERSION_CONTENU` inchangée (`bi44iq`), 1 433 tests
  verts, e2e des salons 166/166.

## Avenant (16/12/2026) : les règles de SALON aussi

Directive de Pierre : « je veux que les nouvelles règles soient stockées en
base, rien dans le code ». Les huit règles de salon (LA RANCUNE et les sept
de `rules/salon.ts`) entrent dans `regle` par la migration 4, avec une
colonne `salon` qui les tient HORS du solo : le générateur les écrit dans une
liste à part (`REGLES_SALON_CATALOGUE`), donc `ONE_RULES`, le run du jour, le
carnet et `VERSION_CONTENU` n'en savent rien. Même partage que les seize :
données en base, comportement en code ; une ligne sans comportement (ou
l'inverse) fait tomber `tests/catalogue.test.ts`.

LA RANCUNE porte sa cible dans son identifiant : ses briefs sont des
GABARITS (`{forme}`, `{FORME}`), composés à l'affichage avec le nom de la
forme. Les noms des formes et les messages de mort (`motifs.ts`) restent du
code, pour les vingt-quatre règles : ce sont le vocabulaire du jeu, pas des
données de règle. Mesuré : affichage FR/EN, noms, pièges, pools de salon et
`VERSION_CONTENU` identiques au caractère près avant/après.
