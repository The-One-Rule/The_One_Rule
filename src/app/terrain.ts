/**
 * LA PLACE DU TERRAIN dans la fenêtre : bandes réservées, gouttières, taille.
 */
import { stableGutter, wantsColumns } from "../render/layout";
import { poseDebout } from "../i18n";
import {
  paysageSerre,
  RESERVE_CONSIGNE_COUCHE,
  RESERVE_HUD_MULTI,
  RESERVE_HUD_MULTI_COUCHE,
  RESERVE_PIED_COUCHE,
} from "../render/orientation";
import { poseBarre } from "./barre";
import { appEl, cv, scene } from "./socle";

export let gutters = false;
let lastKey = "";
/** La bande basse réservée aux plaques du multi debout — voir la boucle. */
let reserveMulti = 0;

/**
 * Les deux bandes que le PAYSAGE SERRÉ réserve au HUD sorti du flux.
 *
 * ⚠️ ELLES NE DÉPENDENT QUE DE LA FENÊTRE, jamais d'un état de la partie ni
 * d'une mesure de la mise en page : c'est ce qui les rend utilisables dans la
 * décision des colonnes sans rouvrir la boucle de la décision n°2. Et c'est
 * le même critère que la feuille de style, au pixel — si les deux
 * divergeaient, le HUD flotterait hors de la bande que le terrain lui laisse.
 */
function reservesCouchees(): { haut: number; bas: number } {
  const serre =
    typeof window !== "undefined" && paysageSerre(window.innerWidth, window.innerHeight);
  return serre ? { haut: RESERVE_CONSIGNE_COUCHE, bas: RESERVE_PIED_COUCHE } : { haut: 0, bas: 0 };
}

/**
 * La bande que le calque d'un SALON réclame sous le terrain.
 *
 * Couché, il est plus court : les émotes s'y posent à côté des plaques au lieu
 * d'occuper leur propre rangée, et la plaque perd le nom de règle de
 * l'adversaire. Voir `RESERVE_HUD_MULTI_COUCHE`.
 */
export function reserveSalon(): number {
  const serre =
    typeof window !== "undefined" && paysageSerre(window.innerWidth, window.innerHeight);
  return serre ? RESERVE_HUD_MULTI_COUCHE : RESERVE_HUD_MULTI;
}

/**
 * Pose les deux réserves sur la scène. UN SEUL endroit qui les écrit.
 *
 * La bande basse a deux sources — le pied couché et les plaques d'un salon —
 * et c'est le MAXIMUM qui gagne : additionner rognerait deux fois la même
 * bande, et laisser la dernière écrite gagner ferait dépendre le terrain de
 * l'ordre des événements.
 */
function poseReserves(): void {
  const rc = reservesCouchees();
  scene.poseReserveHaut(rc.haut);
  scene.poseReserveBas(Math.max(rc.bas, reserveMulti));
}

/** Change la bande basse des plaques, et ne recalcule le terrain que si elle a bougé. */
export function reserveEnBas(r: number): void {
  if (r === reserveMulti) return;
  reserveMulti = r;
  // `syncField` repose les deux bandes : le pied couché ne se perd pas
  // quand la réserve des plaques se relâche.
  syncField();
}
/** Verrou anti-oscillation de la mise en page — voir syncField(). */
let lastGutterToggle = -Infinity;
let gutterRecheck: ReturnType<typeof setTimeout> | null = null;
const GUTTER_LOCK_MS = 450;
/**
 * Recalcule la transformation, puis publie le champ pour le CSS.
 *
 * L'écriture est conditionnée à un changement réel : écrire des variables
 * depuis un ResizeObserver qui observe la même boîte est le plus court chemin
 * vers une boucle de mise en page.
 */
export function syncField(): void {
  // Avant le redimensionnement : c'est lui qui recalcule le cadrage.
  poseReserves();
  scene.resize();
  // Le texte suit le terrain : debout, « à gauche » se dit « en haut ».
  poseDebout(scene.debout);
  const f = scene.fieldRect();
  const a = appEl.getBoundingClientRect();
  const c = cv.getBoundingClientRect();
  const top = Math.round(c.top - a.top + f.y);
  const left = Math.round(c.left - a.left + f.x);
  const gw = Math.round(f.x);
  const key = `${top}|${left}|${gw}|${Math.round(f.w)}|${Math.round(f.h)}`;
  if (key === lastKey) return;
  lastKey = key;
  appEl.style.setProperty("--field-top", `${top}px`);
  appEl.style.setProperty("--field-left", `${left}px`);
  appEl.style.setProperty("--field-w", `${Math.round(f.w)}px`);
  appEl.style.setProperty("--field-h", `${Math.round(f.h)}px`);
  appEl.style.setProperty("--gutter-w", `${gw}px`);
  /*
   * La décision « colonnes latérales ou bandeau du bas » ne doit PAS se prendre
   * sur la gouttière courante.
   *
   * En bandeau, les plaques sont dans le flux : elles prennent de la hauteur,
   * la scène rétrécit, la gouttière s'élargit. En colonnes, elles sortent du
   * flux : la scène grandit, la gouttière se réduit. Décider sur cette
   * grandeur, c'est mesurer ce que la décision vient de changer — les deux
   * états se répondent, la mise en page clignote, et le navigateur finit par
   * abandonner des notifications de redimensionnement en laissant la géométrie
   * figée sur une valeur fausse. C'est ce qui rendait les pièces invisibles,
   * puis les plaques tantôt sur les côtés, tantôt en bas, sans logique visible.
   *
   * Élargir la bande ou temporiser ne faisait qu'amortir une boucle qui n'a pas
   * lieu d'exister. On calcule donc la gouttière que produirait TOUJOURS le mode
   * colonnes, en reconstituant la hauteur de scène plaques hors flux. Cette
   * grandeur est la même dans les deux états : la boucle est rompue par
   * construction, plus par tempérament.
   *
   * Les plaques ne sont plus jamais dans le flex : colonnes (`has-gutters`)
   * ou calque `#liveHud`. `offsetHeight` d'un abspos n'est PAS zéro ; l'ajouter
   * au canvas déjà plein recréerait la boucle de gouttières.
   */
  const hHorsFlux = cv.clientHeight;
  /*
   * ⚠️ LA DÉCISION SE PREND SANS LA RÉSERVE, et c'est la décision n°2 : la
   * réserve n'existe QUE hors colonnes, donc la compter ici ferait décider sur
   * une grandeur que la décision modifie. `stableGutter` répond toujours à la
   * même question — « quelle gouttière produirait le mode colonnes ? ».
   */
  const rc = reservesCouchees();
  const next = wantsColumns(
    stableGutter(
      cv.clientWidth,
      hHorsFlux,
      scene.debout ? "portrait" : "paysage",
      // Le pied couché existe dans les DEUX états : il entre dans la décision.
      rc.bas,
      rc.haut,
    ),
    gutters,
  );
  if (next === gutters) return;

  /*
   * Bascule DIFFÉRÉE, jamais abandonnée.
   *
   * Première version de ce verrou : on jetait la bascule quand elle arrivait
   * trop tôt. Or syncField() ne tourne que sur événement — ResizeObserver ou
   * resize de fenêtre. Une bascule jetée n'était donc reprise par personne, et
   * la mise en page restait coincée dans le mauvais état : colonnes latérales
   * conservées alors que la gouttière était retombée à ~10 px, donc plaques
   * rognées par l'`overflow: hidden` de la colonne.
   *
   * On réarme donc une vérification pour la fin du verrou. La terminaison est
   * toujours garantie — une bascule ne peut pas en déclencher une autre dans
   * la même rafale de mesures — mais aucune transition n'est perdue.
   */
  const attente = GUTTER_LOCK_MS - (performance.now() - lastGutterToggle);
  if (attente > 0) {
    if (gutterRecheck === null) {
      gutterRecheck = setTimeout(() => {
        gutterRecheck = null;
        syncField();
      }, attente);
    }
    return;
  }
  lastGutterToggle = performance.now();
  gutters = next;
  appEl.classList.toggle("has-gutters", next);
}
window.addEventListener("resize", () => poseBarre());

/*
 * ⚠️ LE MEME OBSERVATEUR PLACE LA BARRE.
 *
 * `matchMedia` et l'evenement `resize` sont les bons signaux, mais aucun des
 * deux n'est garanti : mesure dans le volet du navigateur, passer de 1280 a
 * 375 n'en emettait AUCUN — la barre restait en haut, sans barre basse et sans
 * JOUER sous le pouce. Un evenement dispatche a la main la remettait
 * correctement, donc le code etait juste et c'est le signal qui manquait.
 *
 * `ResizeObserver` sur le canvas est le chemin auquel ce depot fait deja
 * confiance pour les gouttieres, et il observe une boite qui suit la fenetre.
 * `poseBarre` etant idempotente, l'y accrocher ne coute rien.
 */
if (typeof ResizeObserver !== "undefined") {
  new ResizeObserver(() => syncField()).observe(cv);
  /*
   * ⚠️ ON OBSERVE `#app`, PAS LE CANVAS.
   *
   * Le canvas est masqué sur les écrans de menu : sa boîte ne change donc pas
   * quand la fenêtre change, et l'observateur ne se déclenche jamais là où la
   * barre doit bouger. Mesuré — passer de 1280 à 375 sur l'accueil laissait la
   * barre en haut, sans barre basse et sans JOUER sous le pouce.
   *
   * `#app` suit la fenêtre sur tous les écrans, y compris les menus. Et
   * `poseBarre` étant idempotente, l'observer ne coûte rien : elle ne touche
   * au DOM que si le parent n'est pas déjà le bon.
   */
  new ResizeObserver(() => poseBarre()).observe(appEl);
}
window.addEventListener("resize", () => syncField());
window.visualViewport?.addEventListener("resize", () => {
  syncField();
  poseBarre();
});
