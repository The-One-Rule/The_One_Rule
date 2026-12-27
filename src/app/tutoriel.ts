import type { OneRule } from "../engine/types";
import { ONE_RULES } from "../engine/rules";
import * as P from "../game/progress";
import type { Mode } from "../game/session";
import { jugeClic, mancheDe, REGLE_TUTO, TEMPS_JOUES } from "../game/onboarding";
import type { MancheTuto, Temps } from "../game/onboarding";
import { mancheAttend } from "../game/premier-coup";
import type { PremierGeste } from "../game/premier-coup";
import { composePhrase, langue } from "../i18n";
import { ECRITS } from "../i18n-parcours";
import type { CleEcrite } from "../i18n-parcours";
import { sfx } from "../audio";
import { track } from "../analytics";
import { renderHome } from "./accueil";
import { montreAnnonce } from "./annonce";
import { openBrief } from "./brief";
import { jeu } from "./etat";
import { show } from "./navigation";
import { startRun } from "./partie";
import { $, appEl, hud } from "./socle";

/* ------------------------------------------------------------------ *
 * LA PREMIÈRE ARRIVÉE — six temps, et le piège est la leçon
 *
 * Rapporté par Pierre : ses camarades ont adoré mais n'ont pas compris, et il
 * était à côté pour expliquer. Tant qu'un humain compense, on ne sait pas si le
 * jeu s'explique.
 *
 * ⚠️ Les temps 3 et 5 se jouent sur le VRAI terrain — `show(null)`, le vrai
 * canvas, le vrai `scene.hit()`. Un tutoriel qui simule le jeu enseigne un jeu
 * qui n'existe pas. L'aide est un calque HORS FLUX posé sur la scène, donc
 * `fieldRect()` ne bouge pas (décision n°10).
 * ------------------------------------------------------------------ */
/**
 * Le tutoriel en cours. `manche` vaut `null` pendant la RESPIRATION qui suit un
 * temps réussi : le terrain se vide, la ligne d'aide dit ce qui vient de se
 * passer, puis `suite` ouvre le temps d'après. Tout est porté par la boucle de
 * jeu, jamais par un `setTimeout` — un décor ne court pas sur un onglet qui ne
 * compose pas, et `smoke.test.ts` déroule les images à la main.
 */
export let tuto: {
  temps: Temps;
  manche: MancheTuto | null;
  debut: number;
  suite: { a: number; faire: () => void } | null;
  /** La carte « Raté » est ouverte : la manche est suspendue jusqu'à l'appui. */
  rate: boolean;
  /** L'instant où la carte « Raté » a figé l'horloge. */
  gel: number;
} | null = null;

/**
 * LE PREMIER COUP est en cours : le tutoriel a été ouvert PAR L'ARRIVÉE sur le
 * site, pas par un bouton (`game/premier-coup.ts`). Tant qu'il vaut vrai, la
 * manche attend sans chrono, le pied porte le nom du jeu et MENU, et l'adresse
 * reste celle de l'accueil. Il retombe au premier coup JUSTE.
 *
 * Écrit ici seulement ; `navigation`, `boucle` et `entrees` le LISENT, comme
 * ils lisent `tuto`.
 */
export let premierCoup = false;
/** L'instant de l'arrivée, et si le premier geste a déjà été mesuré. */
let premierCoupDebut = 0;
let premierGesteMesure = false;

/** La respiration entre deux temps : assez pour lire une ligne, pas plus. */
const TUTO_RESPIRE_MS = 1400;

export function regleTuto(): OneRule {
  // Le tutoriel enseigne LE SANG : la couleur est le canal perceptif le plus
  // rapide, on la VOIT sans la chercher. C'est la seule règle facile qui
  // piège, et un tutoriel doit être facile ET piéger.
  return ONE_RULES.find((r) => r.id === REGLE_TUTO) ?? ONE_RULES[0]!;
}

const chTuto = (cle: CleEcrite): string => ECRITS[langue()][cle];

/**
 * Les pastilles d'ÉCHAUFFEMENT (maquette 2.1) : trois points, un par manche
 * du tutoriel, pleins pour celles qui sont faites. C'est tout ce qui est écrit
 * sous le terrain — plus aucun indice (directive de Pierre : « l'indice du
 * piège est trop voyant, ne le garde pas »).
 */
function poseEchauffement(n: Temps): void {
  const note = $("tutoNote");
  note.textContent = "";
  const mot = document.createElement("span");
  mot.className = "tuto__echauffement";
  mot.textContent = chTuto("tuto.echauffement");
  note.appendChild(mot);
  for (let i = 1; i <= TEMPS_JOUES.length; i++) {
    const p = document.createElement("i");
    p.className = "tuto__pastille" + (i < n ? " is-faite" : i === n ? " is-courante" : "");
    note.appendChild(p);
  }
}

/** Le retour d'une manche réussie, dans la zone de la consigne : BIEN ou PIÈGE DÉJOUÉ. */
function poseRetourTuto(kind: "bien" | "piege" | null, sous = ""): void {
  const aide = $("tutoAide");
  aide.className = "tuto__aide" + (kind ? ` is-${kind}` : "");
  aide.textContent = kind === "bien" ? chTuto("tuto.bien") : kind === "piege" ? chTuto("tuto.piegeDejoue") : "";
  aide.dataset.sous = sous;
}

/** Ouvre un temps : on est sur le vrai terrain, avec la vraie règle au bandeau. */
function joueTemps(n: Temps): void {
  const m = mancheDe(n);
  tuto = { temps: n, manche: m, debut: performance.now(), suite: null, rate: false, gel: 0 };
  hud.setRule(regleTuto());
  hud.hideStamp();
  hud.clearRound();
  hud.setMeta("");
  hud.setFooter(0, 0, "—");
  $("tuto").classList.remove("hidden");
  $("tutoRate").classList.add("hidden");
  poseRetourTuto(null);
  if (mancheAttend(premierCoup, n)) {
    // La page est VIVANTE : sans cette ligne, un terrain immobile se lit comme
    // une image. Elle ne dit rien de la réponse — la consigne s'en charge.
    const aide = $("tutoAide");
    aide.className = "tuto__aide is-invite";
    aide.textContent = chTuto("pcoup.aToi");
  }
  poseEchauffement(n);
  show(null);
}

/**
 * LE PREMIER COUP : un nouveau venu arrive DANS la première manche.
 *
 * Pas de menu, pas de brief, pas de rebours (carte « Accueil jouable »). C'est
 * le tutoriel — même terrain, même jugement, même carte « Raté » — ouvert par
 * l'arrivée au lieu d'un bouton, et dont la première manche ATTEND.
 */
export function ouvrePremierCoup(): void {
  premierCoup = true;
  premierCoupDebut = performance.now();
  premierGesteMesure = false;
  appEl.classList.add("est-premier-coup");
  $("premierCoup").classList.remove("hidden");
  track("pcoup_vu", {});
  joueTemps(1);
}

/** Le premier geste du visiteur, mesuré UNE fois : c'est le chiffre de la carte. */
function mesurePremierGeste(quoi: PremierGeste): void {
  if (!premierCoup || premierGesteMesure) return;
  premierGesteMesure = true;
  track("pcoup_geste", { quoi, ms: Math.round(performance.now() - premierCoupDebut) });
  // Jouer, c'est commencer le tutoriel : l'entonnoir existant le lit là.
  if (quoi !== "menu") track("onb_start", { arrivee: true });
}

/** La barre d'arrivée s'efface : le tutoriel continue comme si on l'avait ouvert. */
function fermePremierCoup(): void {
  if (!premierCoup) return;
  premierCoup = false;
  appEl.classList.remove("est-premier-coup");
  $("premierCoup").classList.add("hidden");
}

/**
 * MENU : le site, d'un geste — et le visiteur reste un NOUVEAU VENU.
 *
 * ⚠️ PAS `finitOnboarding(true)`. PASSER marque `onboarded` : il dit « je
 * connais, épargne-moi le tutoriel ». Ici le visiteur n'a rien passé, il est
 * allé voir le site ; son premier JOUER lui devra encore les trois manches.
 */
export function quittePremierCoup(): void {
  mesurePremierGeste("menu");
  fermeTuto();
  renderHome();
  show("home");
}

$("btnPremierCoupMenu").addEventListener("click", () => {
  sfx.ui();
  quittePremierCoup();
});

/** Un temps est gagné : le retour s'affiche, le terrain se vide, puis on enchaîne. */
function reussitTemps(kind: "bien" | "piege", faire: () => void): void {
  if (!tuto) return;
  tuto.manche = null;
  tuto.suite = { a: performance.now() + TUTO_RESPIRE_MS, faire };
  hud.clearRound();
  poseRetourTuto(kind, kind === "piege" ? chTuto("tuto.slogan") : "");
  poseEchauffement(((tuto.temps + 1) as Temps));
}

/**
 * RATÉ (maquette 2.4) : une phrase, la consigne, ce qu'il fallait faire. Un
 * appui rejoue la MÊME manche. Rien ne tue — un tutoriel qui punit renvoie le
 * joueur au menu avec la même incompréhension.
 */
function rateTuto(pourquoi: "interdit" | "ailleurs" | "temps"): void {
  if (!tuto?.manche) return;
  const m = tuto.manche;
  tuto.rate = true;
  tuto.gel = performance.now();
  $("tutoRateEyebrow").textContent = `${chTuto("tuto.craque")} ${tuto.temps}`;
  $("tutoRateTitre").textContent = chTuto(
    pourquoi === "interdit" ? "tuto.titreInterdit" : pourquoi === "temps" ? "tuto.titreTemps" : "tuto.titreAilleurs",
  );
  $("tutoRateConsigne").textContent = composePhrase(m.round.phrase, m.round.text);
  $("tutoRateFallait").textContent = chTuto(m.cible === null ? "tuto.fallaitRien" : "tuto.fallaitBleu");
  $("tutoRate").classList.remove("hidden");
  track("onb_rate", { temps: tuto.temps, pourquoi });
}

export function rejoueTempsTuto(): void {
  if (!tuto?.rate) return;
  sfx.ui();
  joueTemps(tuto.temps);
}

$("tutoRate").addEventListener("pointerdown", (ev) => {
  ev.preventDefault();
  rejoueTempsTuto();
});

export function fermeTuto(): void {
  fermePremierCoup();
  tuto = null;
  $("tuto").classList.add("hidden");
  $("tutoRate").classList.add("hidden");
  hud.setRule(null);
  hud.setMeta("");
  hud.clearRound();
}

/** Après un temps réussi : le suivant, ou la fin du tutoriel. */
function apresTemps(): void {
  if (!tuto) return;
  if (tuto.temps < TEMPS_JOUES.length) joueTemps((tuto.temps + 1) as Temps);
  else finitOnboarding(false);
}

/**
 * Un clic pendant un temps.
 *
 * Temps d'obéissance (1 et 3) : seule la cible est juste. Temps 2 : la
 * consigne est un piège, donc TOUT clic est une faute — y compris celui
 * qu'elle demande.
 */
export function tutoClic(idx: number | null): void {
  if (!tuto?.manche || tuto.rate) return;
  const m = tuto.manche;
  const verdict = jugeClic(m, idx);
  mesurePremierGeste(verdict);
  if (m.cible !== null && verdict === "juste") {
    sfx.success(1);
    // Le premier coup est joué : la suite est le tutoriel ordinaire, avec son
    // chrono, son PASSER et son tableau de bord.
    fermePremierCoup();
    reussitTemps("bien", apresTemps);
    return;
  }
  sfx.fail();
  rateTuto(verdict === "interdit" ? "interdit" : m.cible === null ? "interdit" : "ailleurs");
}

/** Le temps s'écoule : il valide un piège, il fait rater l'obéissance. */
export function majTuto(now: number): void {
  if (!tuto) return;
  if (tuto.suite) {
    if (now >= tuto.suite.a) {
      const faire = tuto.suite.faire;
      tuto.suite = null;
      faire();
    }
    return;
  }
  if (!tuto.manche || tuto.rate) return;
  // LE PREMIER COUP attend : personne n'est accueilli par un cadre vidé.
  if (mancheAttend(premierCoup, tuto.temps)) return;
  if (now - tuto.debut < tuto.manche.round.durationMs) return;
  if (tuto.manche.cible !== null) {
    // La moitié des morts réelles sont des dépassements de temps : la première
    // rencontre avec l'horloge se fait ici, et elle la NOMME.
    sfx.fail();
    rateTuto("temps");
    return;
  }
  // Le son du piège DÉJOUÉ, pas celui d'une manche réussie.
  sfx.trapAvoided();
  reussitTemps("piege", apresTemps);
}

/**
 * Un joueur VRAIMENT neuf — jamais rencontré une seule règle.
 *
 * ⚠️ Deux conditions et non une. `onboarded` est absent des sauvegardes déjà
 * écrites, donc il vaut faux pour TOUT LE MONDE, y compris pour quelqu'un qui a
 * deux cents manches au compteur. Sans la seconde condition, le déploiement
 * renverrait tous les habitués au tutoriel.
 */
export function estNouveau(): boolean {
  const s = P.load();
  return !s.onboarded && Object.keys(s.encountered).length === 0;
}

/**
 * TOUTES LES PORTES DE JEU PASSENT PAR LA PREMIÈRE ARRIVÉE.
 *
 * Elle n'est PAS déclenchée à l'arrivée sur le site, et c'est délibéré : le
 * joueur doit avoir choisi de jouer. Un tutoriel imposé avant même qu'on ait vu
 * de quoi il s'agit, c'est reproduire la faute du bandeau de mesure — un objet
 * posé entre le visiteur et les portes, qui a coûté 76 % d'entrées.
 *
 * L'accueil vend, la première partie enseigne.
 */
export function ouvreOnboarding(): void {
  track("onb_start", {});
  joueTemps(1);
}

/**
 * Sortie — par PASSER (ou ÉCHAP), ou au terme du dernier temps.
 *
 * ⚠️ AU TERME, LA PARTIE DÉMARRE. Pas de menu, pas de brief à relire : le joueur
 * vient de jouer trois manches sous LE SANG, il sait ce qu'il fait. Le
 * battement de lecture du brief lui laisse quand même voir sa règle.
 */
export function finitOnboarding(passe: boolean): void {
  fermeTuto();
  P.mutate((st) => {
    st.onboarded = true;
  });
  track(passe ? "onb_skip" : "onb_done", {});
  const voulu = jeu.modeApresTuto;
  jeu.modeApresTuto = null;
  if (!passe) {
    // Les trois manches du tutoriel ÉTAIENT l'échauffement (maquette 2.6) :
    // on le dit, entre deux manches, puis la vraie partie.
    // `fermeTuto` a vidé le bandeau : sans la règle, l'annonce se peignait
    // sous un tiret orphelin (vu à 390 × 844).
    hud.setRule(regleTuto());
    montreAnnonce(() => suiteDuTutoriel(voulu));
    return;
  }
  if (voulu) {
    // Le joueur avait choisi une partie : on l'y conduit, par son brief.
    openBrief(voulu);
    return;
  }
  renderHome();
  show("home");
}

function suiteDuTutoriel(voulu: Mode | null): void {
  if (voulu) {
    openBrief(voulu);
    return;
  }
  /*
   * ⚠️ LA SUITE DU TUTORIEL EST LE NIVEAU 1-1, SOUS LE SANG.
   *
   * Elle ouvrait l'entraînement, dont le tirage sert en priorité une règle
   * piégeuse JAMAIS VUE : LE SANG venait d'être vue, donc elle était exclue,
   * et le joueur qui venait d'apprendre « pas de rouge » tombait sur LE
   * GAUCHER ou LA POINTE — les plus dures du catalogue — sans qu'on le lui
   * dise. Le commentaire disait l'inverse de ce que faisait le code.
   */
  jeu.niveauDemande = { chapitre: 0, ruleId: REGLE_TUTO, niveau: 1 };
  openBrief("training");
  startRun();
}

$("btnTutoPasser").addEventListener("pointerdown", (ev) => {
  ev.preventDefault();
  sfx.ui();
  finitOnboarding(true);
});
