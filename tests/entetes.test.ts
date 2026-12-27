/**
 * LES EN-TÊTES DE SÉCURITÉ du site (`vercel.json`).
 *
 * Ces pannes-là sont muettes : une adresse de salons absente de `connect-src`
 * et le multijoueur meurt en production seulement, pendant que tout marche en
 * local — où aucun en-tête n'est servi.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

interface Vercel {
  headers: Array<{ source: string; headers: Array<{ key: string; value: string }> }>;
}
const vercel = JSON.parse(readFileSync("vercel.json", "utf8")) as Vercel;
const partout = vercel.headers.find((h) => h.source === "/(.*)")!.headers;
const entete = (cle: string): string => partout.find((h) => h.key === cle)?.value ?? "";
const directive = (nom: string): string[] =>
  (entete("Content-Security-Policy").split(";").map((d) => d.trim()).find((d) => d.startsWith(`${nom} `)) ?? "").split(/\s+/).slice(1);

describe("les en-têtes du site", () => {
  it("⚠️ la page a le droit de joindre NOTRE serveur de salons", () => {
    const app = /^app\s*=\s*["']([^"']+)["']/m.exec(readFileSync("fly.toml", "utf8"))![1]!;
    expect(directive("connect-src")).toContain(`wss://${app}.fly.dev`);
    // Et c'est bien l'adresse que la CI met dans le paquet de production.
    expect(readFileSync(".github/workflows/verification.yml", "utf8")).toContain(`VITE_WS_URL: wss://${app}.fly.dev`);
  });

  it("aucun script en ligne ni d'ailleurs ne s'exécute", () => {
    expect(directive("script-src")).toEqual(["'self'"]);
    // Le seul `<script>` en ligne est une DONNÉE (JSON-LD), pas du code.
    const enLigne = [...readFileSync("index.html", "utf8").matchAll(/<script(?![^>]*\bsrc=)([^>]*)>/g)];
    expect(enLigne.every((m) => m[1]!.includes("application/ld+json"))).toBe(true);
  });

  it("le site ne s'affiche pas dans la page d'un autre", () => {
    expect(directive("frame-ancestors")).toEqual(["'self'"]);
    expect(directive("object-src")).toEqual(["'none'"]);
    expect(entete("X-Content-Type-Options")).toBe("nosniff");
  });
});
