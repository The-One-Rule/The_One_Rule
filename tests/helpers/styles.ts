/**
 * UNE FEUILLE ENTIÈRE, telle que les tests de source la lisent.
 *
 * `style.css` et `theme.css` ne sont plus que des sommaires : les règles vivent
 * dans `src/styles/`, en tranches numérotées. On suit donc les `@import` dans
 * leur ordre, comme le fait Vite. Lire le sommaire seul rendrait verts tous les
 * tests qui REFUSENT un motif.
 */
import { readFileSync } from "node:fs";

export const TRANCHE = /^@import "\.\/(styles\/[^"]+)";$/gm;

export const sommaire = (nom: "style" | "theme"): string => readFileSync(`src/${nom}.css`, "utf8");

export const feuille = (nom: "style" | "theme"): string =>
  sommaire(nom).replace(TRANCHE, (_, chemin: string) => readFileSync(`src/${chemin}`, "utf8"));
