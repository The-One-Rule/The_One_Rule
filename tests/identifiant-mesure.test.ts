/**
 * L'IDENTIFIANT DE MESURE (RGPD, décision du 17/12/2026) — à part de
 * l'`anonId`, et renouvelé tous les 13 mois depuis sa CRÉATION.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { DUREE_ID_JOURS, identifiantDuJour, tireIdentifiant } from "../src/analytics/identifiant";
import { normaliseSave } from "../src/game/progress";

const fixe = () => "maaaaaaaaaaaa";

describe("tireIdentifiant", () => {
  it("rend « m » + 12 caractères base 36 — ce que la collecte et la base acceptent (16 au plus)", () => {
    for (let i = 0; i < 200; i++) {
      const id = tireIdentifiant();
      expect(id).toMatch(/^m[0-9a-z]{12}$/);
      expect(id.length).toBeLessThanOrEqual(16);
    }
  });

  it("deux tirages diffèrent (le hasard vient du navigateur, pas d'un compteur)", () => {
    expect(new Set(Array.from({ length: 500 }, () => tireIdentifiant())).size).toBe(500);
  });
});

describe("identifiantDuJour", () => {
  it("sans identifiant : on en tire un, daté d'aujourd'hui, sans parler de renouvellement", () => {
    expect(identifiantDuJour({ id: "", idDepuis: -1 }, 400, fixe)).toEqual({ id: "maaaaaaaaaaaa", idDepuis: 400, renouvele: false });
  });

  it("un identifiant valide et jeune est GARDÉ, avec sa date d'origine", () => {
    expect(identifiantDuJour({ id: "mzzzzzzzzzzzz", idDepuis: 100 }, 100 + DUREE_ID_JOURS - 1, fixe))
      .toEqual({ id: "mzzzzzzzzzzzz", idDepuis: 100, renouvele: false });
  });

  it("à 13 mois de sa CRÉATION, il est remplacé — et l'appelant l'apprend", () => {
    expect(identifiantDuJour({ id: "mzzzzzzzzzzzz", idDepuis: 100 }, 100 + DUREE_ID_JOURS, fixe))
      .toEqual({ id: "maaaaaaaaaaaa", idDepuis: 100 + DUREE_ID_JOURS, renouvele: true });
  });

  it("⚠️ revenir chaque jour ne le prolonge PAS (la règle : jamais prorogé par les visites)", () => {
    let etat = { id: "mzzzzzzzzzzzz", idDepuis: 0 };
    let renouvellements = 0;
    for (let jour = 0; jour <= 2 * DUREE_ID_JOURS; jour++) {
      const d = identifiantDuJour(etat, jour, tireIdentifiant);
      if (d.renouvele) renouvellements++;
      etat = { id: d.id, idDepuis: d.idDepuis };
      expect(jour - etat.idDepuis).toBeLessThan(DUREE_ID_JOURS);
    }
    expect(renouvellements).toBe(2);
  });

  it("13 mois au plus court : 395 jours, jamais au-delà", () => {
    expect(DUREE_ID_JOURS).toBeLessThanOrEqual(Math.floor(13 * 30.44));
  });

  it("l'ANCIEN anonId (format multijoueur) n'est jamais repris comme identifiant de mesure", () => {
    expect(identifiantDuJour({ id: "k3j9x0a1b2", idDepuis: 10 }, 20, fixe).id).toBe("maaaaaaaaaaaa");
  });

  it("une date d'origine dans le futur (horloge reculée) : on repart d'un identifiant neuf", () => {
    expect(identifiantDuJour({ id: "mzzzzzzzzzzzz", idDepuis: 900 }, 300, fixe)).toEqual({ id: "maaaaaaaaaaaa", idDepuis: 300, renouvele: false });
  });
});

describe("la sauvegarde", () => {
  it("une sauvegarde d'AVANT (sans identifiant de mesure) se relit, et l'anonId reste intact", () => {
    const s = normaliseSave({ v: 1, anonId: "k3j9x0a1b2", metrics: { on: true, asked: true, firstDay: 300, lastDay: 349 } });
    expect(s.anonId).toBe("k3j9x0a1b2");
    expect(s.metrics).toMatchObject({ firstDay: 300, lastDay: 349, id: "", idDepuis: -1 });
  });

  it("l'identifiant de mesure survit à un aller-retour", () => {
    const s = normaliseSave({ v: 1, metrics: { on: true, asked: true, firstDay: 1, lastDay: 2, id: "mabcdefabcdef", idDepuis: 340 } });
    expect(normaliseSave(JSON.parse(JSON.stringify(s))).metrics).toMatchObject({ id: "mabcdefabcdef", idDepuis: 340 });
  });
});

describe("le câblage", () => {
  const main = readFileSync(join(__dirname, "..", "src", "main.ts"), "utf8");
  const setup = main.slice(main.indexOf("function setupAnalytics"), main.indexOf("function refreshMetricsButton"));

  it("la mesure reçoit l'identifiant de MESURE, plus jamais l'anonId", () => {
    expect(setup).toMatch(/initAnalytics\(\{\s*id: m\.id,/);
    expect(setup).not.toMatch(/initAnalytics\(\{\s*id: s\.anonId/);
  });

  it("renouvelé, il efface le premier jour (rien ne relie le nouveau à l'ancien)", () => {
    expect(setup).toMatch(/if \(d\.renouvele\) \{\s*st\.metrics\.firstDay = -1;\s*st\.metrics\.lastDay = -1;/);
  });
});
