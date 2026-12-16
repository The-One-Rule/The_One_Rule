/**
 * Upstash par son API REST — ce dont ont besoin les scripts de la MESURE
 * (`archive-evenements.mjs`, `sonde-mesure.mjs`).
 *
 * Deux règles, payées toutes les deux le 16/12/2026 :
 *
 *   · Upstash répond 200 au PIPELINE même quand il REFUSE une commande : le
 *     refus voyage dans l'entrée (`{ error: "NOPERM …" }`). Une erreur lue
 *     comme un `result` vide se déguise en « aucun événement ». Toute entrée
 *     `error` LÈVE donc, en se nommant.
 *   · On ne LISTE jamais les clés : `KEYS` est refusé au jeton en lecture
 *     seule, qui est pourtant celui qu'il faut donner à un outil qui lit. Les
 *     clés de la collecte sont prévisibles (`ev:AAAA-MM-JJ`, `api/collect.ts`).
 */

/** Les identifiants, sous les deux noms que pose Vercel selon l'intégration. */
export function identifiantsUpstash(env = process.env) {
  const url = (env.UPSTASH_REDIS_REST_URL ?? env.KV_REST_API_URL ?? "").trim();
  const jeton = (env.UPSTASH_REDIS_REST_TOKEN ?? env.KV_REST_API_TOKEN ?? "").trim();
  if (!url || !jeton) return null;
  return { url, jeton };
}

/** Un aller-retour pour plusieurs commandes. Lève sur tout refus. */
export async function pipeline({ url, jeton }, commandes) {
  const res = await fetch(`${url}/pipeline`, {
    method: "POST",
    headers: { Authorization: `Bearer ${jeton}`, "Content-Type": "application/json" },
    body: JSON.stringify(commandes),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`Upstash a répondu ${res.status} ${res.statusText}`);
  const reponses = await res.json();
  const refus = reponses.find((r) => r && r.error);
  if (refus) throw new Error(`Upstash a refusé une commande : ${refus.error}`);
  return reponses.map((r) => r.result);
}

/** La clé d'un jour UTC, celle qu'écrit `dayKey` dans `api/collect.ts`. */
export const cleDuJour = (jour) => `ev:${jour}`;

/** `AAAA-MM-JJ` UTC, `decalage` jours avant `maintenant`. */
export const jourUtc = (maintenant, decalage = 0) =>
  new Date(maintenant - decalage * 86_400_000).toISOString().slice(0, 10);
