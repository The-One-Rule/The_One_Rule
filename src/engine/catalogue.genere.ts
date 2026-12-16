/**
 * ⚠️ FICHIER GÉNÉRÉ — NE PAS ÉDITER À LA MAIN.
 *
 * Écrit par `npm run catalogue:genere` (scripts/catalogue.mjs) depuis la
 * base, qui est la SOURCE du catalogue (ADR 0013). Pour changer une règle,
 * une carte, un chapitre ou un prix : une migration qui modifie la base, puis
 * la régénération. La CI refuse un fichier qui ne correspond plus aux
 * migrations (`npm run catalogue:verifie`).
 *
 * Données seulement. Le comportement d'une règle (`judge`, `forbids`…) vit
 * dans `src/engine/rules/index.ts`, rattaché au `code`.
 */

/** Les règles, dans l'ORDRE du catalogue — un ordre qui est du jeu (voir `regle.ordre`). */
export const REGLES_CATALOGUE = [
  {
    code: "sang",
    piege: true,
    maintien: false,
    nom: { fr: "LE SANG", en: "THE BLOOD" },
    brief: {
      fr: "Ne clique jamais sur du rouge. Une consigne finira par te le demander.",
      en: "Never click on red. Sooner or later an order will ask you to.",
    },
    briefCourt: { fr: "Jamais de rouge", en: "Never red" },
    image: "/cartes/sang.png",
  },
  {
    code: "azur",
    piege: true,
    maintien: false,
    nom: { fr: "L'AZUR", en: "THE AZURE" },
    brief: {
      fr: "Ne clique jamais sur du bleu. Une consigne finira par te le demander.",
      en: "Never click on blue. Sooner or later an order will ask you to.",
    },
    briefCourt: { fr: "Jamais de bleu", en: "Never blue" },
    image: "/cartes/azur.png",
  },
  {
    code: "pointe",
    piege: true,
    maintien: false,
    nom: { fr: "LA POINTE", en: "THE SPIKE" },
    brief: {
      fr: "Ne clique jamais un triangle, même quand la consigne le désigne.",
      en: "Never click a triangle, even when the order points at one.",
    },
    briefCourt: { fr: "Jamais de triangle", en: "Never a triangle" },
    image: "/cartes/pointe.png",
  },
  {
    code: "roue",
    piege: true,
    maintien: false,
    nom: { fr: "LA ROUE", en: "THE CIRCLE" },
    brief: {
      fr: "Ne clique jamais un rond, même quand la consigne le désigne.",
      en: "Never click a circle, even when the order points at one.",
    },
    briefCourt: { fr: "Jamais de rond", en: "Never a circle" },
    image: "/cartes/roue.png",
  },
  {
    code: "solitaire",
    piege: true,
    maintien: false,
    nom: { fr: "LE SOLITAIRE", en: "THE LONER" },
    brief: {
      fr: "Ne clique jamais une forme seule de son genre à l'écran. Compte avant d'agir.",
      en: "Never click a shape that is alone of its kind on screen. Count before you act.",
    },
    briefCourt: { fr: "Jamais une forme unique", en: "Never a lone shape" },
    image: "/cartes/solitaire.png",
  },
  {
    code: "angles",
    piege: true,
    maintien: false,
    nom: { fr: "LES ANGLES", en: "THE CORNERS" },
    brief: {
      fr: "Ne clique jamais dans les quatre coins. Ils sont hachurés.",
      en: "Never click the four corners. They are hatched.",
    },
    briefCourt: { fr: "Jamais dans les coins", en: "Never the corners" },
    image: "/cartes/angles.png",
  },
  {
    code: "voyelle",
    piege: true,
    maintien: false,
    nom: { fr: "LA VOYELLE", en: "THE VOWEL" },
    brief: {
      fr: "Ne tape jamais A E I O U Y, même si la consigne l'exige.",
      en: "Never type A E I O U Y, even if the order demands it.",
    },
    briefCourt: { fr: "Jamais A E I O U Y", en: "Never A E I O U Y" },
    image: "/cartes/voyelle.png",
  },
  {
    code: "colosse",
    piege: true,
    maintien: false,
    nom: { fr: "LE COLOSSE", en: "THE COLOSSUS" },
    brief: {
      fr: "Ne clique jamais la plus grosse forme de l'écran. Repère-la avant d'agir.",
      en: "Never click the biggest shape on screen. Spot it before you act.",
    },
    briefCourt: { fr: "Jamais la plus grosse", en: "Never the biggest" },
    image: "/cartes/colosse.png",
  },
  {
    code: "gaucher",
    piege: true,
    maintien: false,
    nom: { fr: "LE GAUCHER", en: "THE SOUTHPAW" },
    brief: {
      fr: "Ne clique jamais la première colonne. Elle est hachurée, aucun clic n'y est toléré.",
      en: "Never click the first column. It is hatched, and no click is tolerated there.",
    },
    briefCourt: { fr: "Jamais la premiere colonne", en: "Never the first column" },
    image: "/cartes/gaucher.png",
  },
  {
    code: "seconde",
    piege: false,
    maintien: false,
    nom: { fr: "LA SECONDE", en: "THE BEAT" },
    brief: {
      fr: "N'agis jamais dans les 400 premières millisecondes d'une manche. Attends.",
      en: "Never act in the first 400 milliseconds of a round. Wait.",
    },
    briefCourt: { fr: "Rien avant 400 ms", en: "Nothing before 400 ms" },
    image: "/cartes/seconde.png",
  },
  {
    code: "eclair",
    piege: false,
    maintien: false,
    nom: { fr: "L'ÉCLAIR", en: "THE FLASH" },
    brief: {
      fr: "La consigne ne s'affiche qu'un instant, puis disparaît. Lis vite, retiens.",
      en: "The order shows for an instant, then vanishes. Read fast, remember.",
    },
    briefCourt: { fr: "La consigne s'efface", en: "The order vanishes" },
    image: "/cartes/eclair.png",
  },
  {
    code: "menteur",
    piege: false,
    maintien: false,
    nom: { fr: "LE MENTEUR", en: "THE LIAR" },
    brief: {
      fr: "Une consigne sur cinq est fausse et se corrige après un instant. Ne te fie pas au premier regard.",
      en: "One order in five is false and corrects itself after a moment. Do not trust the first glance.",
    },
    briefCourt: { fr: "Une consigne sur cinq ment", en: "One order in five lies" },
    image: "/cartes/menteur.png",
  },
  {
    code: "daltonien",
    piege: false,
    maintien: false,
    nom: { fr: "LE DALTONIEN", en: "THE INK" },
    brief: {
      fr: "Les noms de couleur s'affichent dans la mauvaise couleur. Lis le mot, ignore l'encre.",
      en: "Colour names appear in the wrong colour. Read the word, ignore the ink.",
    },
    briefCourt: { fr: "Les noms mentent sur la couleur", en: "Colour names lie" },
    image: "/cartes/daltonien.png",
  },
  {
    code: "jumeau",
    piege: false,
    maintien: false,
    nom: { fr: "LE JUMEAU", en: "THE TWIN" },
    brief: {
      fr: "Chaque action doit être faite deux fois de suite. Une seule ne compte pas.",
      en: "Every action must be done twice in a row. Once does not count.",
    },
    briefCourt: { fr: "Chaque geste deux fois", en: "Every move twice" },
    image: "/cartes/jumeau.png",
  },
  {
    code: "acceleration",
    piege: false,
    maintien: false,
    nom: { fr: "L'ACCÉLÉRATION", en: "THE RUSH" },
    brief: {
      fr: "Tout va 30 % plus vite, du début à la fin. Aucun interdit, juste moins de temps.",
      en: "Everything runs 30 % faster, start to finish. Nothing forbidden, just less time.",
    },
    briefCourt: { fr: "30 % plus vite", en: "30% faster" },
    image: "/cartes/acceleration.png",
  },
  {
    code: "mainGauche",
    piege: false,
    maintien: true,
    nom: { fr: "LA MAIN GAUCHE", en: "THE OFF HAND" },
    brief: {
      fr: "Garde ESPACE enfoncée du début à la fin. Joue avec la souris et l'autre main.",
      en: "Hold SPACE down from start to finish. Play with the mouse and your other hand.",
    },
    briefCourt: { fr: "Garde ESPACE enfoncee", en: "Hold SPACE down" },
    image: "/cartes/mainGauche.png",
  },
] as const;

/**
 * Les règles de SALON (`regle.salon`), dans l'ordre du pool. Hors du solo,
 * du run du jour, de `VERSION_CONTENU` et du carnet. Les briefs de LA RANCUNE
 * sont des gabarits : `{forme}` et `{FORME}` se remplacent à l'affichage.
 */
export const REGLES_SALON_CATALOGUE = [
  {
    code: "rancune",
    piege: true,
    maintien: false,
    nom: { fr: "LA RANCUNE", en: "THE GRUDGE" },
    brief: {
      fr: "Ne clique jamais un {FORME}. Chaque vie perdue change ta rancune : la forme qui te l'a coûtée devient l'interdite.",
      en: "Never click a {FORME}. Every life you lose changes your grudge: the shape that cost it becomes the forbidden one.",
    },
    briefCourt: { fr: "Rancune : jamais de {forme}", en: "Grudge: never a {forme}" },
  },
  {
    code: "miroir",
    piege: false,
    maintien: false,
    nom: { fr: "LE MIROIR", en: "THE MIRROR" },
    brief: {
      fr: "Gauche veut dire droite, et l'inverse. Le plus gros veut dire le plus petit. Fais ce que dit le miroir.",
      en: "Left means right, and right means left. The biggest means the smallest. Do what the mirror says.",
    },
    briefCourt: { fr: "Gauche veut dire droite", en: "Left means right" },
  },
  {
    code: "insoumis",
    piege: false,
    maintien: false,
    nom: { fr: "L'INSOUMIS", en: "THE REBEL" },
    brief: {
      fr: "Une consigne écrite en ROUGE dit le contraire : touche n'importe quoi, SAUF ce qu'elle désigne.",
      en: "An order written in RED means the opposite: touch anything EXCEPT what it points at.",
    },
    briefCourt: { fr: "Consigne rouge : le contraire", en: "Red order: do the opposite" },
  },
  {
    code: "foule",
    piege: true,
    maintien: false,
    nom: { fr: "LA FOULE", en: "THE CROWD" },
    brief: {
      fr: "Ne clique jamais la couleur la plus nombreuse de l'écran. Compte avant d'agir.",
      en: "Never click the most common colour on screen. Count before you act.",
    },
    briefCourt: { fr: "Jamais la couleur en nombre", en: "Never the commonest colour" },
  },
  {
    code: "voisin",
    piege: true,
    maintien: false,
    nom: { fr: "LE VOISIN", en: "THE NEIGHBOUR" },
    brief: {
      fr: "Ne clique jamais une forme collée par un côté à une forme rouge. Le rouge lui-même ne compte pas.",
      en: "Never click a shape touching a red shape along a side. The red one itself does not count.",
    },
    briefCourt: { fr: "Jamais colle au rouge", en: "Never next to red" },
  },
  {
    code: "immobile",
    piege: true,
    maintien: false,
    nom: { fr: "L'IMMOBILE", en: "THE STATUE" },
    brief: {
      fr: "Ne clique jamais une forme qui bouge, même quand la consigne la désigne.",
      en: "Never click a shape that moves, even when the order points at it.",
    },
    briefCourt: { fr: "Jamais ce qui bouge", en: "Never what moves" },
  },
  {
    code: "inconnue",
    piege: true,
    maintien: false,
    nom: { fr: "L'INCONNUE", en: "THE UNKNOWN" },
    brief: {
      fr: "Ta règle est cachée. Elle se révèle au premier piège raté, ou après cinq manches.",
      en: "Your rule is hidden. It reveals itself on your first missed trap, or after five rounds.",
    },
    briefCourt: { fr: "Ta regle est cachee", en: "Your rule is hidden" },
  },
  {
    code: "gong",
    piege: true,
    maintien: false,
    nom: { fr: "LE GONG", en: "THE GONG" },
    brief: {
      fr: "Quand le gong sonne à l'ouverture d'une manche, ne fais rien. Garde le son allumé.",
      en: "When the gong sounds as a round opens, do nothing. Keep the sound on.",
    },
    briefCourt: { fr: "Gong : ne fais rien", en: "Gong: do nothing" },
  },
] as const;

/** L'ordre des chapitres du parcours. */
export const CHAPITRES_CATALOGUE = [
  "sang",
  "azur",
  "roue",
  "jumeau",
  "pointe",
  "colosse",
  "seconde",
  "angles",
  "eclair",
  "gaucher",
  "menteur",
  "solitaire",
  "acceleration",
  "voyelle",
  "daltonien",
  "mainGauche",
] as const;

/** Les styles de pièces, du premier (offert) au plus cher. */
export const SKINS_CATALOGUE = [
  { code: "sticker", prix: 0 },
  { code: "neon", prix: 150 },
  { code: "bonbon", prix: 300 },
  { code: "pixel", prix: 450 },
  { code: "craie", prix: 600 },
] as const;
