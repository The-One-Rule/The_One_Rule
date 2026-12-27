/**
 * Les codes de salon et les identifiants (`server/code.ts`).
 *
 * Le code d'un salon privé est la seule chose qui en ferme la porte. Il sortait
 * de `Math.random`, dont l'état se retrouve à partir des identifiants que le
 * serveur envoie à tout le monde.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { CODE_ALPHABET, codeBienForme, nouveauCode, nouvelIdentifiant, nouvelleGraine } from "../server/code";

afterEach(() => vi.restoreAllMocks());

describe("codes, identifiants, graines", () => {
  it("⚠️ rien ne dépend de `Math.random` : le figer ne fige rien", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.5);
    const libre = (): boolean => false;
    expect(new Set(Array.from({ length: 50 }, () => nouveauCode(libre))).size).toBeGreaterThan(45);
    expect(new Set(Array.from({ length: 50 }, nouvelIdentifiant)).size).toBe(50);
    expect(new Set(Array.from({ length: 50 }, nouvelleGraine)).size).toBeGreaterThan(48);
    expect(Math.random).not.toHaveBeenCalled();
  });

  it("⚠️ et personne ne le réintroduit dans le serveur de salons ni dans l'API", () => {
    const fichiers = [
      ...readdirSync("server").map((f) => `server/${f}`),
      ...readdirSync("api").map((f) => `api/${f}`),
    ].filter((f) => f.endsWith(".ts") && f !== "api/_ranked.ts");
    expect(fichiers.length).toBeGreaterThan(15);
    for (const f of fichiers) {
      const code = readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
      expect(code.includes("Math.random"), f).toBe(false);
    }
  });

  it("un code se dicte : quatre signes, jamais I, L, O, 0 ni 1", () => {
    for (let i = 0; i < 300; i++) expect(nouveauCode(() => false)).toMatch(/^[A-HJKMNP-Z2-9]{4}$/);
    expect(CODE_ALPHABET).toHaveLength(31);
  });

  it("ne rend jamais un code déjà pris, et renonce au lieu de tourner sans fin", () => {
    const tirages = [0, 0, 0, 0, 1, 1, 1, 1];
    expect(nouveauCode((c) => c === "AAAA", () => tirages.shift()!)).toBe("BBBB");
    expect(() => nouveauCode(() => true)).toThrow("plus de codes");
  });

  it("reconnaît un code qui pourrait exister", () => {
    for (const bon of ["ABCD", "2345"]) expect(codeBienForme(bon)).toBe(true);
    for (const faux of ["", "ABC", "ABCDE", "ABCI", "AB 2", "abcd"]) expect(codeBienForme(faux), faux).toBe(false);
  });

  it("une graine tient sur 31 bits, un identifiant sous la borne du fil", () => {
    for (let i = 0; i < 200; i++) {
      const g = nouvelleGraine();
      expect(Number.isInteger(g) && g >= 0 && g < 2 ** 31).toBe(true);
    }
    expect(nouvelIdentifiant()).toMatch(/^[0-9a-f]{12}$/);
  });
});
