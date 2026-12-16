/**
 * LE CATALOGUE VIT EN BASE (ADR 0013) — ce que le module généré doit tenir.
 *
 * La base est la source des DONNÉES (ordre, noms, briefs, piège, images,
 * chapitres, styles) ; le code garde le COMPORTEMENT. Ces tests gardent la
 * couture entre les deux, à chaque `vitest run`, sans base :
 *
 *   · une règle en base sans comportement, ou l'inverse — l'une serait
 *     injouable, l'autre invisible ;
 *   · un drapeau de la base qui contredit le comportement (`maintien`) ;
 *   · une carte sans image, ou une image absente de `public/` ;
 *   · un générateur dont la sortie dépendrait d'autre chose que des données.
 *
 * Que le fichier généré corresponde aux MIGRATIONS se prouve contre un vrai
 * PostgreSQL : `tests/depot-contrat.test.ts` et `npm run catalogue:verifie`
 * dans le job « base » de la CI.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CHAPITRES_CATALOGUE, REGLES_CATALOGUE, SKINS_CATALOGUE } from "../src/engine/catalogue.genere";
import { CODES_AVEC_COMPORTEMENT, ONE_RULES } from "../src/engine/rules";
import { VERSION_CONTENU } from "../src/engine/version";
import { BRIEFS_COURTS_REGLES, BRIEFS_REGLES, NOMS_REGLES } from "../src/i18n";
import { CHAPITRES } from "../src/game/parcours";
import { SKINS } from "../src/game/boutique";
import { TERRAINS } from "../src/render/skins";
import { imageDeCarte } from "../src/render/carte";
import { ecrisModule } from "../scripts/catalogue.mjs";
import type { CatalogueLu } from "../scripts/catalogue.mjs";

const codes = REGLES_CATALOGUE.map((r) => r.code);

describe("la couture base ↔ code", () => {
  it("chaque règle en base a un comportement, et chaque comportement une ligne", () => {
    expect(codes.length, "catalogue vide — le test ne prouverait rien").toBeGreaterThan(8);
    expect([...codes].sort()).toEqual([...CODES_AVEC_COMPORTEMENT].sort());
  });

  it("le moteur joue les règles dans l'ORDRE de la base — un ordre qui est du jeu", () => {
    expect(ONE_RULES.map((r) => r.id)).toEqual(codes);
  });

  it("le drapeau `maintien` de la base dit ce que fait le comportement", () => {
    for (const r of ONE_RULES) {
      const ligne = REGLES_CATALOGUE.find((x) => x.code === r.id)!;
      expect(!!r.watchRelease, r.id).toBe(ligne.maintien);
    }
  });

  it("le moteur parle le français canonique de la base, l'affichage ses deux langues", () => {
    for (const ligne of REGLES_CATALOGUE) {
      const r = ONE_RULES.find((x) => x.id === ligne.code)!;
      expect(r.name).toBe(ligne.nom.fr);
      expect(r.brief).toBe(ligne.brief.fr);
      expect(r.traps).toBe(ligne.piege);
      for (const lang of ["fr", "en"] as const) {
        expect(NOMS_REGLES[lang][ligne.code]).toBe(ligne.nom[lang]);
        expect(BRIEFS_REGLES[lang][ligne.code]).toBe(ligne.brief[lang]);
        expect(BRIEFS_COURTS_REGLES[lang][ligne.code]).toBe(ligne.briefCourt[lang]);
      }
    }
  });

  it("le brief court tient dans la ligne MESURÉE du bandeau (31 caractères, CHECK en base)", () => {
    for (const r of REGLES_CATALOGUE) {
      expect(r.briefCourt.fr.length, r.code).toBeLessThanOrEqual(31);
      expect(r.briefCourt.en.length, r.code).toBeLessThanOrEqual(31);
    }
  });

  it("chaque règle a une image, et le fichier existe", () => {
    for (const r of REGLES_CATALOGUE) {
      expect(r.image, r.code).toMatch(/^\/cartes\/\w+\.png$/);
      expect(existsSync(join(__dirname, "..", "public", r.image!)), r.image!).toBe(true);
      expect(imageDeCarte(r.code)).toBe(r.image);
    }
  });

  it("une carte inconnue du catalogue ne fabrique AUCUN chemin (elle arrive par le fil)", () => {
    expect(imageDeCarte("inconnue")).toBeNull();
    expect(imageDeCarte('x"); background: url(//ailleurs')).toBeNull();
    expect(imageDeCarte("sang+pointe")).toBeNull();
  });

  it("les chapitres sont des règles du catalogue, chacune une fois", () => {
    expect([...CHAPITRES]).toEqual([...CHAPITRES_CATALOGUE]);
    expect(new Set(CHAPITRES).size).toBe(CHAPITRES.length);
    for (const c of CHAPITRES) expect(codes, c).toContain(c);
  });

  it("chaque style de la base a un dessin, et la boutique suit la base", () => {
    expect(SKINS.map((s) => [s.id, s.prix])).toEqual(SKINS_CATALOGUE.map((s) => [s.code, s.prix]));
    for (const s of SKINS) expect(TERRAINS[s.id], s.id).toBeDefined();
    expect(SKINS[0]!.prix, "le premier style est offert").toBe(0);
  });

  it("déplacer le catalogue en base ne change pas ce qu'un score veut dire", () => {
    expect(VERSION_CONTENU).toBe("bi44iq");
  });
});

describe("le générateur", () => {
  const exemple: CatalogueLu = {
    regles: [
      {
        code: "sang",
        piege: true,
        maintien: false,
        nom_fr: "L'ÉCLAIR",
        nom_en: 'THE "QUOTE"',
        brief_fr: "Ligne\navec retour",
        brief_en: "x",
        brief_court_fr: "a",
        brief_court_en: "b",
        image: "/cartes/sang.png",
      },
    ],
    chapitres: ["sang"],
    skins: [{ code: "sticker", prix: 0 }],
  };

  it("même catalogue, même fichier, octet pour octet — sinon `--verifie` mentirait", () => {
    expect(ecrisModule(exemple)).toBe(ecrisModule(structuredClone(exemple)));
  });

  it("échappe ce que la base contient : apostrophes, guillemets, retours à la ligne", () => {
    const texte = ecrisModule(exemple);
    expect(texte).toContain(`fr: "L'ÉCLAIR"`);
    expect(texte).toContain(`en: "THE \\"QUOTE\\""`);
    expect(texte).toContain(`fr: "Ligne\\navec retour"`);
  });

  it("une donnée en base change le fichier — le contrôle de la CI a des dents", () => {
    const autre = structuredClone(exemple);
    autre.skins[0]!.prix = 1;
    expect(ecrisModule(autre)).not.toBe(ecrisModule(exemple));
  });
});
