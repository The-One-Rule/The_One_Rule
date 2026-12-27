/**
 * BASE SATURÉE ≠ BUG, ET LE QUOTA AVANT LA BASE (test de charge d'un ami,
 * 16/12/2026 au soir : sous un flot, les routes répondaient 500).
 *
 * Quatre choses, chacune avec des dents :
 *   1. `estSaturation` reconnaît les formes d'erreur MESURÉES contre
 *      PostgreSQL (voir `api/_panne.ts`), et seulement elles — une division
 *      par zéro reste un bug. La forme RÉELLE, venue de l'adaptateur, est
 *      éprouvée dans `depot-contrat.test.ts` : si une montée de version de
 *      Prisma la change, c'est là que ça tombera ;
 *   2. `protege` répond 503 + `Retry-After` à une saturation, 500 au reste,
 *      toujours en JSON ;
 *   3. CHAQUE route qui touche la base passe par `protege` — `moi`, `amis`
 *      et `auth` n'attrapaient rien, et la plateforme servait sa page 500 ;
 *   4. un compte qui a épuisé son quota est refusé SANS lecture en base :
 *      jusqu'ici `parId` passait avant `consomme`, et se faire refuser
 *      coûtait quand même une requête au pool.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { RETRY_AFTER_S, estSaturation, protege } from "../api/_panne";
import { DepotMemoire, utilisateurNeuf } from "../api/_depot";
import { signeJeton } from "../server/jeton";
import { traite as moi } from "../api/moi";
import { traite as amis } from "../api/amis";
import { traite as boutique } from "../api/boutique";
import { traite as perf } from "../api/perf";
import { traite as auth } from "../api/auth";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** Une erreur Prisma telle que l'adaptateur `pg` la livre (mesuré). */
const prisma = (code: string, cause?: Record<string, unknown>) =>
  Object.assign(new Error(`erreur ${code}`), { code, meta: cause ? { driverAdapterError: { name: "DriverAdapterError", cause } } : {} });

describe("estSaturation — les formes mesurées contre PostgreSQL 16", () => {
  it.each([
    ["pool plein, transaction en attente", prisma("P2028")],
    ["transaction expirée", prisma("P2028")],
    ["statement timeout", prisma("P2010", { kind: "postgres", originalCode: "57014" })],
    ["serveur injoignable", prisma("P2010", { kind: "DatabaseNotReachable", host: "h", port: 1 })],
    ["trop de connexions", prisma("P2037", { kind: "TooManyConnections", originalCode: "53300" })],
    ["pool plein hors transaction (Error nue de pg-pool)", new Error("timeout exceeded when trying to connect")],
    ["connexion coupée par le pooler", new Error("Connection terminated unexpectedly")],
    ["erreur pg brute 53300", Object.assign(new Error("too many clients"), { code: "53300" })],
    ["enveloppée", new Error("boum", { cause: prisma("P2028") })],
  ])("saturation : %s", (_nom, e) => {
    expect(estSaturation(e)).toBe(true);
  });

  it.each([
    ["division par zéro (P2010 aussi !)", prisma("P2010", { kind: "postgres", originalCode: "22012" })],
    ["violation d'unicité", prisma("P2002", { kind: "UniqueConstraintViolation", originalCode: "23505" })],
    ["bug de code", new TypeError("cannot read properties of undefined")],
    ["chaîne", "boum"],
    ["rien", undefined],
  ])("PAS une saturation : %s", (_nom, e) => {
    expect(estSaturation(e)).toBe(false);
  });
});

describe("protege — 503 pour « occupé », 500 pour « cassé »", () => {
  it("saturation → 503, Retry-After, JSON, et un journal qui le dit", async () => {
    const avert = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const res = await protege("essai", async () => { throw prisma("P2028"); })(new Request("https://x.test/"));
    expect(res.status).toBe(503);
    expect(res.headers.get("Retry-After")).toBe(String(RETRY_AFTER_S));
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(await res.json()).toEqual({ error: "indisponible" });
    expect(avert.mock.calls[0]?.[0]).toMatch(/^essai_base_saturee /);
  });

  it("bug → 500, JSON, sans Retry-After", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const res = await protege("essai", async () => { throw new TypeError("x is undefined"); })(new Request("https://x.test/"));
    expect(res.status).toBe(500);
    expect(res.headers.get("Retry-After")).toBeNull();
    expect(await res.json()).toEqual({ error: "interne" });
    expect(err.mock.calls[0]?.[0]).toMatch(/^essai_erreur /);
  });

  it("une réponse normale passe telle quelle", async () => {
    const r = new Response("ok", { status: 201 });
    expect(await protege("essai", async () => r)(new Request("https://x.test/"))).toBe(r);
  });
});

describe("chaque route qui touche la base passe par `protege`", () => {
  const API = join(__dirname, "..", "api");
  // `collect` n'ouvre jamais la base (Redis, et sa propre politique : 204).
  const routes = readdirSync(API).filter((f) => f.endsWith(".ts") && !f.startsWith("_") && f !== "collect.ts");

  it("la liste n'est pas vide (le test ne passe pas à vide)", () => {
    expect(routes.sort()).toEqual(["amis.ts", "auth.ts", "authcb.ts", "boutique.ts", "moi.ts", "perf.ts"]);
  });

  it.each(routes)("%s", (f) => {
    const texte = readFileSync(join(API, f), "utf8");
    expect(texte).toMatch(/const entree = protege\("/);
    expect(texte).toMatch(/export default \{ fetch: entree \}/);
  });
});

describe("le quota passe AVANT la base", () => {
  const ENV = {
    TOR_AUTH_SECRET: "secret-de-test-assez-long-pour-ne-pas-etre-ridicule",
    TOR_APP_URL: "https://www.theonerule.party",
    GOOGLE_CLIENT_ID: "g",
    GOOGLE_CLIENT_SECRET: "g",
    UPSTASH_REDIS_REST_URL: "https://exemple.upstash.io",
    UPSTASH_REDIS_REST_TOKEN: "jeton",
  };
  const ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

  /** Un Upstash dont TOUS les compteurs sont déjà épuisés. */
  const quotasEpuises = () =>
    vi.stubGlobal("fetch", vi.fn(async () => Response.json([{ result: 1_000_000 }, { result: 1 }])));

  /** Un dépôt qui compte ses lectures de compte. */
  async function depotEspion() {
    const d = new DepotMemoire();
    await d.cree(utilisateurNeuf(ID, 0), { fournisseur: "google", idExterne: "g1" });
    const parId = vi.spyOn(d, "parId");
    return { d, parId };
  }

  const req = (chemin: string, methode: "GET" | "POST") =>
    new Request(`https://www.theonerule.party/api/${chemin}`, {
      method: methode,
      headers: { Authorization: `Bearer ${signeJeton({ sub: ID, psd: "", gly: 0, vj: 0 }, ENV.TOR_AUTH_SECRET)}` },
      ...(methode === "POST" ? { body: "{}" } : {}),
    });

  it.each([
    ["moi (lecture)", "moi?a=profil", "GET", moi],
    ["moi (écriture)", "moi?a=identite", "POST", moi],
    ["amis (lecture)", "amis", "GET", amis],
    ["amis (écriture)", "amis?a=ajoute", "POST", amis],
    ["boutique (lecture)", "boutique", "GET", boutique],
    ["boutique (écriture)", "boutique?a=porte", "POST", boutique],
    ["perf (envoi d'un run)", "perf", "POST", perf],
    ["auth (renouvellement du jeton)", "auth?a=refresh", "POST", auth],
    ["auth (se déconnecter partout)", "auth?a=revoke", "POST", auth],
    // L'action vient du client : celles-ci n'ont pas de quota à elles, et
    // passaient donc sans limite, en lisant le compte à chaque fois.
    ["moi (action inventée)", "moi?a=nimporte", "POST", moi],
    ["moi (profil en POST)", "moi?a=profil", "POST", moi],
    ["moi (POST sans action)", "moi", "POST", moi],
    ["moi (nom hérité d'Object)", "moi?a=constructor", "POST", moi],
  ] as const)("%s : 429 + Retry-After, et AUCUNE lecture en base", async (_nom, chemin, methode, traite) => {
    const { d, parId } = await depotEspion();
    quotasEpuises();
    const res = await (traite as (r: Request, e: Record<string, string>, d: DepotMemoire) => Promise<Response>)(req(chemin, methode), ENV, d);
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("60");
    expect(parId).not.toHaveBeenCalled();
  });

  it("sous le quota, la même requête passe et lit le compte (le test n'est pas vide)", async () => {
    const { d, parId } = await depotEspion();
    vi.stubGlobal("fetch", vi.fn(async () => Response.json([{ result: 1 }, { result: 1 }])));
    const res = await moi(req("moi?a=profil", "GET"), ENV, d);
    expect(res.status).toBe(200);
    expect(parId).toHaveBeenCalledOnce();
  });
});

describe("la répartition du jour se met en cache CDN, le podium non", () => {
  const ENV = { TOR_AUTH_SECRET: "secret-de-test-assez-long-pour-ne-pas-etre-ridicule" };
  it("répartition : en cache partagé 30 s — sa réponse ne dépend d'aucun jeton", async () => {
    const res = await perf(new Request("https://x.test/api/perf?a=repartition&jour=300"), ENV, new DepotMemoire());
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toMatch(/^public, .*s-maxage=30/);
  });
  it("podium : jamais en cache — un jeton y marque SA ligne", async () => {
    const res = await perf(new Request("https://x.test/api/perf?a=top&jour=300"), ENV, new DepotMemoire());
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });
});
