/**
 * L'ORDRE DES MIGRATIONS EST CELUI DE LEURS NOMS — et nos noms le cassent.
 *
 * Prisma 7 applique `prisma/migrations/*` dans l'ordre de leurs NOMS
 * (`localeCompare`), pas dans celui de leur création. Nos dossiers s'appellent
 * `0_…` à `6_…`, et mesuré le 17/12/2026 :
 *
 *   · `10_…` passerait AVANT `2_catalogue_en_base` ;
 *   · un nom HORODATÉ (`20261218120000_…`), celui que `prisma migrate dev
 *     --create-only` produit par défaut, s'intercalerait entre `2_…` et
 *     `3_…`, donc AVANT les migrations 3 à 6 — dès la PROCHAINE migration
 *     créée en suivant la doc ;
 *   · `90_…` serait bien placé par Prisma, mais MAL par un `.sort()` de
 *     JavaScript : nos tests et Prisma divergeraient sans bruit.
 *
 * On ne renomme pas une migration appliquée (son nom est sa clé dans
 * `_prisma_migrations` en production). La convention est donc :
 *
 *   0_ … 9_            puis 9a_, 9b_, … 9z_, 9za_, 9zb_, …
 *
 * — un chiffre, et après 9 des lettres minuscules. Mesuré : c'est la seule
 * suite simple que `localeCompare` (Prisma) et `.sort()` (nos outils) rangent
 * dans le MÊME ordre, et dans l'ordre voulu.
 *
 * `tests/migrations-noms.test.ts` refuse en CI tout nom qui sort de la
 * convention, et dit lequel donner. Prisma 8 (encore en release candidate)
 * remplace cet ordre par un graphe d'états : ce garde tombera avec lui.
 */

/** Un nom conforme : `<préfixe>_<sujet>`, préfixe = 0 à 8, ou 9 suivi de lettres. */
const CONVENTION = /^([0-8]|9[a-z]*)_[a-z0-9]+(?:_[a-z0-9]+)*$/;

/** Le comparateur de Prisma 7 pour les dossiers de migration. */
export const comparePrisma = (a, b) => a.localeCompare(b);

/** Les noms dans l'ordre où Prisma les applique. Nos outils trient AINSI. */
export const trieCommePrisma = (noms) => [...noms].sort(comparePrisma);

const prefixe = (nom) => CONVENTION.exec(nom)?.[1] ?? null;

/** Rang de convention : chiffre d'abord, puis lettres (« » < « a » < … < « z » < « za »). */
const rang = (p) => [Number(p[0]), p.slice(1)];
const compareRang = (a, b) => {
  const [ca, la] = rang(a);
  const [cb, lb] = rang(b);
  return ca - cb || (la === lb ? 0 : la < lb ? -1 : 1);
};

/** Le préfixe qui suit le plus haut déjà pris. */
export function prochainPrefixe(noms) {
  const pris = noms.map(prefixe).filter((p) => p !== null).sort(compareRang);
  const haut = pris.at(-1);
  if (haut === undefined) return "0";
  if (haut.length === 1 && haut !== "9") return String(Number(haut) + 1);
  const lettres = haut.slice(1);
  if (lettres === "") return "9a";
  const derniere = lettres.at(-1);
  // « z » ne s'incrémente pas (il n'y a rien après) : on allonge — 9z → 9za.
  return derniere === "z" ? `9${lettres}a` : `9${lettres.slice(0, -1)}${String.fromCharCode(derniere.charCodeAt(0) + 1)}`;
}

/** Le sujet d'un nom non conforme, pour proposer le bon : `20261218120000_ajout_x` → `ajout_x`. */
const sujet = (nom) => nom.replace(/^[0-9a-z]*?_/, "").replace(/[^a-z0-9_]/g, "_") || "sujet";

/**
 * Tout ce qui ne va pas dans une liste de dossiers de migration. Vide = sûr.
 * Chaque message dit quoi faire.
 */
export function verifieNoms(noms) {
  const problemes = [];
  const conformes = noms.filter((n) => prefixe(n) !== null);
  for (const n of noms.filter((x) => prefixe(x) === null)) {
    problemes.push(
      `« ${n} » sort de la convention : Prisma le rangerait au mauvais endroit. Renommer le dossier en « ${prochainPrefixe(conformes)}_${sujet(n)} ».`,
    );
  }
  const vus = new Map();
  for (const n of conformes) {
    const p = prefixe(n);
    if (vus.has(p)) problemes.push(`« ${n} » et « ${vus.get(p)} » ont le même préfixe ${p}_ : leur ordre dépendrait du sujet.`);
    else vus.set(p, n);
  }
  // Les trois ordres doivent coïncider : convention, Prisma, et `.sort()`.
  const voulu = [...conformes].sort((a, b) => compareRang(prefixe(a), prefixe(b)));
  const attendu = JSON.stringify(voulu);
  if (JSON.stringify(trieCommePrisma(conformes)) !== attendu) problemes.push(`Prisma appliquerait les migrations dans un autre ordre que leurs préfixes : ${trieCommePrisma(conformes).join(", ")}.`);
  if (JSON.stringify([...conformes].sort()) !== attendu) problemes.push(`un .sort() les rangerait dans un autre ordre que Prisma : ${[...conformes].sort().join(", ")}.`);
  return problemes;
}
