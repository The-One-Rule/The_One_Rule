/**
 * LES NOMS DES MIGRATIONS FONT LEUR ORDRE (audit Data Engineer du 17/12/2026).
 *
 * Prisma 7 applique `prisma/migrations/*` dans l'ordre de leurs NOMS. Mesuré
 * sur nos dossiers (`0_` à `6_`) : la commande documentée (`prisma migrate
 * dev --create-only`) produit un nom HORODATÉ, que Prisma intercalerait
 * entre `2_` et `3_` — dès la prochaine migration ; `10_…` passerait avant
 * `2_` ; et
 * `90_…`, bien rangé par Prisma, serait MAL rangé par nos tests.
 *
 * La convention (`scripts/migrations-ordre.mjs`) : 0_ à 9_, puis 9a_, 9b_…
 * Ce test la tient en CI, et son message dit quel nom donner.
 */
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { prochainPrefixe, trieCommePrisma, verifieNoms } from "../scripts/migrations-ordre.mjs";

const DOSSIER = join(__dirname, "..", "prisma", "migrations");
const REELS = readdirSync(DOSSIER, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
const AUJOURDHUI = [
  "0_ligne_de_base", "1_fonctions_en_typescript", "2_catalogue_en_base", "3_securite_et_integrite",
  "4_regles_de_salon", "5_archive_evenements", "6_roles_et_codes_figes",
];

describe("les dossiers de prisma/migrations", () => {
  it("suivent la convention, et Prisma les applique dans l'ordre voulu", () => {
    expect(REELS.length).toBeGreaterThan(6); // le test ne passe pas à vide
    expect(verifieNoms(REELS)).toEqual([]);
  });

  it(`le prochain nom à donner : ${prochainPrefixe(REELS)}_<sujet>`, () => {
    // Pas une assertion de plus : le NOM de ce test l'affiche dans la sortie
    // de vitest, à qui crée une migration.
    expect(prochainPrefixe(REELS)).toMatch(/^([0-8]|9[a-z]*)$/);
  });
});

describe("le garde a des dents", () => {
  it("un nom HORODATÉ (celui de `migrate dev --create-only`) est refusé, avec le nom à donner", () => {
    const p = verifieNoms([...AUJOURDHUI, "20261218120000_ajout_index"]);
    expect(p).toHaveLength(1);
    expect(p[0]).toMatch(/« 20261218120000_ajout_index ».*Renommer le dossier en « 7_ajout_index »/);
    // …et c'est bien un vrai danger : Prisma l'intercalerait entre 2_ et 3_,
    // donc AVANT les migrations 3 à 6 qu'il suit pourtant (mesuré).
    const ordre = trieCommePrisma([...AUJOURDHUI, "20261218120000_ajout_index"]);
    expect(ordre.indexOf("20261218120000_ajout_index")).toBe(ordre.indexOf("2_catalogue_en_base") + 1);
  });

  it("`10_` est refusé (Prisma le rangerait avant `2_`)", () => {
    const p = verifieNoms([...AUJOURDHUI, "7_a", "8_b", "9_c", "10_d"]);
    expect(p.join("\n")).toMatch(/« 10_d » sort de la convention.*« 9a_d »/);
  });

  it("`90_` est refusé (Prisma et un .sort() ne le rangeraient pas pareil)", () => {
    expect(verifieNoms([...AUJOURDHUI, "7_a", "8_b", "9_c", "90_d"]).join("\n")).toMatch(/« 90_d » sort de la convention/);
  });

  it("deux migrations au même préfixe sont refusées", () => {
    expect(verifieNoms([...AUJOURDHUI, "7_a", "7_b"]).join("\n")).toMatch(/même préfixe 7_/);
  });

  it("un nom avec des majuscules, des tirets ou des accents est refusé", () => {
    for (const n of ["7_Ajout", "7_ajout-index", "7_sécurité"]) {
      expect(verifieNoms([...AUJOURDHUI, n]).length, n).toBeGreaterThan(0);
    }
  });
});

describe("la convention tient sur la durée", () => {
  it("prochainPrefixe : 6 → 7 … 9 → 9a … 9z → 9za", () => {
    expect(prochainPrefixe(AUJOURDHUI)).toBe("7");
    expect(prochainPrefixe([...AUJOURDHUI, "7_a", "8_b", "9_c"])).toBe("9a");
    expect(prochainPrefixe(["9a_x"])).toBe("9b");
    expect(prochainPrefixe(["9z_x"])).toBe("9za");
    expect(prochainPrefixe(["9zz_x"])).toBe("9zza");
    expect(prochainPrefixe([])).toBe("0");
  });

  it("100 migrations nommées par prochainPrefixe : Prisma et .sort() les rangent dans l'ordre de création", () => {
    const noms = [...AUJOURDHUI];
    for (let i = 0; i < 100; i++) noms.push(`${prochainPrefixe(noms)}_etape_${i}`);
    expect(verifieNoms(noms)).toEqual([]);
    expect(trieCommePrisma(noms)).toEqual(noms);
    expect([...noms].sort()).toEqual(noms);
  });
});
