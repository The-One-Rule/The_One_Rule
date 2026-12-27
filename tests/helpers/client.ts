/**
 * LE CODE DU CLIENT, tel que les tests de source le lisent.
 *
 * `main.ts` ne porte plus que le démarrage : le reste vit dans `src/app/`, un
 * module par sujet (ADR 0014). Un test qui lit la source pour refuser une
 * erreur doit lire TOUT le client, et suivre une fonction qui change de module
 * sans qu'on y pense — d'où un relevé du dossier, jamais une liste à tenir.
 */
import { readdirSync, readFileSync } from "node:fs";

export const FICHIERS_CLIENT: readonly string[] = [
  "src/main.ts",
  ...readdirSync("src/app")
    .filter((f) => f.endsWith(".ts"))
    .sort()
    .map((f) => `src/app/${f}`),
];

/** Tout le client bout à bout, commentaires compris. */
export const sourceClient = (): string =>
  FICHIERS_CLIENT.map((f) => readFileSync(f, "utf8")).join("\n");
