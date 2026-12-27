/**
 * LE RAPPORT (`scripts/report.mjs`) — il arbitre ce qu'on construit ensuite, et
 * il lit des lignes que n'importe qui peut envoyer. Lancé pour de vrai, sur un
 * tube, comme en production.
 */
import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";

const EPOQUE = Date.UTC(2026, 0, 1);
const JOUR = 86_400_000;
const ev = (id: string, day: number, nom: string, plus: Record<string, unknown> = {}): string =>
  JSON.stringify({ id, day, ev: nom, at: EPOQUE + day * JOUR + 3_600_000, ...plus });

const rapport = (lignes: string[]): string => {
  const r = spawnSync(process.execPath, ["scripts/report.mjs"], { input: lignes.join("\n"), encoding: "utf8" });
  expect(r.stderr).toBe("");
  expect(r.status).toBe(0);
  return r.stdout;
};

/** Deux joueurs venus au jour 300, dont un revient le lendemain : D1 = 50 %. */
const base = [ev("a", 300, "first_open"), ev("b", 300, "first_open"), ev("a", 301, "day_return")];

describe("le rapport de mesure", () => {
  it("⚠️ une horloge de joueur en 2030 n'écrase pas la rétention des autres", () => {
    const d1 = (s: string): string => /D1\s+(\S+ %)\s+\(n=(\d+)\)/.exec(s)!.slice(1).join(" n=");
    expect(d1(rapport(base))).toBe("50.0 % n=2");
    const fausse = ev("c", 1500, "first_open", { at: EPOQUE + 301 * JOUR });
    const avec = rapport([...base, fausse]);
    expect(d1(avec)).toBe("50.0 % n=2");
    expect(avec).toContain("1 événement(s) écarté(s)");
  });

  it("un nom de règle ou de cause forgé ne le fait pas tomber", () => {
    const s = rapport([
      ...base,
      ev("a", 301, "run_end", { rule: "constructor", cause: "__proto__", score: 3 }),
      ev("a", 301, "run_end", { rule: "__proto__", cause: "wrong", score: 5 }),
    ]);
    expect(s).toMatch(/constructor\s+3/);
  });

  it("un avis ne pilote pas le terminal de celui qui le lit", () => {
    const s = rapport([...base, ev("a", 301, "avis", { note: 3 }), ev("a", 301, "avis_mot", { note: 3, texte: "\u001b[2Jbien\u0007" })]);
    expect(s).toContain("bien");
    // eslint-disable-next-line no-control-regex
    expect(s).not.toMatch(/[\u0007\u001b]/);
  });
});
