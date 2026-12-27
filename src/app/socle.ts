/**
 * LE SOCLE : le DOM, le terrain et le HUD, créés une fois. Aucun autre module
 * d'`app/` ne les recrée, et celui-ci n'en importe aucun.
 */
import { GROSSI_TACTILE, MARGE_DOIGT_PX } from "../render/toucher";
import { TOUCH_ONLY } from "../appareil";
import { Hud } from "../render/hud";
import { SceneRenderer } from "../render/scene";
import { poseDebout } from "../i18n";

export const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

/** Le clavier est un organe de jeu. Dès qu'une saisie a le focus, plus aucune
 *  touche ne l'atteint — pas même l'espace. */
export const isTyping = (t: EventTarget | null): boolean =>
  t instanceof HTMLElement &&
  (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable);

export const hud = new Hud();
export const cv = $<HTMLCanvasElement>("cv");
export const scene = new SceneRenderer(cv);
/*
 * LES GROS DOIGTS : au doigt, les pièces se dessinent plus grandes et se
 * touchent plus large (`render/toucher.ts`). Rien de ce qui est jugé ne
 * bouge — le moteur ne reçoit qu'un index de pièce.
 */
if (TOUCH_ONLY) {
  scene.grossi = GROSSI_TACTILE;
  scene.margeDoigtPx = MARGE_DOIGT_PX;
}
// Le terrain de JEU peut se mettre debout sur un téléphone tenu droit ; celui
// de l'attract, non. Voir `render/orientation.ts`.
scene.permetPortrait = true;
scene.resize();
poseDebout(scene.debout);
export const appEl = $("app");
