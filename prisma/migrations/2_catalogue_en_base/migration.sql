-- ===================================================================
-- 2 — LE CATALOGUE DES RÈGLES VIT EN BASE (directive de Pierre, 16/12/2026)
--
-- Jusqu'ici la table `regle` ne portait que `code`, `piege` et `maintien` :
-- un MIROIR du code, que `tests/migrations` comparait à `ONE_RULES`. Le sens
-- s'inverse. La base devient la source des DONNÉES du catalogue — ordre, nom
-- et brief dans les deux langues, brief court du bandeau — et le code les lit
-- dans un module GÉNÉRÉ depuis elle (`npm run catalogue:genere`, ADR 0013).
--
-- Ce qui RESTE du code : le comportement (`forbids`, `judge`, `transform`),
-- rattaché au `code`. Une fonction ne se range pas dans une table.
--
-- ⚠️ `ordre` N'EST PAS DÉCORATIF. Il reproduit l'ordre de `ONE_RULES`, dont
-- dépendent les remplaçants d'appareil (`withoutHold`, `withoutLetters`, « le
-- suivant du catalogue ») et le mélange des règles en salon. Le changer
-- change des parties : c'est une décision de jeu, pas de présentation.
--
-- ⚠️ `brief_court` est borné à 31 caractères : c'est la largeur MESURÉE de la
-- ligne du bandeau à 375 px (src/i18n.ts, « LE BRIEF COURT »). Au-delà, le
-- bandeau coupe la phrase en plein mot. La base refuse plutôt que l'écran.
--
-- Valeurs reprises À L'IDENTIQUE de `src/i18n.ts` (NOMS, BRIEFS,
-- BRIEFS_COURTS) et de l'ordre de `ONE_RULES` au moment de la migration.
-- ===================================================================

alter table "regle"
  add column "ordre"          smallint,
  add column "nom_fr"         text,
  add column "nom_en"         text,
  add column "brief_fr"       text,
  add column "brief_en"       text,
  add column "brief_court_fr" text,
  add column "brief_court_en" text;

update "regle" r set
  "ordre" = v.ordre,
  "nom_fr" = v.nom_fr, "nom_en" = v.nom_en,
  "brief_fr" = v.brief_fr, "brief_en" = v.brief_en,
  "brief_court_fr" = v.brief_court_fr, "brief_court_en" = v.brief_court_en
from (values
  ('sang', 0,
   'LE SANG', 'THE BLOOD',
   'Ne clique jamais sur du rouge. Une consigne finira par te le demander.',
   'Never click on red. Sooner or later an order will ask you to.',
   'Jamais de rouge', 'Never red'),
  ('azur', 1,
   'L''AZUR', 'THE AZURE',
   'Ne clique jamais sur du bleu. Une consigne finira par te le demander.',
   'Never click on blue. Sooner or later an order will ask you to.',
   'Jamais de bleu', 'Never blue'),
  ('pointe', 2,
   'LA POINTE', 'THE SPIKE',
   'Ne clique jamais un triangle, même quand la consigne le désigne.',
   'Never click a triangle, even when the order points at one.',
   'Jamais de triangle', 'Never a triangle'),
  ('roue', 3,
   'LA ROUE', 'THE CIRCLE',
   'Ne clique jamais un rond, même quand la consigne le désigne.',
   'Never click a circle, even when the order points at one.',
   'Jamais de rond', 'Never a circle'),
  ('solitaire', 4,
   'LE SOLITAIRE', 'THE LONER',
   'Ne clique jamais une forme seule de son genre à l''écran. Compte avant d''agir.',
   'Never click a shape that is alone of its kind on screen. Count before you act.',
   'Jamais une forme unique', 'Never a lone shape'),
  ('angles', 5,
   'LES ANGLES', 'THE CORNERS',
   'Ne clique jamais dans les quatre coins. Ils sont hachurés.',
   'Never click the four corners. They are hatched.',
   'Jamais dans les coins', 'Never the corners'),
  ('voyelle', 6,
   'LA VOYELLE', 'THE VOWEL',
   'Ne tape jamais A E I O U Y, même si la consigne l''exige.',
   'Never type A E I O U Y, even if the order demands it.',
   'Jamais A E I O U Y', 'Never A E I O U Y'),
  ('colosse', 7,
   'LE COLOSSE', 'THE COLOSSUS',
   'Ne clique jamais la plus grosse forme de l''écran. Repère-la avant d''agir.',
   'Never click the biggest shape on screen. Spot it before you act.',
   'Jamais la plus grosse', 'Never the biggest'),
  ('gaucher', 8,
   'LE GAUCHER', 'THE SOUTHPAW',
   'Ne clique jamais la première colonne. Elle est hachurée, aucun clic n''y est toléré.',
   'Never click the first column. It is hatched, and no click is tolerated there.',
   'Jamais la premiere colonne', 'Never the first column'),
  ('seconde', 9,
   'LA SECONDE', 'THE BEAT',
   'N''agis jamais dans les 400 premières millisecondes d''une manche. Attends.',
   'Never act in the first 400 milliseconds of a round. Wait.',
   'Rien avant 400 ms', 'Nothing before 400 ms'),
  ('eclair', 10,
   'L''ÉCLAIR', 'THE FLASH',
   'La consigne ne s''affiche qu''un instant, puis disparaît. Lis vite, retiens.',
   'The order shows for an instant, then vanishes. Read fast, remember.',
   'La consigne s''efface', 'The order vanishes'),
  ('menteur', 11,
   'LE MENTEUR', 'THE LIAR',
   'Une consigne sur cinq est fausse et se corrige après un instant. Ne te fie pas au premier regard.',
   'One order in five is false and corrects itself after a moment. Do not trust the first glance.',
   'Une consigne sur cinq ment', 'One order in five lies'),
  ('daltonien', 12,
   'LE DALTONIEN', 'THE INK',
   'Les noms de couleur s''affichent dans la mauvaise couleur. Lis le mot, ignore l''encre.',
   'Colour names appear in the wrong colour. Read the word, ignore the ink.',
   'Les noms mentent sur la couleur', 'Colour names lie'),
  ('jumeau', 13,
   'LE JUMEAU', 'THE TWIN',
   'Chaque action doit être faite deux fois de suite. Une seule ne compte pas.',
   'Every action must be done twice in a row. Once does not count.',
   'Chaque geste deux fois', 'Every move twice'),
  ('acceleration', 14,
   'L''ACCÉLÉRATION', 'THE RUSH',
   'Tout va 30 % plus vite, du début à la fin. Aucun interdit, juste moins de temps.',
   'Everything runs 30 % faster, start to finish. Nothing forbidden, just less time.',
   '30 % plus vite', '30% faster'),
  ('mainGauche', 15,
   'LA MAIN GAUCHE', 'THE OFF HAND',
   'Garde ESPACE enfoncée du début à la fin. Joue avec la souris et l''autre main.',
   'Hold SPACE down from start to finish. Play with the mouse and your other hand.',
   'Garde ESPACE enfoncee', 'Hold SPACE down')
) as v(code, ordre, nom_fr, nom_en, brief_fr, brief_en, brief_court_fr, brief_court_en)
where r."code" = v.code;

-- Une règle en base qu'aucune ligne ci-dessus n'a remplie ferait échouer le
-- `set not null` qui suit : c'est voulu, la migration s'arrête au lieu de
-- laisser une règle sans nom.
alter table "regle"
  alter column "ordre"          set not null,
  alter column "nom_fr"         set not null,
  alter column "nom_en"         set not null,
  alter column "brief_fr"       set not null,
  alter column "brief_en"       set not null,
  alter column "brief_court_fr" set not null,
  alter column "brief_court_en" set not null,
  add constraint "regle_ordre_positif" check ("ordre" >= 0),
  add constraint "regle_noms" check (length("nom_fr") between 1 and 24 and length("nom_en") between 1 and 24),
  add constraint "regle_briefs" check (length("brief_fr") between 1 and 160 and length("brief_en") between 1 and 160),
  add constraint "regle_briefs_courts" check (length("brief_court_fr") between 1 and 31 and length("brief_court_en") between 1 and 31);

create unique index "regle_ordre_key" on "regle"("ordre");
