import { ONE_RULES } from "../engine/rules";
import * as P from "../game/progress";
import { t } from "../i18n";
import { sfx } from "../audio";
import { ouvreBoutique } from "./boutique";
import { ouvreCodex } from "./cartes";
import { ouvreCompte } from "./compte";
import { jeu } from "./etat";
import { backHome, show } from "./navigation";
import { joueLaSuite } from "./parcours";
import { renderReglages } from "./reglages";
import { multi } from "./salon";
import { $, appEl } from "./socle";

/* ------------------------------------------------------------------ *
 * LA BARRE DE NAVIGATION — cinq destinations, JOUER au milieu
 *
 * JOUER est surélevée parce que c'est la réponse par défaut : elle ne doit pas
 * se chercher. Les quatre autres sont des détours qu'on prend en connaissance
 * de cause.
 * ------------------------------------------------------------------ */

/*
 * LA BARRE REMONTE SUR LARGE — et c'est un DÉPLACEMENT, pas un doublon.
 *
 * Sur téléphone, la navigation est une barre BASSE : hors flux dans `#app`,
 * donc elle ne peut pas rogner le terrain, et elle reste sous le pouce. Sur
 * écran large elle rejoint la barre du haut, à côté de l'enseigne — c'est la
 * vue 22/27, et c'est aussi la seule place qui ne coûte rien à la hauteur, la
 * ressource rare du bureau (mesuré : la faille finissait à 906 pour 860).
 *
 * ⚠️ UN SEUL JOUER, ET UN SEUL DE CHAQUE. On DÉPLACE les mêmes éléments, on
 * n'en déclare pas une seconde série pour le bureau. Deux rendus du même
 * bouton, ce sont deux gestionnaires à garder d'accord — et le jour où l'un
 * change, l'autre ment. C'est la faute du « filtre PLUS la grille ».
 *
 * `.nav__centre` (JOUER et « ta règle t'attend ») sort du `#nav` pour se poser
 * APRÈS le compte, à droite : c'est l'ordre de la maquette, et il ne
 * s'obtiendrait pas par `order` puisque les deux vivent dans des parents
 * différents.
 *
 * Idempotent : on ne touche au DOM que si le parent n'est pas déjà le bon.
 * Même précaution que `show()`, qui reparente déjà `#topbar` à chaque écran.
 */
const LARGE = window.matchMedia?.("(min-width: 900px)") ?? null;

export function poseBarre(): void {
  const large = LARGE?.matches ?? false;
  const nav = $("nav");
  const centre = document.querySelector<HTMLElement>(".nav__centre");
  const rangee = document.querySelector<HTMLElement>(".topbar__row");
  const gauche = document.querySelector<HTMLElement>(".topbar__left");
  const droite = document.querySelector<HTMLElement>(".topbar__right");
  if (!centre || !rangee || !gauche || !droite) return;

  if (large) {
    /*
     * ⚠️ TROIS ENFANTS DANS LA RANGÉE, PAS QUATRE. Elle est une grille
     * `auto 1fr auto` : un quatrième enfant se replie sur une seconde ligne et
     * la barre passe de 56 à 110 px de haut — mesuré, avec le JOUER remonté
     * au-dessus du cadre. `.topbar__left` déménage donc dans le groupe de
     * droite plutôt que de rester un enfant de plus.
     *
     * Et c'est l'ORDRE DU DOCUMENT qui place — enseigne, destinations, le
     * reste. Aucun `order` : le dépôt en a déjà payé deux.
     */
    if (nav.parentElement !== rangee || nav.nextElementSibling !== droite) {
      rangee.insertBefore(nav, droite);
    }
    if (gauche.parentElement !== droite) droite.insertBefore(gauche, droite.firstChild);
    if (centre.parentElement !== droite) droite.appendChild(centre);
  } else {
    if (nav.parentElement !== appEl) appEl.insertBefore(nav, appEl.firstChild);
    if (gauche.parentElement !== rangee) rangee.insertBefore(gauche, rangee.firstChild);
    if (centre.parentElement !== nav) {
      // Au milieu des cinq : c'est la grille `1fr 1fr 82px 1fr 1fr` qui le
      // place, donc il doit revenir à son rang exact.
      nav.insertBefore(centre, nav.children[2] ?? null);
    }
  }
  appEl.classList.toggle("barre-haute", large);
}

/*
 * ⚠️ DEUX DECLENCHEURS, ET AUCUN N'EST DE TROP.
 *
 * `matchMedia` est le bon signal — il ne se declenche qu'au franchissement du
 * seuil. Mais il ne suffit pas : mesure dans le volet, un changement de
 * viewport peut ne PAS emettre l'evenement, et surtout `show()` — l'autre
 * chemin — n'est pas appele quand on redimensionne une fenetre. Un joueur qui
 * reduit son navigateur garderait la barre en haut, sans barre basse et sans
 * JOUER sous le pouce.
 *
 * Le second declencheur est sans risque : `poseBarre` est idempotente, elle ne
 * touche au DOM que si le parent n'est pas deja le bon. Et elle ne decide
 * jamais sur une grandeur qu'elle modifie — le parent d'un noeud hors flux ne
 * change pas la largeur de la fenetre, donc pas d'oscillation possible.
 */
LARGE?.addEventListener("change", () => poseBarre());

/** Ce que la barre annonce, recalculé à chaque changement d'écran. */
export function majNav(): void {
  const s = P.load();

  // MULTI se grise plutôt que de disparaître : un trou dans une barre de
  // cinq se lit comme une panne, un bouton éteint se lit comme un état.
  $<HTMLButtonElement>("navMulti").disabled = !multi.available;

  /*
   * Le COMPTEUR de cartes et la PASTILLE du jour vivent dans la destination
   * elle-meme (`CARTES 7/16`, `DAILY •`), comme dans la source de la maquette.
   * Ils ne paraissent qu'en large : dans la barre basse, une case n'a pas la
   * place d'un second mot.
   */
  const vues = ONE_RULES.filter((r) => !!s.encountered[r.id]).length;
  $("navCartesCompte").textContent = `${vues}/${ONE_RULES.length}`;
  $("navBoutiquePieces").textContent = String(s.coins);

  // « TA RÈGLE T'ATTEND » n'a de sens que pour qui a déjà une règle au carnet :
  // à zéro, il n'y a rien qui attende, et la phrase promettrait du vide.
  const aUneRegle = ONE_RULES.some((r) => !!s.encountered[r.id]);
  $("navAttend").textContent = aUneRegle ? t("navAttend") : "";

  // La destination courante se lit, comme dans la maquette. FICHE reste
  // sous CARTES ou TRAINING selon le cadre qui l'a ouverte.
  const sousCodex = jeu.screen === "codex" || jeu.screen === "fiche";
  $("navCartes").classList.toggle("is-on", sousCodex);
  $("navParcours").classList.toggle("is-on", jeu.screen === "home" || jeu.screen === "niveau");
  $("navBoutique").classList.toggle("is-on", jeu.screen === "boutique");
  $("navMulti").classList.toggle(
    "is-on",
    jeu.screen === "multi-join" ||
      jeu.screen === "multi-id" ||
      jeu.screen === "multi-lobby" ||
      jeu.screen === "multi-end",
  );

}

$("navCartes").addEventListener("click", () => {
  sfx.ui();
  ouvreCodex("collection", "nav");
});

$("navParcours").addEventListener("click", () => {
  sfx.ui();
  jeu.chapitreVu = null;
  backHome();
});

$("navBoutique").addEventListener("click", () => {
  sfx.ui();
  ouvreBoutique();
});

$("navJouer").addEventListener("click", () => {
  sfx.ui();
  // La MÊME porte que JOUER sur l'accueil, première arrivée comprise : deux
  // chemins vers la première partie finiraient par diverger.
  joueLaSuite();
});

$("navMulti").addEventListener("click", () => {
  sfx.ui();
  $("btnMulti").dispatchEvent(new MouseEvent("click", { bubbles: true }));
});

$("btnTopCompte").addEventListener("click", () => {
  sfx.ui();
  void ouvreCompte();
});
$("btnTopBrand").addEventListener("click", () => {
  if (jeu.screen === "home") return;
  sfx.ui();
  backHome();
});
$("btnTopReglages").addEventListener("click", () => {
  sfx.ui();
  renderReglages();
  show("reglages");
});
