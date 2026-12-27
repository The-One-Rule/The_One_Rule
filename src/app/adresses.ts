/**
 * LES ADRESSES : quel écran ouvre une URL, et quoi repeindre quand un chiffre change.
 */
import { ecranDe, estAdressable } from "../route";
import type { EcranId } from "../route";
import { pendantRetour } from "../histoire";
import { musicApi } from "../audio";
import { renderHome } from "./accueil";
import { ouvreAmis } from "./amis";
import { ouvreBoutique } from "./boutique";
import { renderCodex } from "./cartes";
import { renderClassement, renderPodium } from "./classement";
import { ouvreCompte, renderCompte } from "./compte";
import { jeu } from "./etat";
import { show } from "./navigation";
import { renderReglages } from "./reglages";
import { multi } from "./salon";
import { $, hud } from "./socle";
import { renderSolo } from "./solo";

/**
 * Repeint l'écran visible s'il lit les chiffres que la sync / la file
 * viennent de bouger.
 *
 * `ouvreCompte` peignait tout de suite et n'attendait pas `synchronise()`.
 * `demarreCompte` ne repeignait que l'accueil. `finishRun` faisait
 * `void synchronise()` sans rien remettre à jour. Le joueur voyait un
 * profil désynchronisé alors que le pont de données avait déjà fait son
 * travail.
 */
export function repeintChiffres(): void {
  if (jeu.screen === "compte") renderCompte();
  else if (jeu.screen === "home") renderHome();
  else if (jeu.screen === "solo") renderSolo();
  else if (jeu.screen === "classement") renderClassement();
  else if (jeu.screen === "over" && jeu.lastRun?.mode === "daily") renderPodium("daily");
}

/* ------------------------------------------------------------------ *
 * L'ADRESSE SUIT L'ÉCRAN
 *
 * Demandé par Pierre : « chaque partie du site a une page différente ». Et,
 * dans le même message : « pas de bouton pour revenir en arrière pour taper le
 * code d'un salon, juste direct au menu ».
 *
 * ⚠️ CE SONT DEUX SYMPTÔMES DU MÊME MANQUE : l'application ne savait pas d'où
 * l'on venait. Chaque RETOUR portait une destination écrite en dur —
 * `btnMultiJoinBack` faisait `exitToMenu(); show("home")`, donc il ne revenait
 * pas, il éjectait. Une histoire de navigation répond aux deux d'un coup.
 *
 * La table des adresses est dans `route.ts`, pure et testée ; le compteur de
 * pas et le dialogue avec `history` sont dans `histoire.ts`, parce que le
 * multijoueur en a besoin lui aussi et qu'un compteur par module se
 * désynchroniserait au premier écran de salon.
 * ------------------------------------------------------------------ */

window.addEventListener("popstate", () => {
  const cible = ecranDe(location.pathname) ?? "home";
  pendantRetour(() => {
    /*
     * ⚠️ REVENIR EN ARRIÈRE PENDANT UNE PARTIE, C'EST L'ABANDONNER.
     *
     * C'est déjà ce que fait ÉCHAP. Mais `abandon()` appelait `backHome()`,
     * donc `show("home")`, puis `return` — l'URL était déjà reculée
     * (`/entrainement`, `/solo`…) et `poseAdresse` est inerte pendant
     * `enRetour`. L'écran disait accueil, la barre d'adresse autre chose.
     *
     * On tue la session SANS changer d'écran, puis on SUIT l'adresse.
     */
    if (jeu.session) {
      jeu.session = null;
      jeu.challenge = null;
      jeu.ranked = null;
      musicApi.stop();
      $("ghost").classList.add("hidden");
      hud.setRule(null);
      hud.clearRound();
      hud.hideStamp();
    }
    /*
     * ⚠️ ET QUITTER LE SALON EN PARTANT, SINON ON Y RESTE ASSIS.
     *
     * Le salon est un état RÉSEAU, pas seulement un écran : sortir sans
     * prévenir laisserait un siège occupé par quelqu'un qui n'est plus là.
     * Pendant un match, `screen` est `null` : `isPlayingMulti()` le voit.
     */
    if (
      (multi.isPlayingMulti() || jeu.screen === "multi-lobby" || jeu.screen === "multi-end") &&
      cible !== "multi-lobby"
    ) {
      multi.exitToMenu();
    }
    suitAdresse(cible);
  });
});

/**
 * Ouvre l'écran que l'adresse désigne, et le PEINT.
 *
 * `show()` ne suffit pas — c'est le bug d'arrivée à froid. Le bouton
 * précédent doit faire la même chose, sinon un retour sur `/cartes`
 * montrerait une grille vide.
 *
 * ⚠️ `/partie` ne restaure PAS le run : il n'existe plus. On retombe sur
 * SOLO, le parent, plutôt que sur un canvas mort.
 *
 * ⚠️ `/multi` au retour ne reclique PAS `#btnMulti` : ce clic ouvre
 * l'identité si le nom manque, ou relance `openJoin`. On montre l'écran.
 */
function suitAdresse(cible: EcranId): void {
  if (cible === "partie") {
    renderSolo();
    show("solo");
    return;
  }
  if (cible === "multi-join") {
    show("multi-join");
    return;
  }
  if (cible === "home") {
    renderHome();
    show("home");
    return;
  }
  if (estAdressable(cible)) {
    ouvreAdresse(cible);
    return;
  }
  show(cible as Exclude<EcranId, "partie">);
}

/*
 * L'ADRESSE DÉCIDE DE L'ÉCRAN D'ARRIVÉE.
 *
 * ⚠️ Les écrans CONTEXTUELS retombent sur leur parent, et une adresse inconnue
 * sur l'accueil — voir `route.ts`. Un salon sans code, une fiche sans règle ou
 * un écran de fin sans run sont des cadres vides ; les montrer se lirait comme
 * un chargement raté, et le joueur n'aurait rien à réparer.
 *
 * `replaceState` et non `pushState` : la première entrée de l'histoire doit
 * être celle où l'on est, sinon le tout premier appui sur PRÉCÉDENT ferait
 * sortir du site alors qu'on vient d'arriver.
 */
/**
 * Ouvrir un écran depuis son ADRESSE.
 *
 * ⚠️ **`show()` NE SUFFIT PAS, ET C'ÉTAIT LE BUG.** Montrer un écran ne le
 * PEINT pas : chaque bouton de la barre fait `renderX(); show("x")`, et le
 * démarrage n'appelait que la seconde moitié. Arriver directement sur `/solo`
 * ou `/cartes` donnait donc un écran aux données vides — un cadre qui a l'air
 * cassé, ce qui est exactement ce que le repli sur le parent existe pour
 * éviter.
 *
 * Cette table dit, pour chaque adresse ouvrable à froid, ce que fait le bouton
 * correspondant. Les écrans absents d'ici ne sont pas adressables : `route.ts`
 * les a déjà fait retomber sur leur parent avant qu'on arrive.
 */
export function ouvreAdresse(id: EcranId): void {
  switch (id) {
    case "solo":
      renderSolo();
      show("solo");
      return;
    case "codex":
      renderCodex();
      return;
    case "classement":
      renderClassement();
      show("classement");
      return;
    case "amis":
      ouvreAmis();
      return;
    case "compte":
      // `renderCompte()` ne montre pas l'écran — seul `ouvreCompte` le fait.
      // Un retour ou une arrivée à froid sur `/compte` peignait un cadre
      // caché et laissait l'accueil visible.
      void ouvreCompte();
      return;
    case "reglages":
      renderReglages();
      show("reglages");
      return;
    case "boutique":
      ouvreBoutique();
      return;
    case "multi-join":
      // Le multi a sa propre porte : elle décide seule entre l'écran du nom et
      // celui du code, selon que le joueur s'est déjà nommé.
      $("btnMulti").dispatchEvent(new MouseEvent("click", { bubbles: true }));
      return;
    default:
      /*
       * ⚠️ L'ACCUEIL PASSE QUAND MÊME PAR `show`, ET CE N'EST PAS REDONDANT.
       *
       * `renderHome()` a déjà peint son contenu — mais `show` est le seul
       * endroit qui prévient le reste : la barre haute, la barre du bas, et
       * surtout le MODE ATTRACT, qui ne démarre que là. Sans cet appel, on
       * arrivait sur un accueil dont le champ ne tournait pas : canvas resté à
       * sa taille intrinsèque de 300 × 150, consigne vide, aucune règle
       * annoncée. Rien dans la console, parce que rien n'avait échoué — la
       * démo n'avait simplement jamais été lancée.
       */
      show("home");
      return;
  }
}
