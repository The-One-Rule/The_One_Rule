/**
 * L'ANNONCE PLEIN CADRE qui suspend la partie : fin d'échauffement, règle qui change.
 */
import { CHAINES, langue } from "../i18n";
import { sfx } from "../audio";
import { jeu } from "./etat";
import { $ } from "./socle";

/** ÉCHAUFFEMENT TERMINÉ : la suite à l'appui, et l'instant de la pause (voir `montreAnnonce`). */
export let annonceSuite: (() => void) | null = null;

/**
 * ÉCHAUFFEMENT TERMINÉ (maquette 2.6) — un plein cadre ENTRE deux manches.
 *
 * Deux usages : au sortir du tutoriel, et à la fin des manches d'échauffement
 * d'une vraie partie, qui est alors SUSPENDUE (`annoncePause`) puis décalée
 * d'autant (`Session.decale`) — la manche ouverte reprend avec tout son temps
 * et le journal rejoué ne voit aucun trou (`tests/pause-echauffement`).
 * C'est le moment précis où l'on mourait sans prévenir : 76 morts à la
 * manche 3 sur 572 runs.
 */

export function montreAnnonce(suite: () => void, textes?: { titre: string; quoi: string }): void {
  annonceSuite = suite;
  /*
   * LE CAMÉLÉON prête ce plein cadre à chaque changement de règle. Les textes
   * sont donc REPOSÉS à chaque ouverture : sans ça, l'échauffement du run
   * suivant afficherait la dernière règle du caméléon.
   */
  const ch = CHAINES[langue()];
  $("annonce").querySelector(".annonce__titre")!.textContent = textes?.titre ?? ch["annonce.titre"] ?? "";
  $("annonce").querySelector(".annonce__quoi")!.textContent = textes?.quoi ?? ch["annonce.quoi"] ?? "";
  $("annonce").classList.remove("hidden");
  sfx.palier(1);
}

export function fermeAnnonce(): void {
  if (!annonceSuite) return;
  const suite = annonceSuite;
  annonceSuite = null;
  $("annonce").classList.add("hidden");
  sfx.ui();
  suite();
}

/** Quitter l'écran pendant l'annonce l'éteint sans rien enchaîner. */
export function oublieAnnonce(): void {
  annonceSuite = null;
  jeu.annoncePause = null;
  $("annonce").classList.add("hidden");
}

$("annonce").addEventListener("pointerdown", (ev) => {
  ev.preventDefault();
  fermeAnnonce();
});
