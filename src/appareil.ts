/**
 * L'APPAREIL du joueur, décidé une fois au chargement.
 *
 * Au doigt, les consignes clavier sortent du tirage : perdre une manche qu'on
 * ne pouvait matériellement pas jouer est la pire chose qu'un jeu de réflexes
 * puisse faire. Les manches diffèrent donc d'un appareil à l'autre, et avec
 * elles tout ce qui se compare (`cleDuJour`).
 */
import type { Appareil } from "./game/perfs";

export const TOUCH_ONLY =
  typeof matchMedia !== "undefined" && matchMedia("(hover: none) and (pointer: coarse)").matches;

export const APPAREIL: Appareil = TOUCH_ONLY ? "doigt" : "clavier";
