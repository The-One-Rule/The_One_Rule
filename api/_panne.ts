/**
 * BASE SATURÉE ≠ BUG — le dernier filet de chaque route qui touche la base.
 *
 * Constat (test de charge d'un ami, 16/12/2026 au soir) : sous un flot de
 * requêtes, les routes répondaient 500. Une base débordée et un vrai défaut
 * de code donnaient la MÊME réponse — et pour `moi`, `amis` et `auth`, qui
 * n'attrapaient rien, la page d'erreur de la plateforme. Un 500 dit « c'est
 * cassé » ; une base saturée n'est pas cassée, elle est occupée.
 *
 * La réponse juste à « occupé » est 503 + `Retry-After` : le client sait
 * qu'il peut réessayer, et quand. Le client du jeu traite déjà toute réponse
 * non-OK comme passagère (podium et rival se taisent, la file des scores
 * réessaie tout 5xx) : rien à changer côté jeu.
 *
 * ⚠️ LE TRI NE SE FAIT PAS SUR LE CODE PRISMA SEUL. `P2010` couvre AUSSI BIEN
 * un statement timeout (saturation) qu'une division par zéro (bug) : mesuré.
 * Il se fait sur ce que l'adaptateur `pg` rapporte (`driverAdapterError`).
 * Chaque forme ci-dessous a été REPRODUITE contre PostgreSQL 16, avec le
 * pool de production (3 connexions, `maxWait` 2 s, délais 4 s) :
 *
 *   pool plein, transaction en attente > 2 s   P2028 « Unable to start a transaction »
 *   transaction plus longue que 4 s            P2028 « expired transaction »
 *   requête plus longue que statement_timeout  P2010 + code PG 57014
 *   serveur injoignable                        P2010 + kind DatabaseNotReachable
 *   trop de connexions côté serveur            P2037 + code PG 53300
 *   pool plein > 4 s, hors transaction         Error nue « timeout exceeded when trying to connect »
 *   — témoin : division par zéro               P2010 + code PG 22012 → reste un 500
 *
 * Un doute rend 500, jamais 503 : un bug déguisé en « réessayez » serait
 * pire qu'une saturation déguisée en bug.
 *
 * Le préfixe `_` empêche Vercel d'en faire un point d'entrée.
 */

/** Ce qu'un client poli attend avant de réessayer, en secondes. */
export const RETRY_AFTER_S = 5;

/** Codes Prisma qui ne disent QUE l'indisponibilité, sans regarder plus loin. */
const CODES_PRISMA = new Set([
  "P1001", // base injoignable
  "P1002", // base atteinte, mais trop lente à répondre
  "P1008", // opération expirée
  "P1017", // le serveur a fermé la connexion
  "P2024", // délai d'attente du pool (moteur classique)
  "P2028", // transaction : impossible à démarrer à temps, ou expirée
  "P2037", // trop de connexions
]);

/** Ce que l'adaptateur `pg` rapporte d'une saturation (`cause.kind`). */
const KINDS = new Set([
  "DatabaseNotReachable",
  "DatabaseUnavailable",
  "TooManyConnections",
  "ConnectionClosed",
  "SocketTimeout",
  "TransactionAlreadyClosed",
]);

/**
 * Codes SQLSTATE de saturation : 53xxx (ressources : connexions, mémoire,
 * disque), 57014 (requête annulée — c'est le statement_timeout), 57P0x
 * (arrêt ou redémarrage du serveur), 08xxx (connexion perdue).
 */
const sqlstateSature = (c: unknown): boolean =>
  typeof c === "string" && (c.startsWith("53") || c === "57014" || c.startsWith("57P0") || c.startsWith("08"));

/** Les messages nus du pool `pg`, qui ne portent aucun code. */
const MESSAGES = [
  "timeout exceeded when trying to connect",
  "connection terminated",
  "connection timeout",
  "econnrefused",
  "econnreset",
  "etimedout",
];

/** L'erreur dit-elle « la base est débordée ou absente », et seulement ça ? */
export function estSaturation(e: unknown): boolean {
  if (!e || typeof e !== "object") return false;
  const x = e as { code?: unknown; meta?: { driverAdapterError?: { cause?: { kind?: unknown; originalCode?: unknown } } }; message?: unknown; cause?: unknown };
  if (typeof x.code === "string" && CODES_PRISMA.has(x.code)) return true;
  const cause = x.meta?.driverAdapterError?.cause;
  if (cause) {
    if (typeof cause.kind === "string" && KINDS.has(cause.kind)) return true;
    if (sqlstateSature(cause.originalCode)) return true;
    return false; // l'adaptateur a parlé, et ce n'est pas une saturation
  }
  // Une erreur `pg` brute porte son SQLSTATE dans `code`.
  if (sqlstateSature(x.code)) return true;
  const m = typeof x.message === "string" ? x.message.toLowerCase() : "";
  if (MESSAGES.some((s) => m.includes(s))) return true;
  // Une erreur enveloppée (`cause`) se juge sur ce qu'elle enveloppe.
  return x.cause !== undefined && x.cause !== e && estSaturation(x.cause);
}

const corps = (o: unknown, statut: number, extra: Record<string, string> = {}): Response =>
  new Response(JSON.stringify(o), {
    status: statut,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...extra },
  });

/**
 * Enveloppe le `traite` d'une route : saturation → 503 + `Retry-After`,
 * tout le reste → 500. Les deux en JSON, et journalisés sous un nom qui dit
 * lequel des deux (une saturation n'est pas une alerte de code).
 */
export function protege(
  nom: string,
  traite: (req: Request) => Promise<Response>,
): (req: Request) => Promise<Response> {
  return async (req) => {
    try {
      return await traite(req);
    } catch (err) {
      const message = err instanceof Error ? err.message.split("\n").filter(Boolean).at(-1) : String(err);
      if (estSaturation(err)) {
        console.warn(`${nom}_base_saturee ${message}`);
        return corps({ error: "indisponible" }, 503, { "Retry-After": String(RETRY_AFTER_S) });
      }
      console.error(`${nom}_erreur ${message}`);
      return corps({ error: "interne" }, 500);
    }
  };
}
