/**
 * @vitest-environment jsdom
 *
 * UN APPAREIL, PLUSIEURS COMPTES — et une session fermée le reste.
 *
 * Alice prête son téléphone à Bob. Rejoué sur le code d'avant : le carnet et la
 * série de Bob finissaient dans le compte d'Alice (un maximum, donc sans retour
 * possible), et un run d'Alice partait au classement sous le nom de Bob.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { signeJeton } from "../server/jeton";
import { agregatsVides, fusionne } from "../shared/compte";
import type { Agregats } from "../shared/compte";

const ALICE = "11111111-1111-4111-8111-111111111111";
const BOB = "22222222-2222-4222-8222-222222222222";
const SECRET = "secret-de-test-assez-long-pour-ne-pas-etre-ridicule";
const jeton = (sub: string, psd: string, maintenant?: number): string => signeJeton({ sub, psd, gly: 3, vj: 1 }, SECRET, maintenant);

interface Base {
  [id: string]: { pseudo: string; glyphe: number; agregats: Agregats };
}
interface Appel {
  route: string;
  qui: string;
  corps: Record<string, unknown>;
}

const qui = (init?: RequestInit): string => {
  const t = String((init?.headers as Record<string, string> | undefined)?.Authorization ?? "").split(".")[1] ?? "";
  return (JSON.parse(Buffer.from(t, "base64url").toString() || "{}") as { sub?: string }).sub ?? "";
};
const json = (o: unknown): Response => new Response(JSON.stringify(o), { status: 200 });

async function appareil(base: Base) {
  vi.resetModules();
  localStorage.clear();
  const appels: Appel[] = [];
  const reseau = { ligne: true, retient: null as Promise<void> | null };
  vi.stubGlobal("fetch", async (u: string, init?: RequestInit) => {
    if (!reseau.ligne) throw new Error("hors ligne");
    const id = qui(init);
    const corps = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
    const route = /a=(\w+)/.exec(u)?.[1] ?? (u.includes("perf") ? "perf" : "profil");
    appels.push({ route, qui: id, corps });
    if (route === "fusion") {
      if (reseau.retient) await reseau.retient;
      base[id]!.agregats = fusionne(base[id]!.agregats, corps.agregats as Agregats);
      return json({ moi: { id, creeLe: 0, ...base[id] }, jeton: jeton(id, base[id]!.pseudo) });
    }
    if (route === "identite") {
      base[id]!.pseudo = String(corps.pseudo);
      base[id]!.glyphe = Number(corps.glyphe);
      return json({ moi: { id, creeLe: 0, ...base[id] }, jeton: jeton(id, base[id]!.pseudo) });
    }
    if (route === "perf") return json({ enregistre: true, score: 1, cleared: false, dureeMs: 1, verdict: "humain" });
    return json({ ok: true });
  });
  return {
    C: await import("../src/compte/index"),
    R: await import("../src/compte/revendication"),
    F: await import("../src/compte/file"),
    P: await import("../src/game/progress"),
    appels,
    reseau,
  };
}

const compte = (pseudo: string, plus: Partial<Agregats> = {}) => ({ pseudo, glyphe: 3, agregats: { ...agregatsVides(), ...plus } });

afterEach(() => vi.unstubAllGlobals());

describe("le téléphone prêté", () => {
  it("⚠️ la progression de l'ami n'entre jamais dans le compte du propriétaire", async () => {
    const base: Base = {
      [ALICE]: compte("ALICE"),
      [BOB]: compte("BOB", { serie: { count: 57, lastDay: 400 }, carnet: { gaucher: { best: 99, cleared: true } } } as Partial<Agregats>),
    };
    const { C, R } = await appareil(base);
    C.poseJeton(jeton(ALICE, "ALICE"));
    await R.synchronise();
    expect(R.appareilAMoi()).toBe(true);
    C.deconnexion();
    C.poseJeton(jeton(BOB, "BOB"));
    await R.synchronise();
    expect(R.appareilAMoi()).toBe(false);
    C.deconnexion();
    C.poseJeton(jeton(ALICE, "ALICE"));
    await R.synchronise();
    expect(base[ALICE]!.agregats.carnet.gaucher).toBeUndefined();
    expect(base[ALICE]!.agregats.serie.count).toBe(0);
    expect(base[BOB]!.agregats.carnet.gaucher?.best, "et Bob garde le sien").toBe(99);
  });

  it("⚠️ un run resté en file attend celui qui l'a joué", async () => {
    const { C, F, appels, reseau } = await appareil({ [ALICE]: compte("ALICE"), [BOB]: compte("BOB") });
    C.poseJeton(jeton(ALICE, "ALICE"));
    reseau.ligne = false;
    F.enfile({ mode: "daily", jour: 300, inputs: [{ t: 1, k: "c", i: 0 }], pose: 1, valeur: 34, valeur2: 9 });
    await F.vide();
    C.deconnexion();
    reseau.ligne = true;
    C.poseJeton(jeton(BOB, "BOB"));
    await F.vide();
    expect(appels.filter((a) => a.route === "perf")).toEqual([]);
    C.deconnexion();
    C.poseJeton(jeton(ALICE, "ALICE"));
    await F.vide();
    expect(appels.filter((a) => a.route === "perf").map((a) => a.qui)).toEqual([ALICE]);
  });

  it("un run joué SANS compte part avec le premier qui se connecte", async () => {
    const { C, F, appels } = await appareil({ [BOB]: compte("BOB") });
    F.enfile({ mode: "daily", jour: 300, inputs: [], pose: 1, valeur: 3, valeur2: 9 });
    C.poseJeton(jeton(BOB, "BOB"));
    await F.vide();
    expect(appels.filter((a) => a.route === "perf").map((a) => a.qui)).toEqual([BOB]);
  });
});

describe("se déconnecter", () => {
  it("⚠️ une synchro encore en vol ne reconnecte pas", async () => {
    const { C, R, P, reseau } = await appareil({ [ALICE]: compte("ALICE") });
    let lache = (): void => {};
    reseau.retient = new Promise((ok) => (lache = ok));
    C.poseJeton(jeton(ALICE, "ALICE"));
    const enCours = R.synchronise();
    await Promise.resolve();
    C.deconnexion();
    lache();
    await enCours;
    expect(C.estConnecte()).toBe(false);
    expect(localStorage.getItem("oneRule.compte.v1")).toBeNull();
    expect(P.load().compte.revendiquePar).toBeNull();
  });

  it("⚠️ l'autre onglet l'apprend", async () => {
    const { C } = await appareil({});
    C.poseJeton(jeton(ALICE, "ALICE"));
    // Ce que fait l'onglet d'à côté : le stockage change, puis l'événement.
    localStorage.removeItem("oneRule.compte.v1");
    window.dispatchEvent(new StorageEvent("storage", { key: "oneRule.compte.v1" }));
    expect(C.jetonPourSalon()).toBeUndefined();
  });
});

describe("changer de nom hors ligne", () => {
  it("⚠️ le nouveau nom monte à la synchro suivante, l'ancien ne revient pas", async () => {
    const base: Base = { [ALICE]: compte("ANCIEN") };
    const { C, R, P, reseau } = await appareil(base);
    C.poseJeton(jeton(ALICE, "ANCIEN"));
    await R.synchronise();
    reseau.ligne = false;
    P.mutate((s) => {
      s.ranked.name = "NOUVEAU";
      s.compte.glyphe = 42;
    });
    expect(await R.envoieIdentite()).toBeNull();
    reseau.ligne = true;
    await R.synchronise();
    expect(base[ALICE]).toMatchObject({ pseudo: "NOUVEAU", glyphe: 42 });
    expect(P.load().ranked.name).toBe("NOUVEAU");
    expect(P.load().compte).toEqual({ revendiquePar: ALICE, glyphe: 42 });
  });
});
