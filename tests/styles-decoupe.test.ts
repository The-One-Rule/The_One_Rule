/**
 * LES FEUILLES DÉCOUPÉES : rien d'oublié, rien de chargé deux fois.
 *
 * Une tranche absente du sommaire ne casse rien : ses règles manquent, sans une
 * erreur. Et l'ordre du sommaire est la cascade.
 */
import { describe, expect, it } from "vitest";
import { readdirSync } from "node:fs";
import { feuille, sommaire, TRANCHE } from "./helpers/styles";

const DOSSIERS = { style: "base", theme: "sticker" } as const;

describe("les feuilles découpées", () => {
  for (const nom of ["style", "theme"] as const) {
    it(`${nom}.css charge chaque tranche une fois, dans l'ordre des numéros`, () => {
      const importees = [...sommaire(nom).matchAll(TRANCHE)].map((m) => m[1]);
      const presentes = readdirSync(`src/styles/${DOSSIERS[nom]}`)
        .sort()
        .map((f) => `styles/${DOSSIERS[nom]}/${f}`);
      expect(presentes.length).toBeGreaterThan(0);
      expect(importees).toEqual(presentes);
    });

    it(`${nom}.css n'est qu'un sommaire, et le relevé des tests le suit`, () => {
      expect(sommaire(nom).replace(/\/\*[\s\S]*?\*\//g, "")).not.toContain("{");
      expect(feuille(nom)).not.toMatch(TRANCHE);
      expect(feuille(nom)).toContain("{");
    });
  }

  it("aucun fichier de style ne vit hors des deux dossiers", () => {
    expect(readdirSync("src/styles").sort()).toEqual(["base", "sticker"]);
  });
});
