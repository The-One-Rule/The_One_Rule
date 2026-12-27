/**
 * @vitest-environment jsdom
 *
 * UN COMPTE QUI NE RÉPOND PAS n'empêche pas de jouer (décision n°12).
 *
 * Connecté, sur un réseau pendu : COMMENCER restait mort sans un mot, et quand
 * le réseau répondait enfin, la partie se lançait par-dessus l'écran où le
 * joueur était allé entre-temps — en prenant un essai du jour.
 */
import { beforeAll, describe, expect, it, vi } from "vitest";
import { signeJeton } from "../server/jeton";
import { clic, ecran, el, habitue, monte, pompe, touche } from "./helpers/jeu";

const enVol: Array<() => void> = [];

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const jeton = signeJeton(
    { sub: "0f8fad5b-d9cb-469f-a165-70867728950e", psd: "ESSAI", gly: 3, vj: 1 },
    "secret-de-test-assez-long-pour-passer-32",
  );
  localStorage.setItem("oneRule.compte.v1", jeton);
  habitue();
  globalThis.fetch = (() =>
    new Promise((ok) => {
      enVol.push(() => ok({ ok: false, status: 503, json: async () => ({}) } as Response));
    })) as never;
  monte();
  await import("../src/main.ts");
});

const bouton = (): HTMLButtonElement => el("btnGo") as HTMLButtonElement;

describe("le run du jour, compte muet", () => {
  it("quitter l'écran ANNULE l'attente : rien ne se lance derrière", async () => {
    expect(enVol.length, "le démarrage doit attendre le réseau").toBeGreaterThan(0);
    clic("btnDaily");
    expect(ecran()).toBe("brief");
    touche(" ");
    expect(bouton().disabled).toBe(true);
    clic("btnTopReglages");
    await vi.advanceTimersByTimeAsync(60_000);
    pompe(6000);
    expect(ecran()).toBe("reglages");
  });

  it("⚠️ et sans quitter, la partie part en local au bout de quelques secondes", async () => {
    clic("btnDaily");
    expect(bouton().disabled).toBe(false);
    clic("btnGo");
    await vi.advanceTimersByTimeAsync(4100);
    touche(" ");
    pompe(3400);
    expect(ecran()).toBe("partie");
  });
});
