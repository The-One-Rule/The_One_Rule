#!/usr/bin/env node
/**
 * L'OUBLI DES MESURES (RGPD, décision du 17/12/2026).
 *
 *   DIRECT_URL=… node scripts/purge-evenements.mjs
 *
 * La collecte d'origine était CONÇUE pour oublier : Redis expire chaque jour
 * au bout de 40 jours (« de quoi calculer un D7, et rien de plus »,
 * `api/collect.ts`). L'archive `evenement` (migration 5) gardait tout, sans
 * limite — ce qui sortait la mesure du cadre où elle peut se passer de
 * consentement : la CNIL y plafonne la conservation à 25 mois. Décidé :
 *
 *   · les MESURES : 13 mois — un an de comparaison, sous le plafond ;
 *   · le MOT LIBRE d'un avis (`avis_mot`, jusqu'à 280 caractères tapés par
 *     le joueur, qui peut y écrire n'importe quoi, son nom compris) : 3 mois,
 *     le temps de le lire. La NOTE de l'avis (`avis`) suit les mesures.
 *
 * Les seuils se comptent sur `jour` (le jour de RÉCEPTION, UTC), en mois
 * calendaires : 13 mois avant le 17/12/2026, c'est le 17/11/2025.
 *
 * ⚠️ Les deux seuils dépassent LARGEMENT la fenêtre que l'archive relit dans
 * Redis (45 jours) : une purge plus courte serait défaite au passage suivant,
 * l'archive recopiant de nouveau ce qu'on vient d'effacer. Un test le tient.
 *
 * Une transaction : les deux suppressions passent ensemble ou pas du tout.
 * Ne journalise que des NOMBRES — le dépôt est public.
 */

import { fileURLToPath } from "node:url";
import pg from "pg";

/** Durées de conservation, en mois calendaires. */
export const CONSERVATION = { mesures: 13, avisLibres: 3 };

/**
 * Supprime ce qui a dépassé sa durée. `maintenant` fixe la date de référence
 * (UTC), pour les tests et pour qu'un passage tardif ne purge pas plus.
 * @param {pg.Client} client
 * @param {{ maintenant?: number }} [o]
 * @returns {Promise<{ mesures: number, avisLibres: number, avant: { mesures: string, avisLibres: string } }>}
 */
export async function purge(client, { maintenant = Date.now() } = {}) {
  const ref = new Date(maintenant).toISOString().slice(0, 10);
  await client.query("begin");
  try {
    const seuils = await client.query(
      // `date - interval` rend un HORODATAGE : on le ramène à une date.
      `select ($1::date - make_interval(months => $2))::date::text as mesures,
              ($1::date - make_interval(months => $3))::date::text as avis`,
      [ref, CONSERVATION.mesures, CONSERVATION.avisLibres],
    );
    const { mesures: avantMesures, avis: avantAvis } = seuils.rows[0];
    const a = await client.query(`delete from evenement where ev = 'avis_mot' and jour < $1::date`, [avantAvis]);
    const m = await client.query(`delete from evenement where jour < $1::date`, [avantMesures]);
    await client.query("commit");
    return { mesures: m.rowCount ?? 0, avisLibres: a.rowCount ?? 0, avant: { mesures: avantMesures, avisLibres: avantAvis } };
  } catch (e) {
    await client.query("rollback").catch(() => undefined);
    throw e;
  }
}

async function principal() {
  const url = process.env.DIRECT_URL ?? process.env.DATABASE_URL;
  if (!url) {
    console.error("Il faut DIRECT_URL (ou DATABASE_URL) : la base où vit la table `evenement`.");
    process.exit(1);
  }
  const client = new pg.Client({ connectionString: url, connectionTimeoutMillis: 10_000 });
  await client.connect();
  try {
    const r = await purge(client);
    console.log(`mesures d'avant le ${r.avant.mesures} (${CONSERVATION.mesures} mois) : ${r.mesures} supprimée(s)`);
    console.log(`mots libres d'avant le ${r.avant.avisLibres} (${CONSERVATION.avisLibres} mois) : ${r.avisLibres} supprimé(s)`);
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
