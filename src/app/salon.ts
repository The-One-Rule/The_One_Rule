/**
 * LE MULTIJOUEUR, branché sur les écrans du solo.
 */
import { initMulti } from "../multi";
import { renderHome } from "./accueil";
import { show } from "./navigation";
import { hud } from "./socle";

/*
 * Revenir du multijoueur repeint l'accueil.
 *
 * `exitToMenu(); show("home")` — le chemin de QUITTER, de RETOUR et de la fin
 * de match — n'appelait pas `renderHome()`. On retrouvait donc un accueil figé
 * sur l'état d'avant : le compteur de parties multi venait d'augmenter, la
 * carte du jour pouvait avoir changé de statut, et rien de tout cela
 * n'apparaissait avant un rechargement. Afficher l'accueil, c'est le rendre.
 */
export const multi = initMulti((id) => {
  if (id === "home") renderHome();
  show(id);
}, hud);
