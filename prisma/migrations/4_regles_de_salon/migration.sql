-- LES RÈGLES DE SALON ENTRENT EN BASE (directive de Pierre, 16/12/2026 :
-- « je veux que les nouvelles règles soient stockées en base, rien dans le
-- code »).
--
-- Les huit règles du kanban — LA RANCUNE (PR #46) et les sept de
-- `rules/salon.ts` (PR #47) — portaient leurs noms, leurs briefs et leur
-- drapeau de piège dans le code. Elles rejoignent `regle`, comme les seize
-- du catalogue (ADR 0013). Leur COMPORTEMENT (`judge`, `forbids`,
-- `transform`) reste du code, rattaché au `code`, comme pour les seize.
--
-- ⚠️ `salon` est la colonne qui les tient HORS DU SOLO. Une règle de salon
-- n'entre ni dans `ONE_RULES`, ni dans le run du jour, ni dans
-- `VERSION_CONTENU`, ni dans le carnet : le module généré les range dans une
-- autre liste (`REGLES_SALON_CATALOGUE`). Ouvrir l'une d'elles au solo reste
-- une décision — elle ferait repartir les records d'entraînement affichés
-- d'une clé neuve.
--
-- ⚠️ LA RANCUNE porte sa cible dans son identifiant (`rancune:rond`) : ses
-- briefs sont des GABARITS, `{forme}` et `{FORME}` (en capitales, comme le
-- mot qu'on cherche des yeux) remplacés à l'affichage par le nom de la forme.
-- Le CHECK de longueur du brief court porte sur le gabarit : composé, le plus
-- long (« Rancune : jamais de triangle ») fait 28 caractères.
--
-- `ordre` reprend l'ordre du pool : il est du jeu (le mélange des salons lit
-- les règles dans cet ordre).

alter table "regle" add column "salon" boolean not null default false;

comment on column "regle"."salon" is
  'Règle de salon seulement : hors du solo, du run du jour, de VERSION_CONTENU et du carnet.';

insert into "regle"
  ("code", "piege", "maintien", "salon", "ordre",
   "nom_fr", "nom_en", "brief_fr", "brief_en", "brief_court_fr", "brief_court_en")
values
  ('rancune', true, false, true, 16,
   'LA RANCUNE', 'THE GRUDGE',
   'Ne clique jamais un {FORME}. Chaque vie perdue change ta rancune : la forme qui te l''a coûtée devient l''interdite.',
   'Never click a {FORME}. Every life you lose changes your grudge: the shape that cost it becomes the forbidden one.',
   'Rancune : jamais de {forme}', 'Grudge: never a {forme}'),
  ('miroir', false, false, true, 17,
   'LE MIROIR', 'THE MIRROR',
   'Gauche veut dire droite, et l''inverse. Le plus gros veut dire le plus petit. Fais ce que dit le miroir.',
   'Left means right, and right means left. The biggest means the smallest. Do what the mirror says.',
   'Gauche veut dire droite', 'Left means right'),
  ('insoumis', false, false, true, 18,
   'L''INSOUMIS', 'THE REBEL',
   'Une consigne écrite en ROUGE dit le contraire : touche n''importe quoi, SAUF ce qu''elle désigne.',
   'An order written in RED means the opposite: touch anything EXCEPT what it points at.',
   'Consigne rouge : le contraire', 'Red order: do the opposite'),
  ('foule', true, false, true, 19,
   'LA FOULE', 'THE CROWD',
   'Ne clique jamais la couleur la plus nombreuse de l''écran. Compte avant d''agir.',
   'Never click the most common colour on screen. Count before you act.',
   'Jamais la couleur en nombre', 'Never the commonest colour'),
  ('voisin', true, false, true, 20,
   'LE VOISIN', 'THE NEIGHBOUR',
   'Ne clique jamais une forme collée par un côté à une forme rouge. Le rouge lui-même ne compte pas.',
   'Never click a shape touching a red shape along a side. The red one itself does not count.',
   'Jamais colle au rouge', 'Never next to red'),
  ('immobile', true, false, true, 21,
   'L''IMMOBILE', 'THE STATUE',
   'Ne clique jamais une forme qui bouge, même quand la consigne la désigne.',
   'Never click a shape that moves, even when the order points at it.',
   'Jamais ce qui bouge', 'Never what moves'),
  ('inconnue', true, false, true, 22,
   'L''INCONNUE', 'THE UNKNOWN',
   'Ta règle est cachée. Elle se révèle au premier piège raté, ou après cinq manches.',
   'Your rule is hidden. It reveals itself on your first missed trap, or after five rounds.',
   'Ta regle est cachee', 'Your rule is hidden'),
  ('gong', true, false, true, 23,
   'LE GONG', 'THE GONG',
   'Quand le gong sonne à l''ouverture d''une manche, ne fais rien. Garde le son allumé.',
   'When the gong sounds as a round opens, do nothing. Keep the sound on.',
   'Gong : ne fais rien', 'Gong: do nothing');
