#!/usr/bin/env node
/**
 * LE CATALOGUE, DE LA BASE AU CODE (ADR 0013).
 *
 *   npm run catalogue:genere   → lit la base, RÉÉCRIT src/engine/catalogue.genere.ts
 *   npm run catalogue:verifie  → lit la base, sort en 1 si le fichier en diffère
 *
 * La base (`DIRECT_URL`, sinon `DATABASE_URL`) est la SOURCE des données du
 * catalogue : règles (ordre, noms, briefs), cartes, chapitres du parcours,
 * styles et leurs prix. Le jeu, lui, ne lit JAMAIS la base : il importe le
 * module que ce script écrit. Trois raisons, toutes déjà payées :
 *
 *   · le jeu se joue sans compte et sans réseau (décision n°12) — une panne de
 *     base ne doit jamais empêcher une partie ;
 *   · le serveur de salons Fly n'a pas de base, et il doit tirer EXACTEMENT les
 *     mêmes règles que le client et que le rejeu de Vercel (décision n°3) ;
 *   · un catalogue lu au démarrage changerait sous les pieds d'un onglet resté
 *     ouvert — la panne du 30/09, front et salons désaccordés, en pire.
 *
 * Le fichier généré est COMMITÉ : le build Vercel, l'image Fly et la CI le
 * lisent tous sans accès à la base, et chaque changement de catalogue se
 * relit dans un diff.
 *
 * Sortie stable octet pour octet : mêmes données → même fichier. C'est ce qui
 * rend `--verifie` utilisable en CI.
 */

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const RACINE = join(dirname(fileURLToPath(import.meta.url)), "..");
export const FICHIER = join(RACINE, "src", "engine", "catalogue.genere.ts");

/** Même nettoyage que `src/env.ts` : un BOM ou un blanc collé ne doit pas casser l'URL (CLAUDE.md §3). */
const propre = (v) => {
  const s = (v ?? "").replace(/^﻿/, "").trim();
  return s || null;
};

/** Lit le catalogue. Une règle ou un style RETIRÉ (`retire_le`) sort du jeu. */
export async function litCatalogue(url) {
  const client = new pg.Client({ connectionString: url, connectionTimeoutMillis: 8000 });
  await client.connect();
  try {
    const regles = (
      await client.query(`
        select r.code, r.piege, r.maintien, r.salon, r.nom_fr, r.nom_en, r.brief_fr, r.brief_en,
               r.brief_court_fr, r.brief_court_en, c.image
        from regle r left join carte c on c.regle_id = r.id
        where r.retire_le is null
        order by r.ordre`)
    ).rows;
    const chapitres = (
      await client.query(`
        select r.code from chapitre ch
        join regle r on r.id = ch.regle_id
        join mode_jeu m on m.id = ch.mode_jeu_id
        where m.code = 'parcours' and r.retire_le is null
        order by ch.numero`)
    ).rows.map((x) => x.code);
    const skins = (
      await client.query(`select code, prix from skin where retire_le is null order by ordre`)
    ).rows;
    return { regles, chapitres, skins };
  } finally {
    await client.end();
  }
}

const j = (v) => JSON.stringify(v);

/** Le module, à partir du catalogue lu. Pur : testé sans base. */
export function ecrisModule({ regles, chapitres, skins }) {
  const r = ligneDeRegles(regles.filter((x) => !x.salon), true);
  const rs = ligneDeRegles(regles.filter((x) => x.salon), false);
  const s = skins.map((x) => `  { code: ${j(x.code)}, prix: ${Number(x.prix)} },`).join("\n");
  const c = chapitres.map((x) => `  ${j(x)},`).join("\n");
  return gabarit(r, rs, c, s);
}

/**
 * Les règles, une entrée par ligne de la base. Une règle de SALON n'a pas
 * d'image (elle ne se collectionne pas) : le champ n'est pas écrit.
 */
function ligneDeRegles(regles, avecImage) {
  return regles
    .map(
      (x) => `  {
    code: ${j(x.code)},
    piege: ${x.piege},
    maintien: ${x.maintien},
    nom: { fr: ${j(x.nom_fr)}, en: ${j(x.nom_en)} },
    brief: {
      fr: ${j(x.brief_fr)},
      en: ${j(x.brief_en)},
    },
    briefCourt: { fr: ${j(x.brief_court_fr)}, en: ${j(x.brief_court_en)} },${
      avecImage ? `\n    image: ${j(x.image ?? null)},` : ""
    }
  },`,
    )
    .join("\n");
}

function gabarit(r, rs, c, s) {
  return `/**
 * ⚠️ FICHIER GÉNÉRÉ — NE PAS ÉDITER À LA MAIN.
 *
 * Écrit par \`npm run catalogue:genere\` (scripts/catalogue.mjs) depuis la
 * base, qui est la SOURCE du catalogue (ADR 0013). Pour changer une règle,
 * une carte, un chapitre ou un prix : une migration qui modifie la base, puis
 * la régénération. La CI refuse un fichier qui ne correspond plus aux
 * migrations (\`npm run catalogue:verifie\`).
 *
 * Données seulement. Le comportement d'une règle (\`judge\`, \`forbids\`…) vit
 * dans \`src/engine/rules/index.ts\`, rattaché au \`code\`.
 */

/** Les règles, dans l'ORDRE du catalogue — un ordre qui est du jeu (voir \`regle.ordre\`). */
export const REGLES_CATALOGUE = [
${r}
] as const;

/**
 * Les règles de SALON (\`regle.salon\`), dans l'ordre du pool. Hors du solo,
 * du run du jour, de \`VERSION_CONTENU\` et du carnet. Les briefs de LA RANCUNE
 * sont des gabarits : \`{forme}\` et \`{FORME}\` se remplacent à l'affichage.
 */
export const REGLES_SALON_CATALOGUE = [
${rs}
] as const;

/** L'ordre des chapitres du parcours. */
export const CHAPITRES_CATALOGUE = [
${c}
] as const;

/** Les styles de pièces, du premier (offert) au plus cher. */
export const SKINS_CATALOGUE = [
${s}
] as const;
`;
}

async function principal() {
  const verifie = process.argv.includes("--verifie");
  const url = propre(process.env.DIRECT_URL) ?? propre(process.env.DATABASE_URL);
  if (!url) {
    console.error("catalogue : ni DIRECT_URL ni DATABASE_URL — il faut une base à lire.");
    process.exit(2);
  }
  const texte = ecrisModule(await litCatalogue(url));
  if (verifie) {
    let actuel = "";
    try {
      actuel = readFileSync(FICHIER, "utf8");
    } catch {
      /* absent : différent */
    }
    if (actuel !== texte) {
      console.error(
        "catalogue : src/engine/catalogue.genere.ts ne correspond PAS à la base.\n" +
          "  Lancer `npm run catalogue:genere` contre une base à jour, puis committer le fichier.",
      );
      process.exit(1);
    }
    console.log("catalogue : le fichier généré correspond à la base.");
    return;
  }
  writeFileSync(FICHIER, texte);
  console.log(`catalogue : ${FICHIER} écrit.`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  principal().catch((e) => {
    console.error(`catalogue : ${e instanceof Error ? e.message : String(e)}`);
    process.exit(1);
  });
}
