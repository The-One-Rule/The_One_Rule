/**
 * `api/authcb.ts` est le retour OAuth RÉEL en production (Google refuse une
 * URI de redirection qui porte `?a=callback`), et aucun test ne l'appelait :
 * la couverture le donnait à 0 %. Ce qu'il doit faire tient en une phrase —
 * rappeler `traite` avec l'action forcée — donc un seul cas suffit à
 * prouver qu'il passe la main au bon endroit : un état forgé y est refusé
 * exactement comme sur `?a=callback`.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import authcb from "../api/authcb";
import auth from "../api/auth";

beforeEach(() => {
  vi.stubEnv("TOR_AUTH_SECRET", "secret-de-test-assez-long-pour-ne-pas-etre-ridicule");
  vi.stubEnv("TOR_APP_URL", "https://www.theonerule.party");
  vi.stubEnv("DATABASE_URL", "postgresql://test@127.0.0.1:1/aucune");
  vi.stubEnv("GOOGLE_CLIENT_ID", "google-id");
  vi.stubEnv("GOOGLE_CLIENT_SECRET", "google-secret");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("le point d'entrée du retour OAuth", () => {
  it("rejoue le retour de `api/auth.ts`, sans paramètre d'action", async () => {
    const res = await authcb.fetch(new Request("https://www.theonerule.party/api/authcb?code=c&state=forge"));
    expect(res.status).toBe(302);
    expect(res.headers.get("Location")).toContain("#compte=etat_invalide");
  });

  it("⚠️ transmet le cookie-témoin : sans lui, plus personne ne se connecterait", async () => {
    // La requête est RECONSTRUITE sur une autre URL avant d'être passée à
    // `traite`. Si le cookie s'y perdait, chaque connexion échouerait en
    // « expirée » — et les tests de `traite`, eux, resteraient verts.
    const depart = await auth.fetch(new Request("https://www.theonerule.party/api/auth?a=start&f=google"));
    const etat = new URL(depart.headers.get("location")!).searchParams.get("state")!;
    vi.stubGlobal("fetch", vi.fn(async () => new Response("non", { status: 500 })));
    const res = await authcb.fetch(
      new Request(`https://www.theonerule.party/api/authcb?code=c&state=${encodeURIComponent(etat)}`, {
        headers: { Cookie: depart.headers.get("set-cookie")!.split(";")[0]! },
      }),
    );
    // « echec » : le témoin est passé, et c'est l'échange du code qui a refusé.
    expect(res.headers.get("Location")).toContain("#compte=echec");
  });
});
