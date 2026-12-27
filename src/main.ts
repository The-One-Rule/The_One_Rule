/**
 * LE DÉMARRAGE DU CLIENT : ce qui s'exécute une fois, dans cet ordre.
 *
 * Le jeu lui-même vit dans `app/`, un module par écran ou par sujet (ADR 0014).
 * Chacun pose ses écouteurs à l'import : la liste d'imports du bas est donc du
 * code, pas du rangement. `entry.tsx` importe ce fichier APRÈS avoir monté le DOM.
 */
import "./style.css";
import "./theme.css";
import { dayIndex } from "./game/daily";
import { estConnecte, litRetourConnexion, rafraichit } from "./compte";
import * as P from "./game/progress";
import { arriveEnJouant } from "./game/premier-coup";
import { readChallenge } from "./game/replay";
import { montreToast } from "./render/micro";
import { ecranAuChargement } from "./route";
import { poseArrivee } from "./histoire";
import { brancheProfil } from "./profil";
import { envoieIdentite } from "./compte/revendication";
import { t } from "./i18n";
import { readInvite } from "./multi";
import { renderHome } from "./app/accueil";
import { ouvreAdresse, repeintChiffres } from "./app/adresses";
import { loop } from "./app/boucle";
import { demarreCompte, peintBoutonProfil, renderCompte } from "./app/compte";
import { loadChallenge } from "./app/defi";
import { jeu } from "./app/etat";
import { setupAnalytics } from "./app/mesure";
import { appliqueTheme } from "./app/reglages";
import { multi } from "./app/salon";
import { $ } from "./app/socle";
import { syncField } from "./app/terrain";
import { estNouveau, ouvrePremierCoup, tuto } from "./app/tutoriel";
// Rien n'est appelé d'ici dans ceux-ci, mais ils posent des écouteurs à l'import.
import "./app/amis";
import "./app/annonce";
import "./app/barre";
import "./app/boutique";
import "./app/brief";
import "./app/cartes";
import "./app/classement";
import "./app/crochet-dev";
import "./app/entrees";
import "./app/fin";
import "./app/parcours";
import "./app/partage";
import "./app/relance";
import "./app/sollicitations";
import "./app/solo";

syncField();

jeu.day = dayIndex();
setupAnalytics();

/*
 * Le compte, s'il y en a un.
 *
 * Deux gestes, tous deux sans conséquence quand ils échouent :
 *
 *   · `litRetourConnexion()` ramasse le jeton que `api/auth.ts` a posé dans le
 *     FRAGMENT au retour du fournisseur, puis l'efface de l'URL. Il n'efface
 *     que son propre paramètre : un lien d'invitation `#j=CODE` peut cohabiter
 *     et `readInvite()` doit encore le trouver juste en dessous.
 *
 *   · `rafraichit()` renouvelle le jeton s'il approche de sa fin. C'est ce qui
 *     donne son sens à la durée de vie de 24 h : le serveur de salons ne peut
 *     pas vérifier une révocation, donc c'est la péremption qui la rend
 *     effective. Lancé sans être attendu — rien ici ne doit retarder
 *     l'affichage, et surtout pas l'ouverture d'un lien d'invitation.
 */
jeu.retourCompte = litRetourConnexion();

/*
 * Le renouvellement ne se fait plus qu'à l'OUVERTURE du site : un onglet de
 * téléphone reste en mémoire des jours, et son jeton de 24 h y expirait sans
 * que rien ne le renouvelle. On le relance au retour sur l'onglet, et toutes
 * les demi-heures tant qu'il reste ouvert. Sans compte, `rafraichit` ne fait
 * rien et ne coûte rien.
 */
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") void rafraichit().then(() => repeintChiffres());
});
setInterval(() => void rafraichit().then(() => repeintChiffres()), 30 * 60 * 1000);

renderHome();

/*
 * Et le multi PAR-DESSUS, une fois seulement.
 *
 * `createMulti()` s'exécute pendant l'évaluation du module, donc AVANT que
 * `renderHome()` n'ait posé la langue enregistrée : tout ce qu'il peint à
 * l'initialisation le fait en français, quelle que soit la langue du joueur.
 * Mesuré : les six boutons d'émote restaient « SALUT · BRAVO · HA ! » dans un
 * salon anglais, et rien ne les repeignait tant qu'on ne touchait pas au
 * sélecteur FR/EN. Un défaut invisible au premier chargement, qui ne se voit
 * qu'en jeu.
 */
multi.onLangue();

/*
 * LE NOM VALIDÉ REJOINT LE COMPTE — quel que soit l'écran d'où l'on venait.
 *
 * C'était le défaut de fond derrière « impossible de changer nom après
 * connexion » : l'écran d'identité n'écrivait que la sauvegarde locale. Un
 * joueur connecté se renommait donc pour lui seul, et le classement — la seule
 * surface où son nom est vu par d'autres — gardait l'ancien, ou rien du tout.
 *
 * Posé ici plutôt que sur le bouton de l'écran COMPTE : le multijoueur aussi
 * fait passer par cet écran, et un nom changé avant d'entrer dans un salon doit
 * suivre de la même façon. Un seul chemin, donc un seul comportement.
 *
 * ⚠️ L'ÉCHEC N'EST PAS BLOQUANT, et c'est la doctrine n°12 : aucune
 * fonctionnalité de jeu ne dépend du compte. Le nom est déjà écrit localement
 * quand on arrive ici — le multijoueur marchera. Le serveur, lui, rattrapera au
 * prochain rafraîchissement de jeton.
 */
brancheProfil(() => {
  multi.envoieProfil();
  peintBoutonProfil();
});

multi.onIdentite(() => {
  peintBoutonProfil();
  if (!estConnecte()) return;
  void envoieIdentite().then((moi) => {
    if (!moi) {
      // On ne le dit QUE si le joueur regarde l'écran du compte : ailleurs, ce
      // serait une alerte sur un problème qui ne l'empêche de rien faire.
      if (jeu.screen !== "compte") return;
      $("compteDanger").textContent = t("cptNomRate");
      $("compteDanger").classList.remove("hidden");
      return;
    }
    if (jeu.screen === "compte") renderCompte();
  });
});

jeu.bootCompte = demarreCompte();

const invite = readInvite();

// Un lien de défi ouvre directement l'annonce de la règle : celui qui clique
// vient pour affronter quelqu'un, pas pour lire un menu.
const lienDeDefi = /[#&]d=/.test(location.hash);
const incoming = readChallenge();
/*
 * PAR OÙ L'ON ENTRE — et l'ordre EST la priorité.
 *
 * ⚠️ **CETTE LIGNE ÉCRASAIT L'ADRESSE, ET C'ÉTAIT LE BUG RAPPORTÉ** : « quand
 * je tape ma propre url vers une page du site elle me ramène directement à la
 * page principale ». Le `else show("home")` date d'avant le routeur, quand le
 * site n'avait qu'une seule adresse. Le bloc qui ouvre l'écran demandé
 * s'exécutait plus haut dans le fichier — donc AVANT celui-ci — et se faisait
 * piétiner à chaque chargement, en silence.
 *
 * Mesuré côté serveur pour écarter la piste : `/solo` répond bien 200, sert
 * l'application, et le bundle déployé contient le routage. Le défaut était
 * entièrement ici.
 *
 * Les trois entrées, dans l'ordre où elles priment :
 *
 *   1. un lien de DÉFI ouvre directement l'annonce de la règle — celui qui
 *      clique vient affronter quelqu'un, pas lire un menu ;
 *   2. un lien d'INVITATION ouvre le salon, pour la même raison ;
 *   3. sinon, l'ADRESSE décide. Elle ne vient pas d'un lien reçu mais de ce que
 *      le joueur a tapé ou mis en favori : c'est un choix, et il passe après un
 *      lien qu'on lui a envoyé mais avant le réglage par défaut.
 *
 * ⚠️ `poseArrivee` dans TOUS les cas, y compris les deux premiers : la première
 * entrée de l'histoire doit être celle où l'on est, sinon le premier appui sur
 * PRÉCÉDENT fait sortir du site alors qu'on vient d'arriver.
 */
const arrivee = ecranAuChargement(location.pathname);
poseArrivee(arrivee);
if (incoming) loadChallenge(incoming);
else if (invite && multi.available) multi.openFromInvite(invite);
// LE PREMIER COUP : un nouveau venu arrivé sur l'accueil est DANS la première
// manche — voir `game/premier-coup.ts`. Tout le reste suit son adresse. Un
// lien de défi ILLISIBLE reste un lien : il mène au menu, où le toast
// d'en dessous dit ce qui s'est passé.
else if (arriveEnJouant({ ecran: arrivee, nouveau: estNouveau(), lien: lienDeDefi })) ouvrePremierCoup();
else ouvreAdresse(arrivee);
if (lienDeDefi && !incoming) montreToast(t("defiIllisible"), t("defiIllisibleQuoi"), 4000);
requestAnimationFrame(loop);

/*
 * UN LIEN COLLÉ DANS UN ONGLET DÉJÀ OUVERT ne recharge pas la page : seul le
 * fragment change, et rien ne le lisait — l'ami collait l'invitation et restait
 * sur l'accueil. Jamais pendant une partie ni depuis un salon : on y quitterait
 * sa table sans l'avoir demandé.
 */
window.addEventListener("hashchange", () => {
  if (jeu.session || tuto || multi.isPlayingMulti() || jeu.screen === null) return;
  if (jeu.screen === "multi-lobby" || jeu.screen === "multi-end") return;
  const code = readInvite();
  if (code && multi.available) {
    multi.openFromInvite(code);
    return;
  }
  if (!/[#&]d=/.test(location.hash)) return;
  const defi = readChallenge();
  if (defi) loadChallenge(defi);
  else montreToast(t("defiIllisible"), t("defiIllisibleQuoi"), 4000);
});

// L'apparence se pose AVANT la première image, quel que soit l'écran d'arrivée.
appliqueTheme(P.load().theme);
