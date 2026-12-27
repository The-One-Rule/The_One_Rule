/**
 * @vitest-environment jsdom
 *
 * UN DÉFI REÇU ne contamine pas les parties suivantes, et un raccourci clavier
 * n'est pas une réponse.
 *
 * Le lien d'un ami ouvert puis quitté restait armé : le RUN DU JOUR se jouait
 * sur SA graine, avec son fantôme, et consommait un essai.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { dailySeed, dayIndex, ruleOfDay } from "../src/game/daily";
import { encodeReplay } from "../src/game/replay";
import { appuie, cache, clic, ecran, el, habitue, monte, pompe, touche } from "./helpers/jeu";

const defi = encodeReplay({ v: 1, seed: 777, ruleId: "pointe", splits: [900, 1800, 2700, 3600] });
const bouton = (id: string): HTMLButtonElement => el(id) as HTMLButtonElement;

beforeAll(async () => {
  // Une date figée : la règle du jour décide de ce que l'écran de fin annonce.
  vi.setSystemTime(new Date("2026-12-27T12:00:00Z"));
  habitue();
  monte();
  await import("../src/main.ts");
});

afterAll(() => {
  vi.useRealTimers();
});

async function colle(fragment: string): Promise<void> {
  const lu = new Promise((ok) => window.addEventListener("hashchange", () => setTimeout(ok, 0), { once: true }));
  location.hash = fragment;
  await lu;
}

describe("un lien collé dans un onglet déjà ouvert", () => {
  it("⚠️ ouvre le défi", async () => {
    expect(ecran()).toBe("home");
    await colle("d=" + defi);
    expect(ecran()).toBe("brief");
    expect(el("briefName").textContent).toBe("LA POINTE");
    expect(bouton("btnGo").disabled).toBe(false);
    expect(location.hash).toBe("");
    // ⚠️ Pas « MÊME PARTIE » : le lien ne porte ni l'allure ni l'appareil.
    expect(el("briefWarn").textContent).toBe("MÊME RÈGLE · L'ADVERSAIRE A TENU 4 MANCHES");
  });

  it("dit qu'un défi abîmé ne s'ouvre pas, au lieu de ne rien faire", async () => {
    touche("Escape");
    expect(ecran()).toBe("home");
    await colle("d=nimporte");
    expect(ecran()).toBe("home");
    expect(cache("toast")).toBe(false);
    expect(el("toastTitre").textContent).toContain("DÉFI");
  });
});

describe("après un défi quitté", () => {
  it("⚠️ le run du jour se joue sur la graine DU JOUR, sans fantôme", async () => {
    await colle("d=" + defi);
    // La barre du bas mène ailleurs sans passer par ÉCHAP : c'est le chemin
    // qui gardait le défi armé.
    clic("btnTopReglages");
    expect(ecran()).toBe("reglages");
    clic("btnDaily");
    expect(ecran()).toBe("brief");
    expect(cache("briefStats"), "les trois chiffres du run du jour").toBe(false);
    touche(" ");
    clic("btnGo");
    pompe(3400);
    expect(ecran()).toBe("partie");
    expect(cache("ghost"), "le fantôme de l'ami").toBe(true);
    // Le journal part en file à la fin du run : c'est là qu'on voit la graine
    // jouée. On laisse mourir le run, et on regarde qu'il est bien du jour.
    for (let t = 0; t < 200_000 && ecran() === "partie" && cache("relance"); t += 160) {
      pompe(160);
      if (!cache("annonce")) appuie("annonce");
    }
    const file = JSON.parse(localStorage.getItem("oneRule.envois.v1") ?? "[]") as Array<{ jour: number }>;
    expect(file.map((e) => e.jour), "un run du jour doit attendre dans la file").toEqual([dayIndex()]);
    expect(dailySeed(dayIndex())).not.toBe(777);
  });

  it("⚠️ une règle rencontrée pour la première fois est ANNONCÉE à la fin", () => {
    expect(ruleOfDay(dayIndex()).id, "la règle de cette date doit être neuve pour ce joueur").not.toBe("sang");
    expect(ecran()).toBe("over");
    expect(cache("decouverte")).toBe(false);
    expect(el("decouverteNom").textContent!.length).toBeGreaterThan(3);
  });
});

describe("le clavier", () => {
  it("⚠️ Ctrl+R à la fin d'un run est laissé au navigateur", () => {
    // Selon les quêtes du jour, le run finit sur la carte de relance ou sur
    // l'écran complet : R relance un run sur les deux.
    pompe(600);
    const avant = [ecran(), cache("relance")];
    const e = touche("r", { ctrlKey: true });
    expect(e.defaultPrevented).toBe(false);
    expect([ecran(), cache("relance")]).toEqual(avant);
  });

  it("⚠️ ESPACE appuie sur le bouton qui a le focus, dans les menus", () => {
    touche("Escape");
    touche("Escape");
    expect(ecran()).toBe("home");
    clic("btnTopReglages");
    expect(touche(" ", {}, el("btnSound")).defaultPrevented).toBe(false);
    // Hors d'un bouton, elle ferait défiler la page.
    expect(touche(" ", {}, document.body).defaultPrevented).toBe(true);
  });

  it("changer de langue dans les réglages repeint l'écran qu'on regarde", () => {
    const avant = el("reglages").textContent!;
    clic("btnLangEn");
    const apres = el("reglages").textContent!;
    expect(apres).not.toBe(avant);
    expect(apres).not.toMatch(/SOMBRE|CLAIR|DÉCOUVERTE/);
  });
});
