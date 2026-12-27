/**
 * Collecteur d'événements — fonction serverless Vercel.
 *
 * Une ligne NDJSON par événement, poussée dans une liste Redis (Upstash, API
 * REST : le runtime edge ne peut pas ouvrir de connexion TCP). Le format de
 * ligne est exactement celui que `scripts/report.mjs` sait lire — c'est la
 * raison de ne pas stocker de structure plus savante.
 *
 * Les premières versions se contentaient de `console.log`, et c'était un piège :
 * les logs d'exécution sont éphémères, donc un D7 était impossible à calculer.
 * Sans Upstash configuré, on retombe sur ce comportement — utilisable en local,
 * mais sans mémoire.
 *
 * Ne journalise jamais d'IP, d'en-tête d'identification ni de user-agent.
 */

import { cleanEnv } from "../src/env";
import { litObjet } from "./_corps";

interface TrackedEvent {
  ev: string;
  ts: number;
  [k: string]: unknown;
}

interface Payload {
  id: string;
  day: number;
  batch: TrackedEvent[];
}

/**
 * Doit rester synchronisé avec `EventName` dans `src/analytics/index.ts`. Un
 * nom absent d'ici est rejeté **silencieusement** (voir la boucle de `handler`) :
 * l'événement part du navigateur, la réponse est 204, et il n'arrive jamais.
 * C'est la panne la plus coûteuse de cette chaîne, parce qu'elle ne se voit
 * qu'au moment où l'on cherche les chiffres, une semaine trop tard.
 */
export const ALLOWED = new Set([
  "first_open",
  "day_return",
  "visit_end",
  "run_start",
  "run_end",
  "quest_complete",
  "share",
  "share_carte",
  "relance_rejoue",
  "relance_bilan",
  "salon_rapide",
  "pieces_match",
  "niveau_fin",
  "boutique_achat",
  "duel_sent",
  "duel_opened",
  "invite_sent",
  "invite_opened",
  "optout",
  "onb_start",
  "onb_done",
  "onb_skip",
  "onb_rate",
  "invite_vue",
  "invite_salon",
  "compte_invite",
  "compte_start",
  "compte_lie",
  // Un run du jour refuse par la route des performances. Voir `traiteEnvois` :
  // sans lui, une perte de score serait invisible cote mesure.
  "perf_refusee",
  // Le multijoueur, qui n'était pas mesuré du tout — voir `EVENT_NAMES`.
  "salon_cree",
  "salon_rejoint",
  "match_debut",
  "match_fin",
  "multi_manche_illisible",
  // Où le visiteur s'arrête sur l'accueil.
  "accueil_premier_clic",
  // Le premier coup : l'arrivée dans la première manche, et le premier geste.
  "pcoup_vu",
  "pcoup_geste",
  // L'avis demandé après la deuxième partie (`src/game/avis.ts`) : la note en
  // un tap, puis le mot libre s'il y en a un.
  "avis",
  "avis_mot",
  "installer",
  "amis_partage",
]);

/**
 * L'événement TÉMOIN de `scripts/sonde-mesure.mjs`, envoyé chaque jour par la
 * CI (« Mesure quotidienne ») pour prouver que la chaîne collecte → Redis
 * ENREGISTRE — pas seulement qu'elle répond 204, ce qu'elle fait aussi quand
 * Upstash manque (le repli `console.log`). Hors d'`ALLOWED` exprès : aucun
 * client ne l'émet, et `ALLOWED` doit rester l'exact reflet d'`EVENT_NAMES`
 * (`tests/collect.test.ts`). `report.mjs` l'écarte : ce n'est pas un joueur.
 */
export const EV_SONDE = "sonde";

/**
 * Le seul champ autorisé à dépasser 40 caractères : le mot libre d'un avis.
 *
 * ⚠️ Nommé par l'ÉVÉNEMENT ET la clé, jamais par la clé seule : un `texte`
 * glissé dans n'importe quel autre événement doit rester coupé à 40, sinon
 * l'endpoint public devient un dépôt de texte arbitraire.
 */
const TEXTE_LONG: Record<string, { cle: string; max: number }> = {
  avis_mot: { cle: "texte", max: 280 },
};

/** Garde-fous : un endpoint public doit refuser tout ce qu'il n'attend pas. */
const MAX_BATCH = 50;

/** Les clés que le serveur pose lui-même, et qu'un événement ne réécrit pas. */
const RESERVES = new Set(["ev", "ts", "id", "day", "at"]);
const MAX_BODY = 16_000;

/**
 * CE QU'UN JOUR PEUT RECEVOIR — au-delà, l'événement est ignoré, en silence.
 *
 * L'adresse est publique et sans compte : n'importe qui peut y écrire, et tout
 * ce qui y entre est ensuite archivé en base. Relevé du 27/12/2026 sur 40 jours
 * réels : 48 événements au plus pour un appareil dans une journée, 112 pour
 * tout le site, 153 octets pour la plus longue ligne.
 *
 *   · PAR APPAREIL, contre un onglet devenu fou. Trois heures de parties
 *     enchaînées font environ 500 événements : aucun joueur n'y touche. ⚠️
 *     L'identifiant vient du client, donc quelqu'un qui en change à chaque envoi
 *     passe à côté — c'est la limite suivante qui l'arrête.
 *   · POUR TOUT LE SITE : ce que le stockage accepte de porter en un jour. Son
 *     prix est écrit : la remplir exprès prive de mesure le reste du jour.
 *   · PAR LIGNE : sans elle, la précédente compterait des lignes de 16 Ko.
 *
 * Le flot de REQUÊTES, lui, s'arrête au pare-feu de Vercel, avant d'arriver ici
 * (docs/DEPLOIEMENT.md §7) : le compter par IP dans ce fichier voudrait dire
 * manipuler une IP, ce que cette collecte ne fait jamais.
 */
export const MAX_PAR_APPAREIL = 2_000;
export const MAX_PAR_JOUR = 50_000;
export const MAX_LIGNE = 1_000;

/* ------------------------------------------------------------------ *
 * Stockage
 * ------------------------------------------------------------------ */

/** 40 jours : de quoi calculer un D7 avec de la marge, et rien de plus. */
const TTL_S = 40 * 24 * 60 * 60;

/**
 * Clé du jour de RÉCEPTION. À ne pas confondre avec le champ `day` d'un
 * événement, qui est l'âge du joueur en jours : celui-là sert au calcul des
 * cohortes, celle-ci ne sert qu'à découper le stockage et à le faire expirer.
 */
export const dayKey = (at: number): string => `ev:${new Date(at).toISOString().slice(0, 10)}`;

interface Upstash {
  url: string;
  token: string;
}

/**
 * Les identifiants, lus à chaque appel plutôt que figés à l'import : c'est ce
 * qui rend la fonction testable sans réinitialiser le module.
 *
 * DEUX jeux de noms, parce que Vercel n'injecte pas les mêmes selon le chemin
 * d'installation : l'intégration Marketplace « Upstash for Redis » pose
 * KV_REST_API_URL / KV_REST_API_TOKEN, l'intégration Upstash directe pose
 * UPSTASH_REDIS_REST_*. Même API REST derrière, seuls les noms changent.
 *
 * N'en lire qu'un seul était une panne muette de plus : sans correspondance, on
 * retombe sur console.log, la fonction répond 204, et il n'y a jamais de D7 —
 * ce qui ne se découvre qu'une semaine trop tard.
 *
 * ⚠️ Par `cleanEnv`, comme `_debit.ts` : un BOM ou un blanc collé devant la
 * valeur (CLAUDE.md §3) faisait tout tomber dans le journal de la fonction, en
 * silence — exactement la panne décrite juste au-dessus.
 */
function upstash(): Upstash | null {
  const url = cleanEnv(process.env.UPSTASH_REDIS_REST_URL) ?? cleanEnv(process.env.KV_REST_API_URL);
  const token = cleanEnv(process.env.UPSTASH_REDIS_REST_TOKEN) ?? cleanEnv(process.env.KV_REST_API_TOKEN);
  return url && token ? { url, token } : null;
}

/**
 * Plusieurs commandes en un aller-retour ; rend leurs résultats, lève sur une
 * panne. Le joueur n'attend pas la réponse, mais l'instance, elle, la paie : une
 * panne d'Upstash ne doit pas tenir la fonction ouverte, d'où le délai.
 */
async function pipeline(conf: Upstash, commandes: string[][], delaiMs: number): Promise<unknown[]> {
  const res = await fetch(`${conf.url}/pipeline`, {
    method: "POST",
    headers: { Authorization: `Bearer ${conf.token}`, "Content-Type": "application/json" },
    body: JSON.stringify(commandes),
    signal: AbortSignal.timeout(delaiMs),
  });
  if (!res.ok) throw new Error(`upstash ${res.status}`);
  // Une réponse illisible n'annule pas ce qui vient d'être écrit.
  const lu = (await res.json().catch(() => [])) as { result?: unknown }[];
  return Array.isArray(lu) ? lu.map((r) => r?.result) : [];
}

/**
 * Cet appareil a-t-il dépassé sa part du jour ? Compte, puis répond.
 *
 * Une panne laisse PASSER, comme `_debit.ts` : perdre une protection vaut mieux
 * que perdre les mesures de tout le monde.
 */
async function appareilEpuise(id: string, combien: number, at: number): Promise<boolean> {
  const conf = upstash();
  if (!conf) return false;
  const cle = `deb:mesure:${new Date(at).toISOString().slice(0, 10)}:${id}`;
  try {
    const [compte] = await pipeline(conf, [["INCRBY", cle, String(combien)], ["EXPIRE", cle, "90000"]], 1000);
    const total = Number(compte ?? 0);
    // Une fois par appareil et par jour, et sans dire lequel.
    if (total > MAX_PAR_APPAREIL && total - combien <= MAX_PAR_APPAREIL) console.log("collect_quota_appareil");
    return total > MAX_PAR_APPAREIL;
  } catch {
    return false;
  }
}

/**
 * Écrit le lot en un aller-retour, quel que soit le nombre d'événements :
 * `RPUSH` accepte toutes les lignes d'un coup, et le pipeline y ajoute
 * l'expiration. Le quota gratuit se compte en commandes.
 *
 * `LTRIM` porte le plafond du jour. Il garde la TÊTE de la liste : ce qui est
 * déjà entré ne bouge pas, et l'archive repère un événement par son rang
 * (`scripts/archive-evenements.mjs`).
 */
export async function sink(lines: string[], at: number): Promise<void> {
  if (!lines.length) return;
  const conf = upstash();
  if (!conf) {
    for (const line of lines) console.log(line);
    return;
  }
  const key = dayKey(at);
  try {
    const [longueur] = await pipeline(
      conf,
      [
        ["RPUSH", key, ...lines],
        ["EXPIRE", key, String(TTL_S)],
        ["LTRIM", key, "0", String(MAX_PAR_JOUR - 1)],
      ],
      2000,
    );
    // Une seule fois : quand le plafond vient d'être atteint, pas à chaque refus.
    const total = Number(longueur ?? 0);
    if (total >= MAX_PAR_JOUR && total - lines.length < MAX_PAR_JOUR) console.log(`collect_plafond_jour ${key}`);
  } catch (err) {
    // Perdre une mesure ne doit jamais casser une partie. On tombe dans les
    // logs — au moins la soirée en cours reste lisible — et on répond 204.
    console.log(`collect_sink_error ${String(err)}`);
    for (const line of lines) console.log(line);
  }
}

/**
 * Un texte que PostgreSQL acceptera.
 *
 * ⚠️ Le caractère nul et une moitié d'emoji sont du JSON valide et une ERREUR
 * pour `jsonb`. Une seule ligne de ce genre faisait échouer la recopie du matin
 * entière, chaque matin, jusqu'à ce que Redis efface les jours en attente. Et
 * la moitié d'emoji n'a pas besoin d'un malveillant : `slice` en fabrique une
 * dès qu'un avis se termine au milieu d'un emoji. D'où l'ordre : couper, puis
 * nettoyer.
 */
const texteSur = (s: string): string => s.replaceAll("\u0000", "").replace(/\p{Cs}/gu, "");

/** Le nom d'un champ, tel que notre client en écrit. Le reste n'est pas de lui. */
const CHAMP = /^[A-Za-z_]\w{0,39}$/;

function clean(v: unknown, ev: string, cle: string): unknown {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "boolean") return v;
  if (typeof v === "string") {
    const long = TEXTE_LONG[ev];
    return texteSur(v.slice(0, long && long.cle === cle ? long.max : 40));
  }
  return undefined;
}

export const config = { runtime: "edge" };

export default async function handler(req: Request): Promise<Response> {
  if (req.method !== "POST") return new Response("method not allowed", { status: 405 });

  const raw = await req.text();
  if (raw.length > MAX_BODY) return new Response("too large", { status: 413 });

  const lu = litObjet(raw);
  if (!lu) return new Response("bad json", { status: 400 });
  const payload = lu as unknown as Payload;

  const id = typeof payload.id === "string" ? texteSur(payload.id.slice(0, 16)) : null;
  const day = Number.isInteger(payload.day) ? payload.day : null;
  if (!id || day === null || !Array.isArray(payload.batch)) {
    return new Response("bad payload", { status: 400 });
  }

  const received = Date.now();
  const lines: string[] = [];
  for (const e of payload.batch.slice(0, MAX_BATCH)) {
    if (!e || typeof e.ev !== "string" || !(ALLOWED.has(e.ev) || e.ev === EV_SONDE)) continue;
    const out: Record<string, unknown> = { id, day, ev: e.ev, at: received };
    for (const [k, v] of Object.entries(e)) {
      // `id`, `day` et `at` appartiennent à la LIGNE, pas à l'événement : les
      // laisser passer permettait à un client de signer ses mesures du nom
      // d'un autre, d'un autre jour et d'une autre heure (audit S5, mesuré).
      if (RESERVES.has(k) || !CHAMP.test(k)) continue;
      const c = clean(v, e.ev, k);
      if (c !== undefined) out[k] = c;
    }
    const ligne = JSON.stringify(out);
    if (ligne.length <= MAX_LIGNE) lines.push(ligne);
  }
  if (lines.length && !(await appareilEpuise(id, lines.length, received))) await sink(lines, received);

  // 204 : le client n'attend rien et ne doit rien avoir à traiter
  return new Response(null, { status: 204 });
}
