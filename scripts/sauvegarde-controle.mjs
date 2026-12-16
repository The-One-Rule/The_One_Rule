#!/usr/bin/env node
/**
 * LA SAUVEGARDE SE RESTAURE-T-ELLE ? (audit Data Engineer du 16/12/2026 au
 * soir, P1-1)
 *
 *   SOURCE_URL=… COPIE_URL=… node scripts/sauvegarde-controle.mjs
 *
 * Une sauvegarde jamais restaurée n'est pas une sauvegarde : c'est un fichier.
 * Le flux « Sauvegarde de la base » restaure chaque dump dans une base VIERGE,
 * puis ce script compare la copie à la source, en LECTURE SEULE des deux côtés :
 *
 *   1. les mêmes tables dans le schéma `public` ;
 *   2. le même historique de migrations (`_prisma_migrations`, par nom) :
 *      une copie restaurée doit savoir où en est son schéma ;
 *   3. le catalogue IDENTIQUE, ligne pour ligne (règles, cartes, chapitres,
 *      styles, modes) : il ne bouge que par migration, donc pas entre le dump
 *      et ce contrôle ;
 *   4. les tables des joueurs NON VIDES si la source ne l'est pas. Pas
 *      d'égalité de comptes : la production écrit entre le dump et la lecture,
 *      et un contrôle qui sonne pour ça finit ignoré.
 *
 * La cohérence INTERNE de la copie (solde ↔ grand livre, records…) est le
 * travail de `reconciliation.mjs`, que le flux lance ensuite sur la copie.
 *
 * ⚠️ Rien de personnel n'est imprimé : le dépôt est PUBLIC, ses journaux
 * aussi. Ni identifiant, ni nombre de comptes — seulement des noms de tables
 * et de contrôles. Sortie 1 sur le moindre écart.
 */

import { fileURLToPath } from "node:url";
import pg from "pg";

/** Le catalogue : ne change que par migration. Tri stable par clé naturelle. */
export const CATALOGUE = {
  regle: "code",
  carte: "regle_id",
  chapitre: "mode_jeu_id, numero",
  skin: "code",
  mode_jeu: "code",
  mode_jeu_regle: "mode_jeu_id, regle_id",
};

/** Les tables qui doivent avoir des lignes si la source en a. */
export const VIVANTES = ["utilisateur", "lien_plateforme", "performance", "evenement"];

const lecture = async (c, texte) => (await c.query(texte)).rows;

async function tables(c) {
  const r = await lecture(c, `select tablename from pg_tables where schemaname = 'public' order by 1`);
  return r.map((x) => x.tablename);
}

async function migrations(c) {
  const ok = await lecture(c, `select to_regclass('public._prisma_migrations') is not null as la`);
  if (!ok[0].la) return null;
  const r = await lecture(c, `select migration_name from _prisma_migrations where finished_at is not null and rolled_back_at is null order by 1`);
  return r.map((x) => x.migration_name);
}

/**
 * Compare la copie à la source. Rend la liste des écarts (vide = conforme).
 * @param {pg.Client} source
 * @param {pg.Client} copie
 */
export async function controle(source, copie) {
  const ecarts = [];
  const [ts, tc] = [await tables(source), await tables(copie)];
  for (const t of ts) if (!tc.includes(t)) ecarts.push(`table absente de la copie : ${t}`);
  for (const t of tc) if (!ts.includes(t)) ecarts.push(`table en trop dans la copie : ${t}`);

  const [ms, mc] = [await migrations(source), await migrations(copie)];
  if (JSON.stringify(ms) !== JSON.stringify(mc)) {
    ecarts.push(`historique de migrations différent — source : ${ms?.join(", ") ?? "aucun"} ; copie : ${mc?.join(", ") ?? "aucun"}`);
  }

  for (const [t, ordre] of Object.entries(CATALOGUE)) {
    if (!ts.includes(t) || !tc.includes(t)) continue;
    const q = `select coalesce(json_agg(x order by ${ordre}), '[]')::text as j from ${t} x`;
    const [a, b] = [(await lecture(source, q))[0].j, (await lecture(copie, q))[0].j];
    if (a !== b) ecarts.push(`catalogue différent : ${t}`);
  }

  for (const t of VIVANTES) {
    if (!ts.includes(t) || !tc.includes(t)) continue;
    const q = `select exists (select 1 from ${t}) as e`;
    const [a, b] = [(await lecture(source, q))[0].e, (await lecture(copie, q))[0].e];
    if (a && !b) ecarts.push(`table vide dans la copie, pas dans la source : ${t}`);
  }
  return ecarts;
}

async function ouvre(url) {
  const c = new pg.Client({ connectionString: url, connectionTimeoutMillis: 10_000 });
  await c.connect();
  await c.query("begin transaction read only");
  return c;
}

async function principal() {
  const { SOURCE_URL, COPIE_URL } = process.env;
  if (!SOURCE_URL || !COPIE_URL) {
    console.error("Il faut SOURCE_URL (la base sauvegardée) et COPIE_URL (la base restaurée).");
    process.exit(1);
  }
  const source = await ouvre(SOURCE_URL);
  const copie = await ouvre(COPIE_URL);
  try {
    const ecarts = await controle(source, copie);
    const n = (await tables(copie)).length;
    if (ecarts.length) {
      for (const e of ecarts) console.error(`✗ ${e}`);
      console.error(`La sauvegarde NE SE RESTAURE PAS fidèlement (${ecarts.length} écart(s)).`);
      process.exitCode = 1;
    } else {
      console.log(`✓ restaurée : ${n} tables, migrations et catalogue identiques à la source.`);
    }
  } finally {
    await source.end();
    await copie.end();
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  principal().catch((err) => {
    console.error(String(err?.message ?? err));
    process.exit(1);
  });
}
