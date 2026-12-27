#!/usr/bin/env node
/**
 * Extraction des événements mesurés, vers le rapport.
 *
 *   node scripts/pull.mjs | node scripts/report.mjs
 *   node scripts/pull.mjs > events.ndjson
 *
 * `api/collect.ts` pousse les événements dans des listes Redis, une par jour de
 * réception (`ev:AAAA-MM-JJ`). Ce script les ressort en NDJSON, dans l'ordre,
 * exactement au format que `report.mjs` sait lire — c'est tout l'intérêt de
 * n'avoir jamais stocké autre chose que la ligne brute.
 *
 * Variables attendues : KV_REST_API_URL + KV_REST_API_TOKEN, ou
 * UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN — les mêmes que la
 * fonction de collecte. Le script lit .env.local tout seul si elles ne sont
 * pas dans l'environnement. ⚠️ `vercel env pull` ne les y dépose PAS :
 * l'intégration les marque sensibles et Vercel les renvoie vides. Elles se
 * copient à la main depuis le tableau de bord Upstash (docs/DEPLOIEMENT.md §5).
 */

import { cleDuJour, identifiantsUpstash, jourUtc, pipeline } from "./upstash.mjs";

if (!identifiantsUpstash()) {
  try {
    process.loadEnvFile(".env.local");
  } catch {
    /* pas de fichier local : on se rabat sur l'environnement */
  }
}

const ids = identifiantsUpstash();
if (!ids) {
  console.error(
    "Identifiants Upstash absents. Il faut, au choix :\n" +
      "  KV_REST_API_URL + KV_REST_API_TOKEN                 (intégration Marketplace)\n" +
      "  UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN   (intégration directe)\n" +
      "à copier depuis le tableau de bord Upstash (docs/DEPLOIEMENT.md §5).",
  );
  process.exit(1);
}

/*
 * ⚠️ LES JOURS SONT DEMANDÉS UN PAR UN, jamais listés par `KEYS`. Un jeton en
 * lecture seule se voit refuser `KEYS`, et ce refus se lisait comme une base
 * vide : « aucun événement stocké », sortie 0, pendant que les données étaient
 * là. `pipeline` lève désormais sur tout refus.
 *
 * Quarante-cinq jours : les clés en vivent quarante (`api/collect.ts`).
 */
const jours = Array.from({ length: 46 }, (_, i) => jourUtc(Date.now(), 45 - i));
let listes;
try {
  listes = await pipeline(ids, jours.map((j) => ["LRANGE", cleDuJour(j), "0", "-1"]));
} catch (e) {
  console.error(e.message);
  process.exit(1);
}

let total = 0;
const pleins = [];
listes.forEach((lignes, i) => {
  if (!lignes?.length) return;
  pleins.push(jours[i]);
  for (const ligne of lignes) process.stdout.write(ligne + "\n");
  total += lignes.length;
});

if (!total) console.error("Aucun événement sur 45 jours. La collecte tourne-t-elle ? (scripts/sonde-mesure.mjs)");
else console.error(`${total} événements sur ${pleins.length} jour(s) : ${pleins[0]} → ${pleins.at(-1)}`);
