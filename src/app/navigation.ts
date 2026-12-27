/**
 * `show` : le passage obligé de tout changement d'écran, et le retour à l'accueil.
 */
import { gardeEcranAllume } from "../eveil";
import { cacheMicro, cachePastille, cacheToast } from "../render/micro";
import { poseAdresse } from "../histoire";
import { musicApi } from "../audio";
import { renderHome } from "./accueil";
import { oublieAnnonce } from "./annonce";
import { majNav, poseBarre } from "./barre";
import { jeu, SCREENS } from "./etat";
import type { ScreenId } from "./etat";
import { rafraichitJour } from "./jour";
import { sonsNiveau } from "./parcours";
import { annuleLecture, lecture } from "./partie";
import { cacheRelance } from "./relance";
import { multi } from "./salon";
import { $, appEl, hud } from "./socle";
import { fermeTuto, premierCoup, tuto } from "./tutoriel";

/**
 * L'ÉCRAN AFFICHÉ CACHE-T-IL LE TERRAIN ? Décidé à chaque `show()`.
 *
 * ⚠️ La boucle repeignait le terrain à 60 images par seconde sur TOUS les
 * écrans de menu, derrière leur fond sable opaque : mesuré, 0 point sur 49
 * du canvas visible sur l'accueil, SOLO, RÉGLAGES, CARTES et MULTI, au
 * téléphone comme au bureau — et `draw` en tête du profil de l'accueil
 * (209 ms de temps propre sur 1,5 s, processeur ×4). De la batterie brûlée
 * pour une image que personne ne voit.
 *
 * Le fond est LU, pas supposé : un écran rendu translucide un jour (une carte
 * posée sur le terrain figé) laisse le terrain se peindre sans qu'on y pense.
 */
export let terrainMasque = false;

/**
 * Les ecrans qui portent la barre haute.
 *
 * Pas le SALON ni la partie à plusieurs : la barre y ferait quitter une table
 * d'un clic, depuis un écran où l'on s'installe avec des amis. Mais l'ENTRÉE
 * du multi (`multi-join`) en porte une depuis le 01/10 : on n'y est encore
 * assis nulle part, et sans elle c'était le seul écran de menu sans
 * navigation — il fallait trouver RETOUR en bas de page.
 *
 * MENU a quitté la barre le même jour : l'enseigne et PARCOURS ramènent déjà
 * à l'accueil, et ce troisième chemin, absent de l'accueil seulement,
 * décalait toute la navigation du bureau d'un écran à l'autre (x = 675 sur
 * l'accueil, 589 ailleurs, mesuré à 1440).
 */
const AVEC_BARRE: ReadonlySet<string> = new Set([
  "home",
  "niveau",
  "boutique",
  "solo",
  "fiche",
  "brief",
  "over",
  "codex",
  "compte",
  "classement",
  "amis",
  "reglages",
  "multi-join",
]);

export function show(id: ScreenId): void {
  /*
   * Quitter le brief ANNULE le battement de lecture.
   *
   * `show` est le passage obligé de tout changement d'écran : le brancher ici
   * plutôt que sur le bouton RETOUR couvre aussi les sorties qu'on n'a pas
   * prévues — une invitation qui arrive, un retour à l'accueil. Sans ça, le
   * rebours continuerait de courir et lancerait un run par-dessus l'écran où
   * le joueur vient d'aller.
   *
   * `id === null` est l'écran de jeu, donc l'arrivée normale : le battement
   * s'y est déjà terminé de lui-même, et `annuleLecture` n'y a rien à faire.
   */
  if (lecture && id !== null) annuleLecture();
  // Même doctrine pour l'annonce de fin d'échauffement : quitter l'écran de
  // jeu l'éteint, sans rien enchaîner derrière le dos du joueur.
  if (id !== null) oublieAnnonce();
  /*
   * ⚠️ LE TUTORIEL AUSSI, et il ne s'éteignait nulle part : PRÉCÉDENT ramenait
   * à l'accueil, et la boucle continuait de le jouer derrière. La manche
   * suivante s'ouvrait seule quelques secondes plus tard, par-dessus l'écran
   * où l'on était allé — y compris un salon, dont le tutoriel prenait les clics.
   */
  if (tuto && id !== null) {
    fermeTuto();
    jeu.modeApresTuto = null;
  }
  // Et l'attente du compte : COMMENCER ne lance rien derrière un écran quitté.
  jeu.attenteCompte = 0;
  // L'invitation d'après la première partie couvre l'écran qui l'a ouverte.
  $("invite").classList.add("hidden");
  // Les notes d'étoiles qui n'ont pas encore sonné, elles, se taisent.
  for (const s of sonsNiveau.splice(0)) clearTimeout(s);
  /*
   * Le jour se relit ICI, pas une fois au chargement. Sauf le jeu et
   * l'écran de fin : voir `rafraichitJour`.
   */
  if (id !== null && id !== "over") rafraichitJour();
  cacheMicro();
  cachePastille();
  cacheToast();
  cacheRelance();
  jeu.screen = id;
  for (const s of SCREENS) $(s).classList.toggle("hidden", s !== id);
  terrainMasque = id !== null && fondOpaque($(id));
  // La partie et le salon gardent l'écran allumé : voir `eveil.ts`.
  // ⚠️ Pas pendant LE PREMIER COUP : la page d'arrivée attend sans chrono, et
  // un visiteur qui laisse l'onglet ouvert ne doit pas garder son téléphone
  // allumé pour une partie qu'il n'a pas commencée.
  gardeEcranAllume((id === null && !premierCoup) || id === "multi-lobby" || id === "multi-end");
  /*
   * La barre haute vit HORS FLUX et disparait pendant la partie.
   *
   * `id === null` est l'ecran de jeu : rien ne doit alors surplomber la
   * scene, et surtout rien ne doit la rogner — la taille du champ est du
   * gameplay (CLAUDE.md §6 n°10).
   */
  const barre = id !== null && AVEC_BARRE.has(id);
  /*
   * LA BARRE VIT DANS L'ECRAN, PAS AU-DESSUS DE LUI.
   *
   * Elle etait posee en absolu dans `#app`, alors que c'est `.screen` qui
   * defile : elle restait donc collee en haut pendant que le contenu glissait
   * dessous. Rapporte tel quel — « quand je scrolle il reste affiche en haut
   * et ca rend mal ».
   *
   * Un enfant en position absolue d'un conteneur qui defile SUIT le
   * defilement — seuls `fixed` et `sticky` y echappent. La deplacer dans
   * l'ecran actif suffit donc, sans un seul ecouteur de defilement : elle
   * remonte avec le reste et sort du cadre.
   *
   * Le `padding-top` de `.has-topbar` reste : il reserve la place qu'elle
   * occupe en haut du contenu, sinon le premier element passerait dessous.
   */
  const bar = $("topbar");
  bar.classList.toggle("hidden", !barre);
  appEl.classList.toggle("has-topbar", barre);
  // L'écran de JEU : c'est lui, et lui seul, que le plateau porté habille.
  document.documentElement.classList.toggle("en-partie", id === null);
  /*
   * LA BARRE DE NAVIGATION suit exactement les mêmes écrans que la barre
   * haute — donc jamais l'écran de jeu.
   *
   * Elle vit en absolu dans `#app`, hors flux : elle ne peut pas prendre un
   * pixel au terrain, et la taille du champ EST du gameplay. Le `hidden` est
   * là pour le clavier et les lecteurs d'écran, pas pour la géométrie.
   */
  $("nav").classList.toggle("hidden", !barre);
  if (barre) {
    poseBarre();
    majNav();
  }
  const hote = barre && id !== null ? $(id) : appEl;
  /*
   * `prepend` et non `appendChild` : depuis que la barre vit DANS le flux de
   * l'ecran, « ajoutee a la fin » veut dire « posee en bas ». Mesuree a
   * y=788 sur un ecran de 812 avant correction.
   */
  if (bar.parentElement !== hote) hote.prepend(bar);
  multi.onScreen(id);
  // `null` est l'écran de PARTIE : il a une adresse lui aussi, sans quoi le
  // bouton précédent sauterait par-dessus la partie comme si elle n'avait pas
  // eu lieu.
  //
  // ⚠️ SAUF LE PREMIER COUP : la manche d'arrivée EST l'accueil d'un nouveau
  // venu. Lui poser `/partie` ferait retomber un rechargement sur SOLO
  // (`/partie` ne restaure rien), donc sur un menu — l'inverse du but.
  poseAdresse(id ?? (premierCoup ? "home" : "partie"));
}

export function backHome(): void {
  jeu.session = null;
  jeu.piegeAffiche = false;
  appEl.classList.remove("piege-annonce");
  jeu.challenge = null;
  jeu.ranked = null;
  multi.exitToMenu();
  musicApi.stop();
  $("ghost").classList.add("hidden");
  hud.setRule(null);
  hud.clearRound();
  hud.hideStamp();
  renderHome();
  show("home");
}

/** Un fond calculé sans transparence : `rgb(…)`, ou `rgba(…, 1)`. */
function fondOpaque(el: HTMLElement): boolean {
  const fond = getComputedStyle(el).backgroundColor;
  const m = /^rgba?\(([^)]+)\)$/.exec(fond);
  if (!m) return false;
  const parts = m[1]!.split(",");
  return parts.length === 3 || Number(parts[3]) >= 1;
}
