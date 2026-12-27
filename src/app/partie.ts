/**
 * UNE PARTIE : le battement de lecture, le lancement, les actions, l'abandon, la revanche.
 */
import { DAILY_LENGTH, PACE_DEFAULT } from "../engine/difficulty";
import { mulberry32 } from "../engine/rng";
import type { Action } from "../engine/types";
import { PALIER_MAX, pileCameleon, pileEscalade } from "../engine/escalade";
import { dailySeed, ruleOfDay } from "../game/daily";
import * as ESC from "../game/escalier";
import * as PC from "../game/parcours";
import { TOUCH_ONLY } from "../appareil";
import { estConnecte } from "../compte";
import * as P from "../game/progress";
import { Session } from "../game/session";
import { lancementRefuse, vueDuJour } from "../render/jour";
import { tempsDeLecture } from "../game/lecture";
import { t, tp } from "../i18n";
import { musicApi, sfx, unlock } from "../audio";
import { track } from "../analytics";
import { majGouttieres, peintPuces } from "./boucle";
import { estJouableIci, openBrief, regleJouableIci } from "./brief";
import { spaceDown } from "./entrees";
import { jeu, niveauDemandeOuEnCours, palierDuRun } from "./etat";
import { jourDuRunClos, rafraichitJour } from "./jour";
import { openRanked } from "./mode-classe";
import { backHome, show } from "./navigation";
import { react } from "./reactions";
import { oublieRival } from "./rival";
import { multi } from "./salon";
import { $, hud, scene } from "./socle";

let attentesCompte = 0;
/** Au-delà, le run du jour part en local : jouer ne dépend jamais du compte (n°12). */
const ATTENTE_COMPTE_MS = 4000;

/**
 * LE BATTEMENT DE LECTURE, entre COMMENCER et la première consigne.
 *
 * Mesuré avant : **50 ms**. Le joueur cliquait, et l'instant d'après une
 * consigne lui demandait d'agir en moins d'une seconde et demie, sa règle
 * réduite à trois mots dans le bandeau. Rapporté comme « jeté dans la fosse
 * aux lions ». Le multijoueur avait déjà résolu ça (`COUNTDOWN_MS`, « c'est le
 * temps de LIRE sa règle ») ; le solo n'avait rien.
 *
 * ⚠️ Il est porté par la BOUCLE DE JEU, pas par un `setTimeout`. Deux raisons :
 * le filet de `smoke.test.ts` déroule des frames et ne verrait jamais une
 * minuterie, et une minuterie continuerait de courir sur un onglet qui ne
 * compose pas — le joueur reviendrait sur un run déjà commencé sans lui.
 *
 * Le joueur reste sur le BRIEF pendant ce temps : sa règle y est déjà en grand
 * avec son explication. Aucun panneau de plus à entretenir, et comme le brief
 * est un écran de menu, `fieldRect()` n'est pas touché (décision n°10).
 */
export let lecture: { jusqua: number; maintien: boolean; libelle: string } | null = null;

/**
 * @param avecLecture Faux pour une REVANCHE de duel, qui repart de l'écran de
 * fin sans repasser par le brief : y faire courir un rebours poserait le
 * décompte sur un bouton invisible, donc une pause de plusieurs secondes où
 * l'écran ne dit rien. Le joueur vient de jouer cette règle exacte — il n'a
 * rien de neuf à lire.
 */
export function startRun(avecLecture = true): void {
  if (!jeu.pendingRule) return;
  /*
   * ⚠️ Un second appel pendant le battement le RELANCERAIT.
   *
   * ESPACE et ENTRÉE lancent aussi depuis le brief, et rien n'empêche d'appuyer
   * pendant le rebours. Le second appel relirait `bouton.textContent` pour
   * mémoriser le libellé — sauf qu'il vaut alors « 3 ». Le bouton COMMENCER
   * serait remplacé par un chiffre, et le resterait.
   */
  if (lecture) return;
  /*
   * NAVIGATEUR NEUF + COMPTE : la sync n'a pas encore écrit les essais.
   *
   * `demarreCompte` est lancé sans être attendu — c'est juste pour
   * l'accueil et le salon (n°12). Le run du jour, lui, se compare : on
   * attend que le compte ait parlé, puis on relance. Un échec réseau
   * pose `compteBootFini` quand même, et on joue en local.
   */
  if (
    jeu.pendingMode === "daily" &&
    !jeu.challenge &&
    !jeu.ranked &&
    estConnecte() &&
    !jeu.compteBootFini &&
    jeu.bootCompte
  ) {
    if (jeu.attenteCompte) return;
    const numero = (jeu.attenteCompte = ++attentesCompte);
    $<HTMLButtonElement>("btnGo").disabled = true;
    /*
     * ⚠️ BORNÉE, et annulée si l'on s'en va. Un réseau qui ne répond pas
     * laissait COMMENCER mort sans un mot ; et quand il finissait par
     * répondre, la partie se lançait par-dessus l'écran où le joueur était
     * allé entre-temps, en prenant un essai.
     */
    const delai = new Promise((ok) => setTimeout(ok, ATTENTE_COMPTE_MS));
    void Promise.race([jeu.bootCompte, delai]).finally(() => {
      if (jeu.attenteCompte !== numero) return;
      jeu.attenteCompte = 0;
      jeu.compteBootFini = true;
      $<HTMLButtonElement>("btnGo").disabled = false;
      startRun(avecLecture);
    });
    return;
  }
  if (jourDuRunClos()) {
    openBrief("daily");
    return;
  }
  if (jeu.pendingRule.watchRelease === " " && !spaceDown) {
    $("briefWarn").textContent = t("briefEspace");
    $("briefWarn").classList.remove("hidden");
    return;
  }
  unlock();
  if (!avecLecture) {
    lanceRun();
    return;
  }
  const s = P.load();
  const bouton = $<HTMLButtonElement>("btnGo");
  bouton.disabled = true;
  bouton.classList.add("btn--lecture");
  lecture = {
    // La règle du BRIEF, et elle seule. En escalade, celles qui s'ajoutent
    // ensuite ont déjà leur annonce en jeu (`regleAjoutee`), et la pile n'est
    // tirée qu'au lancement — la recalculer ici la ferait diverger du run.
    jusqua: performance.now() + tempsDeLecture(jeu.pendingRule, s),
    maintien: jeu.pendingRule.watchRelease === " ",
    // On MÉMORISE le libellé plutôt que de le recalculer : trois endroits
    // l'écrivent (entraînement, maintien, défi), et un quatrième calcul
    // finirait par diverger des trois autres.
    libelle: bouton.textContent ?? "",
  };
  majLecture(performance.now());
}

/** Le rebours à l'écran, et le départ quand il tombe à zéro. */
export function majLecture(now: number): void {
  if (!lecture) return;
  /*
   * ⚠️ Une règle à MAINTIEN se surveille pendant le battement.
   *
   * LA MAIN GAUCHE demande de tenir ESPACE. Le contrôle se faisait au clic ;
   * avec trois secondes d'attente, on peut relâcher entre-temps et entrer en
   * partie sans maintien — donc mourir sur-le-champ sans comprendre.
   */
  if (lecture.maintien && !spaceDown) {
    annuleLecture();
    $("briefWarn").textContent = t("briefEspace");
    $("briefWarn").classList.remove("hidden");
    return;
  }
  const reste = lecture.jusqua - now;
  if (reste <= 0) {
    const b = $<HTMLButtonElement>("btnGo");
    b.disabled = false;
    b.classList.remove("btn--lecture");
    /*
     * ⚠️ ON REND SON LIBELLE AU BOUTON — LA FIN NORMALE L'OUBLIAIT.
     *
     * Seul `annuleLecture` le restituait, c'est-a-dire seulement sur une sortie
     * PREMATUREE. Un rebours mene a son terme laissait donc « 1 » sur le
     * bouton, pour de bon. Releve en deroulant la boucle image par image :
     *
     *     brief:START | +800ms:3 | +1600ms:2 | +2400ms:1 | +3200ms:1 (en jeu)
     *
     * Invisible pendant la partie — le brief est masque — et efface au brief
     * suivant, puisque `openBrief` reecrit le libelle. D'ou une panne qui ne se
     * declenche que par un chemin : lancer, laisser le rebours finir, revenir
     * au brief, relancer, puis ECHAP pendant CE rebours-la. `startRun` avait
     * memorise `bouton.textContent` — qui valait « 1 » — et `annuleLecture`
     * le restituait fidelement. Bouton bloque sur un chiffre.
     *
     * C'est la meme racine que le bug deja documente sur ESPACE : celui-la
     * avait ete ferme du cote de l'appel en trop, pas du cote de la cause. La
     * regle du depot le disait pourtant — « une valeur memorisee doit l'etre a
     * un instant ou l'on sait ce qu'elle vaut ». On garantit donc qu'au repos
     * le bouton ne porte JAMAIS un chiffre, ce qui rend la memorisation
     * toujours vraie.
     */
    b.textContent = lecture.libelle;
    lecture = null;
    lanceRun();
    return;
  }
  $("btnGo").textContent = String(Math.ceil(reste / 1000));
}

/** Retour au brief sans lancer : sortie d'écran, ou maintien relâché. */
export function annuleLecture(): void {
  if (!lecture) return;
  const { libelle } = lecture;
  lecture = null;
  const b = $<HTMLButtonElement>("btnGo");
  b.disabled = false;
  b.classList.remove("btn--lecture");
  b.textContent = libelle;
}

function lanceRun(): void {
  if (!jeu.pendingRule) return;
  /*
   * Un onglet laissé sur le brief après minuit UTC ne doit plus lancer
   * la graine d'hier. On relit le jour ICI, et on aligne la règle sur
   * la graine — sinon le brief dirait LE SANG et le run jouerait LA POINTE.
   */
  if (jeu.pendingMode === "daily" && !jeu.challenge && !jeu.ranked) {
    rafraichitJour();
    jeu.pendingRule = regleJouableIci(ruleOfDay(jeu.day));
    /*
     * ⚠️ LE POINT DE PASSAGE COMMUN. La lecture a pu durer 3 s, pendant
     * lesquelles la sync recollait « 0 / 3 ». Sans cette garde, le
     * rebours mènerait un quatrième essai. `startRun` a déjà refusé
     * avant le battement ; on refuse encore ICI, parce que la REVANCHE
     * et la fin du rebours arrivent sans y repasser.
     */
    if (lancementRefuse({ mode: jeu.pendingMode, defi: !!jeu.challenge, classe: !!jeu.ranked, vue: vueDuJour(P.load(), jeu.day) })) {
      openBrief("daily");
      return;
    }
  }
  const s = P.load();
  // Un duel rejoue la graine de l'adversaire : les deux joueurs affrontent
  // exactement la même suite de manches, sinon la comparaison ne vaut rien.
  const seed = jeu.ranked
    ? jeu.ranked.seed
    : jeu.challenge
      ? jeu.challenge.seed
      : jeu.pendingMode === "daily"
        ? dailySeed(jeu.day)
        : (Math.random() * 2 ** 31) | 0;
  const rng = mulberry32(seed);

  runId++;
  jeu.lastRoundKey = "";
  jeu.ghostLead = false;
  /*
   * LE RECORD D'AVANT, photographié au lancement.
   *
   * Le pied compare le score courant à ce chiffre pour annoncer le
   * dépassement en direct. Le lire à chaque image donnerait le même résultat
   * aujourd'hui — `majCarnet` n'écrit qu'à la fin du run — mais ferait
   * dépendre l'annonce d'un détail d'ordonnancement qui peut changer. Une
   * photo dit ce qu'on compare.
   */
  // Un niveau du parcours n'a pas de record à battre : il a une CIBLE, que le
  // pied affiche déjà. Sans ce zéro, « RECORD BATTU » sonnerait en plein 1-1.
  /*
   * ⚠️ LA PILE N'A PAS DE RECORD EN MANCHES. Elle lisait celui de
   * l'ENTRAÎNEMENT à l'allure du joueur, et le pied comme l'écran de fin le
   * comparaient à des manches de pile : deux épreuves différentes, donc un
   * « RECORD BATTU » possible sur un run moyen. Son record se compte en RÈGLES
   * tenues (`cleEscalade`), et c'est la carte de relance qui le lit.
   */
  recordAvantRun = niveauDemandeOuEnCours() || jeu.pendingMode === "escalade"
    ? 0
    : jeu.pendingMode === "daily"
      ? (s.daily.score ?? 0)
      // Un duel se joue à l'allure de référence, quoi qu'ait réglé le joueur.
      : jeu.challenge || jeu.ranked
        ? s.bestTraining
        : P.recordDeSonAllure(s);
  jeu.pastilleDite = false;
  oublieRival();
  /**
   * Le palier du niveau joué par ce run, s'il y en a un. Lu une fois.
   *
   * ⚠️ UN DÉFI ET UN MATCH CLASSÉ N'EN ONT JAMAIS, quoi qu'il reste d'armé.
   * `openBrief` remet `niveauEnCours` à zéro sur tout autre lancement — mais
   * la REVANCHE d'un duel appelle `startRun(false)` directement depuis l'écran
   * de fin, sans repasser par le brief. Sans cette garde, enchaîner un niveau
   * puis un duel ferait jouer le duel sur la longueur et la cadence du niveau,
   * c'est-à-dire une partie qui ne se compare plus à celle de l'adversaire —
   * le seul défaut que ce dépôt tient pour fatal.
   */
  const palier = jeu.challenge || jeu.ranked ? undefined : palierDuRun();
  const avecVies = !jeu.challenge && !jeu.ranked && jeu.niveauEnCours !== null;
  /*
   * La pile de l'escalade est tirée d'un RNG À PART.
   *
   * Le même flux sert à bâtir les manches : y prendre quelques nombres
   * décalerait toute la suite, et le run cesserait d'être rejouable à
   * l'identique par `verify.ts`. Un flux dérivé de la même graine garde le
   * déterminisme sans toucher à l'autre.
   */
  /*
   * LE CAMÉLÉON (réglage de LA PILE) tire sa file du MÊME flux dérivé : la
   * graine rejoue l'un comme l'autre (`verify.ts`, `claim.cameleon`).
   */
  const cameleon = jeu.pendingMode === "escalade" && s.pileCameleon;
  const pile =
    jeu.pendingMode === "escalade"
      ? (cameleon ? pileCameleon : pileEscalade)(mulberry32(seed ^ 0x5eca1ade), estJouableIci)
      : undefined;

  jeu.session = new Session({
    mode: jeu.pendingMode,
    rule: pile?.[0] ?? jeu.pendingRule,
    rng,
    now: performance.now(),
    seed,
    touchOnly: TOUCH_ONLY,
    // Un duel rejoue la partie d'un adversaire et se compare à ses temps de
    // passage : il garde l'allure de référence, quoi qu'ait choisi le joueur.
    /*
     * L'ALLURE D'UN PALIER PRIME SUR LA PRÉFÉRENCE DU JOUEUR.
     *
     * C'est le sens même de la montée : le palier 11 EST le passage à × 1,0.
     * La laisser au réglage global rendrait quatre volées identiques et
     * viderait l'escalier de sa moitié.
     */
    pace: jeu.challenge ? PACE_DEFAULT : (palier?.allure ?? s.trainingPace),
    pile,
    cameleon,
    // Les deux leviers du palier. Absents ailleurs — donc `maxRounds` et
    // `buildRound` répondent exactement ce qu'ils répondaient hier.
    longueur: palier?.manches,
    forcePiege: palier ? (l) => ESC.piegeIci(palier, l) : undefined,
    // LE PARCOURS : trois vies, et pas d'échauffement — les vies en tiennent
    // lieu, et elles se voient.
    vies: avecVies ? PC.VIES_NIVEAU : undefined,
    grace: avecVies ? 0 : undefined,
  });
  hud.setVies(avecVies ? PC.VIES_NIVEAU : null, PC.VIES_NIVEAU);
  jeu.finEchauffementDite = false;
  hud.setRule(jeu.session.rule);
  peintPuces(jeu.session);
  hud.hideStamp();
  hud.setFooter(
    0,
    jeu.pendingMode === "daily"
      ? DAILY_LENGTH
      : jeu.pendingMode === "escalade"
        ? // Le chiffre de droite est ce qu'on VISE : le plafond de règles.
          PALIER_MAX
        : // Sur un palier, ce qu'on vise est le palier — pas son record
          // d'entraînement, qui a été fait à une autre allure et sans cadence.
          (palier?.manches ?? P.recordDeSonAllure(s)),
    jeu.niveauEnCours
      ? tp().piedNiveau(jeu.niveauEnCours.chapitre + 1, jeu.niveauEnCours.niveau)
      : jeu.pendingMode === "daily" ? t("piedDaily")(jeu.day) : jeu.pendingMode === "escalade" ? t("modeEscalade") : t("modeTraining"),
    jeu.niveauEnCours
      ? tp().piedCible
      : jeu.pendingMode === "daily" ? t("piedSur") : jeu.pendingMode === "escalade" ? t("piedRegles") : t("piedRecord"),
  );
  $("ghost").classList.toggle("hidden", !jeu.challenge);
  show(null);
  /*
   * LA CARTE EST POSEE AVANT LA PREMIERE MANCHE, PAS PENDANT.
   *
   * `majGouttieres()` ne tournait qu'au CHANGEMENT de manche (`key !==
   * lastRoundKey`), et `lastRoundKey` vient d'etre remis a vide : la gouttiere
   * apparaissait donc a la premiere manche, c'est-a-dire une fois la partie
   * lancee et le chrono parti. Rapporte en soiree : « souvent la carte
   * apparait APRES que la partie ait commence, ca change la dimension et c'est
   * tres perturbant ».
   *
   * L'appeler ici la pose pendant que l'ecran s'ouvre, avant que la moindre
   * consigne s'affiche. La geometrie du champ est donc etablie AVANT le premier
   * geste — et c'est tout ce qui compte, puisque la taille du champ est du
   * gameplay (n°10).
   *
   * Rien n'est calcule deux fois : la boucle ne rappellera `majGouttieres()`
   * qu'au changement de manche, comme avant.
   */
  majGouttieres();
  sfx.runStart();
  musicApi.start();
  // `duel` distingue un défi relevé d'un entraînement ordinaire : les deux
  // arrivent ici en mode "training", et sans ce drapeau le dernier cran de
  // l'entonnoir social est illisible.
  track("run_start", { mode: jeu.pendingMode, rule: jeu.pendingRule.id, day: jeu.day, duel: !!jeu.challenge });
}

export function send(action: Action): void {
  if (!jeu.session || jeu.session.phase !== "playing" || jeu.annoncePause !== null) return;
  const combo = jeu.session.level;
  // Même capture que dans la boucle : `input` peut conclure la manche, et
  // `survive()` ouvre la suivante avant de rendre son verdict.
  const manche = jeu.session.round;
  react(jeu.session.input(action, performance.now()), combo, manche);
}

/** Route une action vers le multi si un match est actif (et pas de run solo). */
export function sendOrMulti(action: Action): void {
  if (jeu.session) {
    send(action);
    return;
  }
  if (!multi.isPlayingMulti()) return;
  const r = multi.trySendMultiAction(action);
  if (!r.consumed || !r.feel) return;
  // Même accusé de réception qu'en solo : voir react().
  if (r.feel.kind === "pending") {
    sfx.step();
    scene.burst(jeu.lastClick.x, jeu.lastClick.y, jeu.lastClick.color, 4, 110);
    return;
  }
  if (r.feel.kind === "survive") {
    const now = performance.now();
    if (r.feel.trap) {
      scene.burstScreen("#CFC9F2");
      scene.flashViolet(now);
      scene.kick(now, 0.45);
    } else scene.impact(jeu.lastClick.x, jeu.lastClick.y, jeu.lastClick.color, jeu.serie + 1, now, jeu.lastClick.r);
  }
}

/**
 * ÉCHAP en pleine partie.
 *
 * Elle ne regardait que `session`, qui n'existe qu'en SOLO : en plein match
 * multijoueur, la touche ne faisait donc rien. Or aucun écran n'est ouvert
 * pendant un match — il n'y a ni bouton QUITTER ni menu — et le pied de
 * l'accueil promet « ÉCHAP POUR LE MENU ». On restait enfermé dans le match
 * jusqu'à sa fin, ou jusqu'à fermer l'onglet.
 *
 * `backHome()` passe par `multi.exitToMenu()`, qui quitte le salon proprement
 * côté serveur : le départ est déclaré, il n'est pas subi comme une coupure.
 */
export function abandon(): void {
  if (jeu.session) {
    jeu.session = null;
    backHome();
    return;
  }
  if (multi.isPlayingMulti()) backHome();
}

/**
 * REJOUER · R.
 *
 * Il appelait `startRun()` directement : même règle, et le brief jamais
 * réaffiché. Les deux défauts rapportés au playtest sortent de là — « six ou
 * sept fois d'affilée la même règle », et « il faudrait pouvoir lire la règle
 * avant ». En enchaînant, on ne la revoyait tout simplement plus.
 *
 * L'entraînement repasse donc par l'annonce, qui tire une nouvelle règle. Un
 * DUEL et le CLASSÉ gardent leur chemin : la comparaison n'a de sens que sur
 * la même partie, et pour eux le brief est déjà rejoué par leur propre
 * ouverture.
 */
export function replay(): void {
  if (jeu.pendingMode === "ranked") {
    void openRanked(); // nouvelle graine, nouvel adversaire : jamais deux fois le même match
    return;
  }
  if (jeu.challenge) {
    // Revanche : même graine, même règle, sinon on ne compare plus rien. Et
    // SANS battement de lecture — on repart de l'écran de fin, où le bouton qui
    // porte le rebours n'est pas affiché.
    startRun(false);
    return;
  }
  /*
   * LE RUN DU JOUR SE REJOUE TANT QU'IL RESTE UN ESSAI.
   *
   * Rapporté du playtest : « le bouton pour rejouer qui bug en silence, par
   * exemple sur la run du jour en solo ». C'était exact, et la faute était
   * ici : cette ligne sortait sans rien faire.
   *
   * La cause est un ajout fait à moitié. Les trois essais quotidiens
   * (`DAILY_ESSAIS`) ont rendu le bouton ACTIF tant qu'un essai demeure — il
   * n'est désactivé qu'à zéro, et il affiche « REJOUER » — mais `replay()` a
   * gardé le garde-fou de l'époque où le run du jour ne se jouait qu'une fois.
   * Les deux moitiés se contredisaient : le bouton promettait, la fonction
   * refusait, et rien ne le disait. Le pire des trois états — un refus muet se
   * lit comme un jeu cassé, pas comme une règle.
   *
   * On repasse par l'annonce, comme l'entraînement et pour la même raison :
   * enchaîner sans revoir sa règle unique était déjà un bug corrigé.
   * `essaisDuJour` reste seul juge du droit à rejouer, et il est déjà appliqué
   * sur le bouton — inutile de le redire ici, ce serait une seconde moitié de
   * plus à tenir d'accord avec la première.
   */
  /*
   * ⚠️ LA PILE SE REJOUE EN PILE. Cette ligne envoyait tout ce qui n'était
   * pas le run du jour vers l'ENTRAÎNEMENT : REJOUER après une pile lançait
   * une partie d'un autre mode, sous une autre règle, sans rien dire. Le
   * classé est sorti plus haut, donc `pendingMode` est ici l'un des trois
   * modes qui ont un brief.
   */
  openBrief(jeu.pendingMode);
}
export let runId = 0;
/** Le record du joueur AVANT le run en cours — photographié au lancement. */
export let recordAvantRun = 0;
