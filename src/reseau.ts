/**
 * Délai d'un appel du client vers nos fonctions.
 *
 * `fetch` n'en a aucun : sur un réseau mobile qui ne répond plus, la promesse
 * reste ouverte indéfiniment et l'écran attend pour toujours. Au-delà du délai
 * l'appel rejette, et chaque appelant traite déjà l'échec comme « hors ligne ».
 *
 * Dix secondes : une fonction froide qui ouvre sa première connexion à la base
 * en prend trois ou quatre.
 */
export const DELAI_APPEL_MS = 10_000;

/** Un signal d'abandon, ou rien sur un navigateur qui ne connaît pas `AbortSignal.timeout`. */
export function avecDelai(ms: number = DELAI_APPEL_MS): { signal?: AbortSignal } {
  return typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function"
    ? { signal: AbortSignal.timeout(ms) }
    : {};
}
