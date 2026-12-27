/**
 * LE PREMIER COUP — l'accueil d'un nouveau venu est la première manche
 * (`src/game/premier-coup.ts`, carte « Accueil jouable »).
 *
 * Trois filets, parce que la fonctionnalité tient à trois endroits :
 *
 *   · la DÉCISION (pure) : qui arrive en jouant, et quelle manche attend ;
 *   · le BRANCHEMENT, lu dans les sources comme `decouverte.test.ts` : un
 *     branchement qui saute ne casse rien de visible — on retombe sur l'ancien
 *     accueil, ou sur un chrono qui accueille le visiteur par un échec ;
 *   · la MESURE : les deux événements doivent être dans les DEUX listes
 *     blanches, sinon `api/collect.ts` les rejette en silence et la carte ne
 *     sera jamais jugée.
 *
 * Le parcours joué est dans `smoke.test.ts` (jsdom) et le coup JUSTE dans
 * `tests/e2e/e2e-navigateur.mjs`, n°23 (vrai navigateur).
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { arriveEnJouant, mancheAttend } from "../src/game/premier-coup";
import { sourceClient } from "./helpers/client";

// Tout le client : `main.ts` ne porte plus que le démarrage, le reste vit dans
// `src/app/` (ADR 0014) — une fonction peut changer de module sans qu'on y pense.
const main = sourceClient();

function corps(signature: string): string {
  const i = main.indexOf(signature);
  expect(i, `introuvable : ${signature}`).toBeGreaterThan(-1);
  const start = main.indexOf("{", i);
  let n = 0;
  for (let k = start; k < main.length; k++) {
    if (main[k] === "{") n++;
    else if (main[k] === "}" && --n === 0) return main.slice(start, k + 1);
  }
  return main.slice(start);
}

describe("la décision", () => {
  it("un nouveau venu arrivé sur l'accueil est dans la manche", () => {
    expect(arriveEnJouant({ ecran: "home", nouveau: true, lien: false })).toBe(true);
  });

  it("un habitué garde son accueil", () => {
    expect(arriveEnJouant({ ecran: "home", nouveau: false, lien: false })).toBe(false);
  });

  it("une adresse tapée est un choix : elle n'est jamais détournée", () => {
    for (const ecran of ["solo", "codex", "reglages", "boutique", "multi-join", "amis", "compte", "classement"]) {
      expect(arriveEnJouant({ ecran, nouveau: true, lien: false }), ecran).toBe(false);
    }
  });

  it("un lien de défi ou d'invitation passe avant", () => {
    expect(arriveEnJouant({ ecran: "home", nouveau: true, lien: true })).toBe(false);
  });

  it("seule la PREMIÈRE manche de l'arrivée attend", () => {
    expect(mancheAttend(true, 1)).toBe(true);
    // Le piège et la reprise gardent leur chrono : c'est en laissant le cadre
    // se vider qu'on déjoue un piège.
    expect(mancheAttend(true, 2)).toBe(false);
    expect(mancheAttend(true, 3)).toBe(false);
    // Le tutoriel ouvert par JOUER garde ses neuf secondes.
    expect(mancheAttend(false, 1)).toBe(false);
  });
});

describe("le branchement", () => {
  it("le démarrage passe par la décision, APRÈS les liens et AVANT l'adresse", () => {
    const defi = main.indexOf("if (incoming) loadChallenge(incoming);");
    const invitation = main.indexOf("else if (invite && multi.available) multi.openFromInvite(invite);");
    const coup = main.indexOf("else if (arriveEnJouant({ ecran: arrivee, nouveau: estNouveau(), lien: lienDeDefi })) ouvrePremierCoup();");
    const adresse = main.indexOf("else ouvreAdresse(arrivee);");
    expect(defi).toBeGreaterThan(-1);
    expect(invitation).toBeGreaterThan(defi);
    expect(coup).toBeGreaterThan(invitation);
    expect(adresse).toBeGreaterThan(coup);
  });

  it("la manche d'arrivée n'a pas de chrono : ni échéance, ni cadre qui se vide", () => {
    // L'échéance : `majTuto` sort avant de comparer au chrono.
    const maj = corps("function majTuto");
    const garde = maj.indexOf("if (mancheAttend(premierCoup, tuto.temps)) return;");
    expect(garde).toBeGreaterThan(-1);
    expect(garde).toBeLessThan(maj.indexOf("tuto.manche.round.durationMs"));
    // Le dessin : le temps écoulé reste nul, donc le cadre reste plein.
    expect(main).toContain("const ecoule = mancheAttend(premierCoup, tuto.temps) ? 0 :");
  });

  it("le coup JUSTE referme l'arrivée avant d'enchaîner", () => {
    const clic = corps("function tutoClic");
    const ferme = clic.indexOf("fermePremierCoup();");
    expect(ferme).toBeGreaterThan(-1);
    expect(ferme).toBeLessThan(clic.indexOf('reussitTemps("bien", apresTemps)'));
    // Et le premier geste est mesuré avant tout jugement de sortie.
    expect(clic.indexOf("mesurePremierGeste(verdict);")).toBeLessThan(ferme);
  });

  it("MENU ne marque PAS le tutoriel comme passé", () => {
    const quitte = corps("function quittePremierCoup");
    expect(quitte).not.toContain("finitOnboarding");
    expect(quitte).not.toContain("onboarded");
    expect(quitte).toContain('show("home")');
    // PASSER, lui, le marque : c'est la différence entre les deux gestes.
    expect(corps("function finitOnboarding")).toContain("st.onboarded = true;");
  });

  it("l'adresse reste l'accueil, et l'écran ne reste pas allumé pour rien", () => {
    const show = corps("function show");
    expect(show).toContain('poseAdresse(id ?? (premierCoup ? "home" : "partie"));');
    expect(show).toContain("gardeEcranAllume((id === null && !premierCoup)");
    // Quitter l'écran de jeu referme le tutoriel — donc la manche d'arrivée,
    // que `fermeTuto` referme en premier.
    const quitte = show.indexOf("if (tuto && id !== null) {");
    expect(quitte).toBeGreaterThan(-1);
    expect(show.slice(quitte, quitte + 60)).toContain("fermeTuto();");
    expect(corps("function fermeTuto")).toContain("fermePremierCoup();");
    // Et il se referme AVANT que l'adresse et l'éveil ne lisent `premierCoup`.
    expect(quitte).toBeLessThan(show.indexOf("gardeEcranAllume("));
  });

  it("rien n'est verrouillé : la barre du bas et les modes ne dépendent pas d'elle", () => {
    // Directive du 30/09 — le tutoriel n'est pas la condition du jeu.
    expect(main).toMatch(/const DECOUVERTE_LIBRE = true;/);
    expect(corps("function ouvrePremierCoup")).not.toMatch(/verrou|disabled/);
  });
});

describe("la mesure", () => {
  const client = readFileSync("src/analytics/index.ts", "utf8");
  const serveur = readFileSync("api/collect.ts", "utf8");

  it("les deux événements sont dans les DEUX listes blanches", () => {
    for (const ev of ["pcoup_vu", "pcoup_geste"]) {
      expect(client, `${ev} absent du client`).toContain(`"${ev}"`);
      expect(serveur, `${ev} absent de la collecte : il serait rejeté en silence`).toContain(`"${ev}"`);
    }
  });

  it("le premier geste n'est mesuré qu'une fois", () => {
    const mesure = corps("function mesurePremierGeste");
    expect(mesure).toContain("if (!premierCoup || premierGesteMesure) return;");
    expect(mesure.indexOf("premierGesteMesure = true;")).toBeLessThan(mesure.indexOf('track("pcoup_geste"'));
  });
});

describe("la barre d'arrivée ne coûte rien au terrain", () => {
  const theme = readFileSync("src/theme.css", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

  it("elle tient dans la plus petite hauteur du pied (30 px couché, n°17)", () => {
    const regle = /\.pcoup \{([^}]*)\}/.exec(theme)?.[1] ?? "";
    const hauteur = Number(/height:\s*(\d+)px/.exec(regle)?.[1]);
    expect(hauteur).toBeGreaterThan(0);
    expect(hauteur).toBeLessThanOrEqual(30);
    const menu = /\.pcoup__menu \{([^}]*)\}/.exec(theme)?.[1] ?? "";
    expect(Number(/height:\s*(\d+)px/.exec(menu)?.[1])).toBeLessThanOrEqual(hauteur);
  });

  it("masquée, elle a sa règle — et PASSER lui cède la place", () => {
    expect(theme).toMatch(/\.pcoup\.hidden\s*\{[^}]*display:\s*none/);
    expect(theme).toMatch(/#app\.est-premier-coup \.tuto__passer\s*\{[^}]*display:\s*none/);
    expect(theme).toMatch(/#app\.est-premier-coup #foot > \.foot__cell\s*\{[^}]*display:\s*none/);
  });
});
