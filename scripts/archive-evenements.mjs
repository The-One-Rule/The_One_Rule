#!/usr/bin/env node
/**
 * LES MESURES, DE REDIS À LA BASE (migration 5, audit du 16/12/2026).
 *
 *   DIRECT_URL=… KV_REST_API_URL=… KV_REST_API_TOKEN=… node scripts/archive-evenements.mjs
 *
 * La collecte écrit une liste Redis par jour de réception, qui EXPIRE au bout
 * de 40 jours. Ce script recopie dans la table `evenement` les listes des
 * jours ÉCOULÉS — jamais celle d'aujourd'hui, qui se remplit encore.
 *
 * Il relit à chaque passage les `JOURS_RELUS` derniers jours, pas seulement
 * la veille : la recopie est REJOUABLE (`(jour, rang)` et `on conflict do
 * nothing`), donc un jour où la tâche n'a pas tourné se rattrape seul au
 * passage suivant, tant que Redis le garde.
 *
 * 45 jours, donc AU-DELÀ des 40 de l'expiration : une clé Redis expire d'un
 * bloc (elle est là entière, ou absente), et relire une clé absente rend une
 * liste vide. Une fenêtre plus courte que la vie des clés laissait mourir le
 * plus ancien jour sans l'avoir recopié — le 06/11 au premier passage, le
 * 16/12/2026, rattrapé à la main.
 *
 * Le jeton Upstash en LECTURE SEULE suffit (`LRANGE`). La base se joint par
 * `DIRECT_URL` (pooler en mode session), sinon `DATABASE_URL`.
 *
 * Code de sortie : 0 si tout est recopié, 1 sur toute panne. Une ligne
 * illisible n'arrête pas la recopie des autres, mais fait sortir en 1 en la
 * comptant : elle ne doit pas exister (la collecte n'écrit que du JSON).
 */

import { fileURLToPath } from "node:url";
import pg from "pg";
import { cleDuJour, identifiantsUpstash, jourUtc, pipeline } from "./upstash.mjs";

export const JOURS_RELUS = 45;
const PAR_LOT = 500;

/** Les jours écoulés à relire, du plus ancien à la veille. */
export const joursARelire = (maintenant = Date.now()) =>
  Array.from({ length: JOURS_RELUS }, (_, k) => jourUtc(maintenant, JOURS_RELUS - k));

/**
 * Sans caractère nul ni moitié d'emoji : `jsonb` les refuse, et ce refus arrêtait
 * la recopie de TOUS les jours suivants. La collecte les écarte désormais à
 * l'entrée (`texteSur`, api/collect.ts) ; ceci vaut pour les lignes déjà dans Redis.
 */
const texteSur = (s) => s.replaceAll("\u0000", "").replace(/\p{Cs}/gu, "");
const assainit = (v) =>
  typeof v === "string"
    ? texteSur(v)
    : Array.isArray(v)
      ? v.map(assainit)
      : v && typeof v === "object"
        ? Object.fromEntries(Object.entries(v).map(([k, x]) => [texteSur(k), assainit(x)]))
        : v;

/** Au-delà, `Date` ne sait plus écrire l'instant et lève. */
const INSTANT_MAX = 8.64e15;

/**
 * Une ligne Redis → une rangée de `evenement`, ou `null` si elle est
 * illisible. Rien n'est interprété : la ligne entière part dans `donnees`.
 */
export function rangee(jour, rang, ligne) {
  let e;
  try {
    e = assainit(JSON.parse(ligne));
  } catch {
    return null;
  }
  if (!e || typeof e !== "object" || Array.isArray(e)) return null;
  if (typeof e.ev !== "string" || !e.ev || e.ev.length > 40) return null;
  if (typeof e.id !== "string" || !e.id || e.id.length > 16) return null;
  if (typeof e.at !== "number" || !(Math.abs(e.at) <= INSTANT_MAX)) return null;
  return { jour, rang, recuLe: new Date(e.at).toISOString(), ev: e.ev, appareil: e.id, donnees: JSON.stringify(e) };
}

/**
 * La recopie elle-même, sans réseau : `lireListes(cles)` rend une liste de
 * lignes par clé, `client` est un client `pg` connecté. Rend le bilan jour par
 * jour — c'est lui que la CI imprime.
 */
export async function archive({ lireListes, client, maintenant = Date.now() }) {
  const jours = joursARelire(maintenant);
  const listes = await lireListes(jours.map(cleDuJour));
  const bilan = [];
  let illisibles = 0;
  for (let j = 0; j < jours.length; j++) {
    const lignes = listes[j] ?? [];
    if (!lignes.length) continue;
    const rangees = [];
    lignes.forEach((ligne, rang) => {
      const r = rangee(jours[j], rang, ligne);
      if (r) rangees.push(r);
      else illisibles++;
    });
    let nouvelles = 0;
    for (let i = 0; i < rangees.length; i += PAR_LOT) {
      const lot = rangees.slice(i, i + PAR_LOT);
      const res = await client.query(
        `insert into evenement (jour, rang, recu_le, ev, appareil, donnees)
         select * from unnest($1::date[], $2::int[], $3::timestamptz[], $4::text[], $5::text[], $6::jsonb[])
         on conflict (jour, rang) do nothing`,
        [
          lot.map((r) => r.jour),
          lot.map((r) => r.rang),
          lot.map((r) => r.recuLe),
          lot.map((r) => r.ev),
          lot.map((r) => r.appareil),
          lot.map((r) => r.donnees),
        ],
      );
      nouvelles += res.rowCount ?? 0;
    }
    bilan.push({ jour: jours[j], lues: lignes.length, nouvelles });
  }
  return { bilan, illisibles };
}

async function principal() {
  const upstash = identifiantsUpstash();
  const url = process.env.DIRECT_URL ?? process.env.DATABASE_URL;
  if (!upstash || !url) {
    console.error("Il faut KV_REST_API_URL + KV_REST_API_TOKEN (ou UPSTASH_REDIS_REST_*) ET DIRECT_URL.");
    process.exit(1);
  }
  const client = new pg.Client({ connectionString: url, connectionTimeoutMillis: 10_000 });
  await client.connect();
  try {
    const { bilan, illisibles } = await archive({
      client,
      lireListes: (cles) => pipeline(upstash, cles.map((c) => ["LRANGE", c, "0", "-1"])),
    });
    for (const b of bilan) console.log(`${b.jour}  ${String(b.lues).padStart(5)} lues  ${String(b.nouvelles).padStart(5)} nouvelles`);
    const total = bilan.reduce((s, b) => s + b.nouvelles, 0);
    const { rows } = await client.query("select count(*)::int as n, max(jour)::text as dernier from evenement");
    console.log(`${total} événement(s) archivé(s) ce passage · ${rows[0].n} en base · dernier jour ${rows[0].dernier ?? "—"}`);
    if (illisibles) {
      console.error(`${illisibles} ligne(s) illisible(s) laissée(s) dans Redis — la collecte ne doit écrire que du JSON.`);
      process.exitCode = 1;
    }
  } finally {
    await client.end();
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  principal().catch((err) => {
    console.error(String(err?.message ?? err));
    process.exit(1);
  });
}
