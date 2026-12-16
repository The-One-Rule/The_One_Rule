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

if (!process.env.UPSTASH_REDIS_REST_URL && !process.env.KV_REST_API_URL) {
  try {
    process.loadEnvFile(".env.local");
  } catch {
    /* pas de fichier local : on se rabat sur l'environnement */
  }
}

// Deux jeux de noms selon le chemin d'installation dans Vercel : l'intégration
// Marketplace « Upstash for Redis » pose KV_REST_API_*, l'intégration Upstash
// directe pose UPSTASH_REDIS_REST_*. Même API REST, seuls les noms diffèrent.
const URL_BASE = process.env.UPSTASH_REDIS_REST_URL ?? process.env.KV_REST_API_URL;
const TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN ?? process.env.KV_REST_API_TOKEN;

if (!URL_BASE || !TOKEN) {
  console.error(
    "Identifiants Upstash absents. Il faut, au choix :\n" +
      "  KV_REST_API_URL + KV_REST_API_TOKEN                 (intégration Marketplace)\n" +
      "  UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN   (intégration directe)\n" +
      "  vercel env pull .env.local     puis relancer",
  );
  process.exit(1);
}

/**
 * Un aller-retour par appel : le quota gratuit se compte en commandes.
 *
 * ⚠️ Upstash répond 200 au PIPELINE même quand il REFUSE une commande : le
 * refus voyage dans l'entrée (`{ error: "NOPERM …" }`), pas dans le statut. Lire
 * `result` sans regarder `error` changeait un refus en « aucun événement » —
 * vu le 16/12/2026 avec un jeton en lecture seule : 17 clés en base, et un
 * rapport à zéro. Toute erreur arrête donc le script en la NOMMANT.
 */
async function pipeline(commands) {
  const res = await fetch(`${URL_BASE}/pipeline`, {
    method: "POST",
    headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify(commands),
  });
  if (!res.ok) {
    console.error(`Upstash a répondu ${res.status} ${res.statusText}`);
    process.exit(1);
  }
  const reponses = await res.json();
  const refus = reponses.find((r) => r && r.error);
  if (refus) {
    console.error(`Upstash a refusé une commande : ${refus.error}`);
    process.exit(1);
  }
  return reponses;
}

/**
 * Les clés à lire, sans les LISTER. `api/collect.ts` en écrit une par jour de
 * réception (`ev:AAAA-MM-JJ`, `dayKey`) et chacune expire au bout de 40 jours
 * (`TTL_S`) : les 41 derniers jours les couvrent toutes, celui d'aujourd'hui
 * compris. On n'a donc besoin ni de `KEYS` ni de `SCAN` — le jeton en LECTURE
 * SEULE d'Upstash refuse `KEYS` (catégorie « dangereuse »), alors que `LRANGE`
 * passe avec n'importe quel jeton. Une clé absente rend une liste vide.
 */
const JOURS_CONSERVES = 41;
const clesDesJours = (maintenant = Date.now()) =>
  Array.from({ length: JOURS_CONSERVES }, (_, k) => {
    const jour = new Date(maintenant - (JOURS_CONSERVES - 1 - k) * 86_400_000);
    return `ev:${jour.toISOString().slice(0, 10)}`;
  });

const toutes = clesDesJours();
const lues = await pipeline(toutes.map((k) => ["LRANGE", k, "0", "-1"]));
const jours = toutes
  .map((cle, k) => ({ cle, lignes: lues[k].result ?? [] }))
  .filter((j) => j.lignes.length > 0);

if (!jours.length) {
  console.error(
    `Aucun événement sur les ${JOURS_CONSERVES} derniers jours : la base ne contient rien sous ev:*.`,
  );
  process.exit(0);
}

let total = 0;
for (const { lignes } of jours) {
  for (const line of lignes) {
    process.stdout.write(line + "\n");
    total++;
  }
}

console.error(`${total} événements sur ${jours.length} jour(s) : ${jours[0].cle} → ${jours.at(-1).cle}`);
