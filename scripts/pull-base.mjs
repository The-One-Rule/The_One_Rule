#!/usr/bin/env node
/**
 * LES MESURES ARCHIVÉES, VERS LE RAPPORT (audit Data Engineer du 16/12/2026
 * au soir, P2-4).
 *
 *   DIRECT_URL=… node scripts/pull-base.mjs | node scripts/report.mjs
 *   DIRECT_URL=… node scripts/pull-base.mjs --depuis 2026-11-01 --jusqua 2026-11-30 > nov.ndjson
 *
 * La table `evenement` (migration 5) garde les mesures au-delà des 40 jours de
 * Redis — mais `report.mjs` ne lisait que `pull.mjs`, donc Redis : l'archive
 * n'avait AUCUN lecteur, et un D30 ou une cohorte de novembre restait
 * incalculable. Ce script ressort `donnees`, la ligne Redis gardée ENTIÈRE,
 * dans l'ordre de réception : le même objet que `pull.mjs` produit, donc ce
 * que `report.mjs` lit déjà. Rien d'autre à changer.
 *
 * ⚠️ Le même OBJET, pas les mêmes octets : `jsonb` range les clés à sa façon
 * et retire les blancs. `report.mjs` passe chaque ligne par `JSON.parse`, ce
 * qui ne voit aucune différence ; un `diff` textuel avec `pull.mjs` en verrait.
 *
 * L'archive s'arrête à la VEILLE (le jour en cours vit encore dans Redis) :
 * pour aujourd'hui, `pull.mjs`. Ne pas concaténer les deux sorties sans
 * borner l'une : les 45 derniers jours écoulés sont dans les deux.
 *
 * Le témoin quotidien de la CI (`ev = 'sonde'`) n'est pas un joueur : il ne
 * sort pas. LECTURE SEULE : une transaction `read only`, rien n'est écrit.
 */

import { fileURLToPath } from "node:url";
import pg from "pg";

const PAR_LOT = 5000;
const JOUR = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Les lignes NDJSON de l'archive, par lots, dans l'ordre `(jour, rang)`. La
 * pagination se fait par CLÉ (après le dernier `(jour, rang)` lu), jamais par
 * `offset` : chaque lot reprend sur l'index de la clé primaire.
 *
 * @param {pg.Client} client
 * @param {{ depuis?: string, jusqua?: string, parLot?: number }} [bornes]
 * @returns {AsyncGenerator<string>}
 */
export async function* lignesArchivees(client, { depuis, jusqua, parLot = PAR_LOT } = {}) {
  for (const j of [depuis, jusqua]) {
    if (j !== undefined && !JOUR.test(j)) throw new Error(`jour attendu au format AAAA-MM-JJ : « ${j} »`);
  }
  let apres = null;
  for (;;) {
    const { rows } = await client.query(
      `select jour::text as jour, rang, donnees::text as ligne
       from evenement
       where ev <> 'sonde'
         and ($1::date is null or jour >= $1::date)
         and ($2::date is null or jour <= $2::date)
         and ($3::date is null or (jour, rang) > ($3::date, $4::int))
       order by jour, rang
       limit $5`,
      [depuis ?? null, jusqua ?? null, apres?.jour ?? null, apres?.rang ?? null, parLot],
    );
    for (const r of rows) yield r.ligne;
    if (rows.length < parLot) return;
    const dernier = rows.at(-1);
    apres = { jour: dernier.jour, rang: dernier.rang };
  }
}

/** `--depuis X --jusqua Y`, rien d'autre. */
export function litArguments(argv) {
  const bornes = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--depuis" || a === "--jusqua") {
      const v = argv[++i];
      if (v === undefined) throw new Error(`${a} attend un jour AAAA-MM-JJ`);
      bornes[a.slice(2)] = v;
    } else {
      throw new Error(`argument inconnu : ${a}`);
    }
  }
  return bornes;
}

async function principal() {
  const url = process.env.DIRECT_URL ?? process.env.DATABASE_URL;
  if (!url) {
    console.error("Il faut DIRECT_URL (ou DATABASE_URL) : la base où vit la table `evenement`.");
    process.exit(1);
  }
  const bornes = litArguments(process.argv.slice(2));
  const client = new pg.Client({ connectionString: url, connectionTimeoutMillis: 10_000 });
  await client.connect();
  let total = 0;
  try {
    await client.query("begin transaction read only");
    for await (const ligne of lignesArchivees(client, bornes)) {
      // La sortie peut être un tube fermé tôt (`| head`) : on respecte la
      // contre-pression au lieu de tout empiler en mémoire.
      if (!process.stdout.write(ligne + "\n")) await new Promise((r) => process.stdout.once("drain", r));
      total++;
    }
    await client.query("commit");
  } finally {
    await client.end();
  }
  console.error(`${total} événement(s) archivé(s) ressorti(s)${bornes.depuis ? ` depuis ${bornes.depuis}` : ""}${bornes.jusqua ? ` jusqu'au ${bornes.jusqua}` : ""}.`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  principal().catch((err) => {
    console.error(String(err?.message ?? err));
    process.exit(1);
  });
}
