#!/usr/bin/env node
/**
 * LA SONDE DE LA MESURE — la chaîne ENREGISTRE-t-elle ?
 *
 *   KV_REST_API_URL=… KV_REST_API_TOKEN=… node scripts/sonde-mesure.mjs [https://www.theonerule.party]
 *
 * Envoie un événement TÉMOIN à la vraie collecte, puis le cherche dans Redis.
 * C'est la seule preuve de bout en bout, parce que `/api/collect` répond 204
 * dans TOUS les cas — y compris quand Upstash lui manque et qu'il retombe sur
 * `console.log`. Le 16/12/2026, trois semaines de mesures avaient disparu sans
 * qu'aucun voyant ne s'allume.
 *
 * Une alerte « zéro événement hier » ne servait à rien : sur le relevé du même
 * jour, 17 jours sur 41 seulement avaient du trafic. La sonde mesure la
 * CHAÎNE, pas l'audience — elle sonne quand c'est cassé, pas quand c'est calme.
 *
 * Le témoin porte `ev: "sonde"` (accepté par `api/collect.ts`, hors de la
 * liste des clients) et l'appareil `sonde` ; `report.mjs` l'écarte. Le jeton
 * Upstash en lecture seule suffit. Sortie 0 si le témoin est retrouvé, 1
 * sinon, avec le diagnostic.
 */

import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { cleDuJour, identifiantsUpstash, jourUtc, pipeline } from "./upstash.mjs";

export const EV_SONDE = "sonde";
const ATTENTE_MS = 30_000;
const PAS_MS = 2_000;

/** Le corps exact que la collecte attend (voir `Payload` dans `api/collect.ts`). */
export const corpsSonde = (jeton, maintenant = Date.now()) => ({
  id: EV_SONDE,
  day: 0,
  batch: [{ ev: EV_SONDE, ts: maintenant, jeton }],
});

/** Le témoin est-il parmi ces lignes ? Lu en JSON, pas par sous-chaîne. */
export const contientTemoin = (lignes, jeton) =>
  lignes.some((l) => {
    try {
      const e = JSON.parse(l);
      return e.ev === EV_SONDE && e.jeton === jeton;
    } catch {
      return false;
    }
  });

async function principal() {
  const site = (process.argv[2] ?? "https://www.theonerule.party").replace(/\/+$/, "");
  const upstash = identifiantsUpstash();
  if (!upstash) {
    console.error("Il faut KV_REST_API_URL + KV_REST_API_TOKEN (ou UPSTASH_REDIS_REST_*).");
    process.exit(1);
  }
  const jeton = randomBytes(12).toString("hex");
  const depart = Date.now();

  const res = await fetch(`${site}/api/collect`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(corpsSonde(jeton, depart)),
    signal: AbortSignal.timeout(15_000),
  });
  if (res.status !== 204) {
    console.error(`✗ ${site}/api/collect a répondu ${res.status} au témoin (204 attendu).`);
    process.exit(1);
  }

  // Le jour de RÉCEPTION est celui du serveur : on regarde aujourd'hui et
  // demain (UTC), au cas où l'envoi tombe à minuit.
  const cles = [cleDuJour(jourUtc(depart)), cleDuJour(jourUtc(depart, -1))];
  while (Date.now() - depart < ATTENTE_MS) {
    // Les 200 dernières lignes de chaque liste : le témoin vient d'arriver.
    const listes = await pipeline(upstash, cles.map((c) => ["LRANGE", c, "-200", "-1"]));
    if (listes.some((l) => contientTemoin(l ?? [], jeton))) {
      console.log(`✓ témoin enregistré dans Redis en ${Date.now() - depart} ms (${cles[0]}).`);
      return;
    }
    await new Promise((r) => setTimeout(r, PAS_MS));
  }
  console.error(
    `✗ la collecte a répondu 204, mais le témoin n'est pas dans Redis après ${ATTENTE_MS / 1000} s.\n` +
      "  Causes connues : Vercel n'a pas KV_REST_API_URL / KV_REST_API_TOKEN en Production\n" +
      "  (la collecte retombe alors sur console.log), ou ils désignent une AUTRE base\n" +
      "  Upstash que celle-ci. Les journaux de /api/collect le diront : des lignes\n" +
      "  JSON = identifiants absents ; « collect_sink_error » = identifiants refusés ;\n" +
      "  « collect_plafond_jour » ou « collect_quota_appareil » = une limite est atteinte (§7).",
  );
  process.exit(1);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  principal().catch((err) => {
    console.error(String(err?.message ?? err));
    process.exit(1);
  });
}
