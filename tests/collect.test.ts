import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import handler, { ALLOWED, dayKey, MAX_LIGNE, MAX_PAR_APPAREIL, MAX_PAR_JOUR } from "../api/collect";
import { EVENT_NAMES } from "../src/analytics";

/* ------------------------------------------------------------------ *
 * Le collecteur d'événements
 *
 * Ce qui est en jeu ici n'est pas la mesure elle-même, c'est qu'elle SURVIVE :
 * la version précédente écrivait dans des logs éphémères, ce qui rendait un D7
 * impossible à calculer sans qu'aucun test ne s'en plaigne.
 * ------------------------------------------------------------------ */

function post(body: unknown): Request {
  return new Request("https://exemple.test/api/collect", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

const lot = (...evs: string[]) => ({
  id: "abc123",
  day: 3,
  batch: evs.map((ev) => ({ ev, ts: 1 })),
});

/** Branche un Upstash factice et rend la liste des appels réseau effectués. */
function upstash(status = 200) {
  vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://redis.test");
  vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "jeton");
  const calls: Array<{ url: string; init: RequestInit }> = [];
  vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return Promise.resolve(new Response("[]", { status }));
  });
  return calls;
}

const bodyOf = (call: { init: RequestInit }) => JSON.parse(String(call.init.body));
/** Le premier appel compte l'appareil (`INCRBY`) ; celui-ci écrit les lignes. */
const ecriture = (calls: { url: string; init: RequestInit }[]) =>
  calls.find((c) => bodyOf(c)[0][0] === "RPUSH")!;

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("collecteur d'événements", () => {
  it("compte l'appareil, puis pousse tout le lot en un seul aller-retour", async () => {
    // Le quota gratuit se compte en commandes, pas en octets : un RPUSH par
    // événement épuiserait la réserve d'une soirée de test.
    const calls = upstash();
    const res = await handler(post(lot("first_open", "run_end")));

    expect(res.status).toBe(204);
    expect(calls).toHaveLength(2);
    expect(bodyOf(calls[0]!)[0].slice(0, 1)).toEqual(["INCRBY"]);
    expect(calls[1]!.url).toBe("https://redis.test/pipeline");
    expect(calls[1]!.init.headers).toMatchObject({ Authorization: "Bearer jeton" });

    const [push, expire] = bodyOf(calls[1]!);
    expect(push[0]).toBe("RPUSH");
    expect(push).toHaveLength(4); // commande, clé, deux lignes
    expect(expire[0]).toBe("EXPIRE");
    expect(expire[1]).toBe(push[1]); // l'expiration porte sur la clé qu'on vient d'écrire
  });

  it("écrit des lignes que le rapport sait relire", async () => {
    // scripts/report.mjs n'exige que trois champs : id, ev, day. S'ils
    // disparaissent, la mesure devient silencieusement inexploitable.
    const calls = upstash();
    await handler(post(lot("visit_end")));

    const line = JSON.parse(bodyOf(ecriture(calls))[0][2]);
    expect(line).toMatchObject({ id: "abc123", day: 3, ev: "visit_end" });
    expect(typeof line.at).toBe("number");
  });

  it("⚠️ un événement ne réécrit ni l'identifiant, ni le jour, ni l'heure de réception", async () => {
    // Audit S5, mesuré : `{ id: "quelqu-un", day: 1, at: 0 }` dans un événement
    // remplaçait les trois champs de la ligne. Le rapport en tire D1, l'entonnoir
    // et les joueurs uniques.
    const calls = upstash();
    const avant = Date.now();
    await handler(post({ id: "abc123", day: 3, batch: [{ ev: "run_start", ts: 1, id: "quelqu-un", day: 1, at: 0 }] }));
    const line = JSON.parse(bodyOf(ecriture(calls))[0][2]);
    expect(line).toMatchObject({ id: "abc123", day: 3, ev: "run_start" });
    expect(line.at).toBeGreaterThanOrEqual(avant);
  });

  it("⚠️ rien de ce que la base refuse n'entre : ni caractère nul, ni moitié d'emoji", async () => {
    const calls = upstash();
    await handler(
      post({
        id: "abc\u0000123",
        day: 3,
        batch: [{ ev: "avis_mot", ts: 1, note: 5, texte: "a".repeat(279) + "😀", "cle\u0000": 1, "a b": 2, rule: "sa\u0000ng" }],
      }),
    );
    const brute = bodyOf(ecriture(calls))[0][2] as string;
    expect(JSON.parse(brute)).toMatchObject({ id: "abc123", note: 5, texte: "a".repeat(279), rule: "sang" });
    expect(brute).not.toMatch(/\\u0000|\\ud[89ab]/i);
    expect(Object.keys(JSON.parse(brute)).sort()).toEqual(["at", "day", "ev", "id", "note", "rule", "texte"]);
  });

  it("lit les identifiants Upstash même précédés d'un BOM", async () => {
    // Le piège de CLAUDE.md §3 : sans `cleanEnv`, l'URL devenait « ﻿https://… ».
    const calls = upstash();
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "﻿https://redis.test ");
    await handler(post(lot("first_open")));
    expect(calls[0]!.url).toBe("https://redis.test/pipeline");
  });

  it("découpe le stockage par jour de réception", () => {
    // Clé de rangement, sans rapport avec le `day` d'un événement, qui est
    // l'âge du joueur et sert aux cohortes.
    expect(dayKey(Date.UTC(2026, 7, 13, 22, 57))).toBe("ev:2026-08-13");
    expect(dayKey(Date.UTC(2026, 7, 14, 0, 1))).toBe("ev:2026-08-14");
  });

  it("n'écrit rien quand aucun événement n'est reconnu", async () => {
    const calls = upstash();
    const res = await handler(post(lot("steal_everything")));
    expect(res.status).toBe(204);
    expect(calls).toHaveLength(0);
  });

  it("accepte exactement les événements que le client sait émettre", async () => {
    // La liste blanche est volontairement recopiée ici plutôt qu'importée de
    // src/ : api/ est compilé pour le runtime edge et ne doit pas tirer le jeu
    // derrière lui. Le prix de cette duplication, c'est ce test.
    //
    // Ce qu'il protège est une panne muette : un nom ajouté à EventName mais
    // oublié dans ALLOWED part du navigateur, reçoit un 204, et n'arrive
    // jamais. Ça ne se voit qu'en cherchant les chiffres, une semaine trop tard.
    expect([...ALLOWED].sort()).toEqual([...EVENT_NAMES].sort());
  });

  it("laisse passer l'entonnoir social jusqu'au stockage", async () => {
    // Le bout en bout des quatre événements qui décident du prochain chantier.
    const calls = upstash();
    await handler(post(lot("duel_sent", "duel_opened", "invite_sent", "invite_opened")));

    const lignes = bodyOf(ecriture(calls))[0]
      .slice(2)
      .map((l: string) => JSON.parse(l).ev);
    expect(lignes).toEqual(["duel_sent", "duel_opened", "invite_sent", "invite_opened"]);
  });

  it("répond 204 même quand le stockage tombe", async () => {
    // Perdre une mesure ne doit jamais remonter jusqu'au joueur, sinon le
    // client réessaie et double les événements.
    const calls = upstash(500);
    const res = await handler(post(lot("run_end")));
    expect(res.status).toBe(204);
    // Le compteur en panne n'empêche pas d'essayer d'écrire.
    expect(calls).toHaveLength(2);
  });

  it("accepte les DEUX conventions de nommage Upstash", async () => {
    // Vercel n'injecte pas les mêmes noms selon le chemin d'installation :
    // l'intégration Marketplace « Upstash for Redis » pose KV_REST_API_*,
    // l'intégration Upstash directe pose UPSTASH_REDIS_REST_*. N'en lire
    // qu'un seul produit une panne muette — 204 rendu, rien stocké, D7
    // incalculable, et ça ne se voit qu'en cherchant les chiffres.
    vi.stubEnv("KV_REST_API_URL", "https://marketplace.test");
    vi.stubEnv("KV_REST_API_TOKEN", "jeton-kv");
    const calls: Array<{ url: string; init: RequestInit }> = [];
    vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return Promise.resolve(new Response("[]", { status: 200 }));
    });

    const res = await handler(post(lot("first_open")));
    expect(res.status).toBe(204);
    expect(calls).toHaveLength(2);
    expect(calls[0]!.url).toBe("https://marketplace.test/pipeline");
    expect(calls[0]!.init.headers).toMatchObject({ Authorization: "Bearer jeton-kv" });
  });

  it("retombe sur les logs quand Upstash n'est pas configuré", async () => {
    // Le cas du développement local : la collecte reste utilisable, sans mémoire.
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    vi.stubGlobal("fetch", () => Promise.reject(new Error("aucun réseau attendu")));

    const res = await handler(post(lot("first_open")));
    expect(res.status).toBe(204);
    expect(log).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String(log.mock.calls[0]![0]))).toMatchObject({ ev: "first_open" });
  });

  it("refuse ce qu'un endpoint public ne doit pas accepter", async () => {
    expect((await handler(new Request("https://exemple.test/api/collect"))).status).toBe(405);
    const mauvais = new Request("https://exemple.test/api/collect", { method: "POST", body: "{" });
    expect((await handler(mauvais)).status).toBe(400);
    expect((await handler(post({ id: 7, day: 1, batch: [] }))).status).toBe(400);
  });
});

/* ------------------------------------------------------------------ *
 * Ce qu'un jour peut recevoir
 * ------------------------------------------------------------------ */

/** Un Redis factice qui TIENT ses comptes : les quatre commandes de la collecte. */
function redis() {
  vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://redis.test");
  vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "jeton");
  const nombres = new Map<string, number>();
  const listes = new Map<string, string[]>();
  const expire = new Set<string>();
  const corps: string[] = [];
  const execute = ([nom, cle, ...args]: string[]): unknown => {
    if (nom === "INCRBY") return nombres.set(cle!, (nombres.get(cle!) ?? 0) + Number(args[0])).get(cle!);
    if (nom === "EXPIRE") return expire.add(cle!) && 1;
    const l = listes.get(cle!) ?? listes.set(cle!, []).get(cle!)!;
    if (nom === "RPUSH") return l.push(...args);
    if (nom === "LTRIM") return listes.set(cle!, l.slice(Number(args[0]), Number(args[1]) + 1)) && "OK";
    throw new Error(`commande inattendue : ${nom}`);
  };
  vi.stubGlobal("fetch", (_url: string, init: RequestInit) => {
    corps.push(String(init.body));
    const rep = (JSON.parse(String(init.body)) as string[][]).map((c) => ({ result: execute(c) }));
    return Promise.resolve(new Response(JSON.stringify(rep)));
  });
  return { nombres, listes, expire, corps };
}

describe("ce qu'un jour peut recevoir", () => {
  const JOUR = Date.UTC(2026, 11, 27, 12);
  const cle = dayKey(JOUR);
  const envoie = (id: string, n = 1) => handler(post({ ...lot(...Array<string>(n).fill("run_start")), id }));

  beforeEach(() => {
    vi.useFakeTimers({ now: JOUR, toFake: ["Date"] });
    vi.spyOn(console, "log").mockImplementation(() => {});
  });
  afterEach(() => vi.useRealTimers());

  it("un appareil au-delà de sa part est ignoré en silence, et lui seul", async () => {
    const r = redis();
    r.nombres.set("deb:mesure:2026-12-27:fou", MAX_PAR_APPAREIL - 1);
    await envoie("fou"); // le dernier admis
    expect(r.listes.get(cle)).toHaveLength(1);

    const res = await envoie("fou");
    expect(res.status, "le joueur ne doit rien en savoir").toBe(204);
    expect(r.listes.get(cle), "et rien n'est écrit").toHaveLength(1);

    await envoie("autre");
    expect(r.listes.get(cle), "un autre appareil passe").toHaveLength(2);
  });

  it("la part se compte en ÉVÉNEMENTS, pas en envois, et repart le lendemain", async () => {
    const r = redis();
    await envoie("abc", 20);
    expect(r.nombres.get("deb:mesure:2026-12-27:abc")).toBe(20);
    expect(r.expire.has("deb:mesure:2026-12-27:abc"), "le compteur s'efface seul").toBe(true);

    r.nombres.set("deb:mesure:2026-12-27:abc", MAX_PAR_APPAREIL);
    vi.setSystemTime(JOUR + 86_400_000);
    await envoie("abc");
    expect(r.listes.get(dayKey(JOUR + 86_400_000))).toHaveLength(1);
  });

  it("⚠️ le plafond du jour garde les PREMIERS arrivés : l'archive les repère par leur rang", async () => {
    const r = redis();
    r.listes.set(cle, Array.from({ length: MAX_PAR_JOUR - 2 }, (_, i) => `ancien-${i}`));
    for (let i = 0; i < 3; i++) await envoie(`nouveau-${i}`, 5);
    const l = r.listes.get(cle)!;
    expect(l).toHaveLength(MAX_PAR_JOUR);
    expect(l[0]).toBe("ancien-0");
    expect(l[MAX_PAR_JOUR - 3]).toBe(`ancien-${MAX_PAR_JOUR - 3}`);
    expect(l.slice(-2).every((x) => x.includes("nouveau-0"))).toBe(true);
  });

  it("chaque plafond atteint se dit UNE fois au journal, sans nommer l'appareil", async () => {
    const r = redis();
    r.nombres.set("deb:mesure:2026-12-27:fou", MAX_PAR_APPAREIL);
    r.listes.set(cle, Array<string>(MAX_PAR_JOUR - 1).fill("x"));
    for (let i = 0; i < 3; i++) await envoie("fou");
    for (let i = 0; i < 3; i++) await envoie("abc", 2);
    const dit = vi.mocked(console.log).mock.calls.map((c) => String(c[0]));
    expect(dit).toEqual(["collect_quota_appareil", `collect_plafond_jour ${cle}`]);
  });

  it("une ligne démesurée est jetée ; le plus long avis possible passe", async () => {
    const r = redis();
    const gonfle = Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`champ${i}`, "x".repeat(40)]));
    await handler(post({ id: "abc", day: 1, batch: [{ ev: "run_start", ts: 1, ...gonfle }] }));
    expect(r.listes.get(cle)).toBeUndefined();

    // 280 guillemets : le pire cas, chacun en prend deux une fois encodé.
    await handler(post({ id: "abc", day: 1, batch: [{ ev: "avis_mot", ts: 1, note: 5, texte: '"'.repeat(280) }] }));
    const [ligne] = r.listes.get(cle)!;
    expect(JSON.parse(ligne!).texte).toHaveLength(280);
    expect(ligne!.length).toBeLessThan(MAX_LIGNE);
  });

  it("un compteur en panne laisse passer : on ne perd pas la mesure de tous pour ça", async () => {
    const r = redis();
    const marche = globalThis.fetch;
    vi.stubGlobal("fetch", (url: string, init: RequestInit) =>
      String(init.body).includes("INCRBY") ? Promise.reject(new Error("panne")) : marche(url, init),
    );
    await envoie("abc");
    expect(r.listes.get(cle)).toHaveLength(1);
  });

  it("⚠️ aucune adresse IP ne sort de la fonction", async () => {
    const r = redis();
    const req = post(lot("run_start"));
    for (const h of ["x-forwarded-for", "x-real-ip", "x-vercel-forwarded-for"]) req.headers.set(h, "203.0.113.7");
    await handler(req);
    expect(r.corps).toHaveLength(2);
    expect(r.corps.join("")).not.toContain("203.0.113.7");
  });
});
