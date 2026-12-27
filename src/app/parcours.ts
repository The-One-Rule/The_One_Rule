/**
 * LE PARCOURS à l'écran : les chapitres, les niveaux, et l'écran de niveau réussi.
 */
import type { OneRule } from "../engine/types";
import { ONE_RULES } from "../engine/rules";
import * as PC from "../game/parcours";
import type { Position } from "../game/parcours";
import { TOUCH_ONLY } from "../appareil";
import * as P from "../game/progress";
import { Session } from "../game/session";
import { montreToast } from "../render/micro";
import * as REC from "../game/recompenses";
import { briefDeRegle, CHAINES, langue, nomDeRegle, t, tp, traduisMotif } from "../i18n";
import { musicApi, sfx } from "../audio";
import { track } from "../analytics";
import { peintAccJour } from "./accueil";
import { estJouableIci, openBrief } from "./brief";
import { carteVignette } from "./cartes";
import { jeu } from "./etat";
import { backHome, show } from "./navigation";
import { inviteSiPremiere } from "./relance";
import { $, hud } from "./socle";
import { estNouveau, ouvreOnboarding } from "./tutoriel";

/* ------------------------------------------------------------------ *
 * LE PARCOURS À L'ÉCRAN
 *
 * L'accueil d'un joueur qui a commencé : ce qui vient ensuite en grand, la
 * carte des chapitres, puis les autres modes. La logique vit dans
 * `game/parcours.ts`, pure et testée ; ici on ne fait que peindre et lancer.
 * ------------------------------------------------------------------ */

/**
 * Un chapitre se joue-t-il sur CET appareil ?
 *
 * La même décision que le tirage solo (`estJouableIci`), plus LA VOYELLE au
 * doigt : elle ne piège que sur des consignes clavier, que le pool tactile
 * n'a pas — elle y serait INERTE, un chapitre gagné sans rien faire (n°1).
 */
export function chapitreJouable(id: string): boolean {
  const r = ONE_RULES.find((x) => x.id === id);
  if (!r || !estJouableIci(r)) return false;
  return !(TOUCH_ONLY && id === "voyelle");
}

/**
 * Les règles déjà au carnet : leur chapitre est ouvert d'office (voir
 * `chapitreOuvert`). C'est ce qui rattrape un ancien joueur.
 */
export function reglesConnues(): ReadonlySet<string> {
  return new Set(Object.keys(P.load().encountered));
}

/** Les étoiles du carnet, sous la forme qu'attend `game/parcours.ts`. */
export function etoilesDuCarnet(s: P.Save): PC.Etoiles {
  const e: PC.Etoiles = {};
  for (const [id, rec] of Object.entries(s.encountered)) if (rec.etoiles) e[id] = rec.etoiles;
  return e;
}

export const nomDeRegleId = (id: string): string => {
  const r = ONE_RULES.find((x) => x.id === id);
  return r ? nomDeRegle(r.id, r.name) : id;
};

const chapitresJouables = (): readonly string[] => PC.CHAPITRES.filter(chapitreJouable);

/** Combien de chapitres ont leur boss battu. */
function chapitresBoucles(s: P.Save): number {
  const e = etoilesDuCarnet(s);
  return PC.CHAPITRES.filter((id) => PC.chapitreFini(e, id)).length;
}

/**
 * LES MODES S'OUVRENT EN JOUANT.
 *
 * Un nouveau venu avait cinq portes et aucune idée de laquelle prendre ; le
 * run du jour, le seul irréversible, lui coûtait un essai à l'aveugle. Chaque
 * mode attend désormais un chapitre bouclé. Le MULTI, lui, reste ouvert : on
 * y arrive avec des amis qui expliquent, et un lien d'invitation ne doit
 * jamais buter sur un verrou.
 *
 * ⚠️ Un joueur d'AVANT le parcours (`veteran`) garde tout ouvert : lui retirer
 * le run du jour qu'il jouait hier serait une régression, pas un onboarding.
 */
const VERROU_MODES = { jour: 1, libre: 1, escalade: 3 } as const;
const DECOUVERTE_LIBRE = true;

export function modeOuvert(quoi: keyof typeof VERROU_MODES, s: P.Save = P.load()): boolean {
  /*
   * ⚠️ TOUT EST OUVERT DÈS L'ARRIVÉE — directive de Pierre (30/09) : le
   * tutoriel et le parcours ne sont plus la condition pour débloquer le jeu.
   * Ce qui suit est gardé pour le jour où l'on voudrait des verrous de
   * nouveau ; `DECOUVERTE_LIBRE` le court-circuite.
   */
  if (DECOUVERTE_LIBRE) return true;
  if (s.veteran || chapitresBoucles(s) >= VERROU_MODES[quoi]) return true;
  /*
   * ⚠️ « Après le chapitre N » = le chapitre N+1 est OUVERT — et un chapitre
   * s'ouvre aussi quand sa règle est déjà au carnet (`chapitreOuvert`).
   * Sans ça, un ancien joueur aux seize règles rencontrées voyait RUN DU
   * JOUR et LIBRE verrouillés « après le chapitre 1 » (relevé à l'écran).
   */
  const ouverts = PC.chapitresOuverts(
    etoilesDuCarnet(s),
    chapitreJouable,
    PC.CHAPITRES,
    new Set(Object.keys(s.encountered)),
  );
  return ouverts > VERROU_MODES[quoi];
}

export function renderParcours(): void {
  const s = P.load();
  peintAccJour(s);
  const e = etoilesDuCarnet(s);
  const jouables = chapitresJouables();
  /*
   * LES CHIFFRES QU'ON ACCUMULE — et seulement ceux qui valent quelque chose.
   * Rapporté par Pierre : « il y a trop de choses à l'écran d'accueil, tout
   * semble important ». Trois pastilles à zéro sont trois choses de plus à
   * lire pour rien : une pastille nulle se TAIT, et paraît quand elle compte.
   */
  const pastille = (id: string, v: number): void => {
    $(id).textContent = String(v);
    $(id).parentElement!.classList.toggle("hidden", v <= 0);
  };
  pastille("pstatEtoiles", PC.totalEtoiles(e, jouables));
  pastille("pstatPieces", s.coins);
  pastille("pstatSerie", P.serieVivante(s, jeu.day));

  const prochain = PC.prochainNiveau(e, chapitreJouable, PC.CHAPITRES, reglesConnues());
  const ch =
    jeu.chapitreVu !== null && PC.chapitreOuvert(e, jeu.chapitreVu, chapitreJouable, PC.CHAPITRES, reglesConnues()) && chapitreJouable(PC.CHAPITRES[jeu.chapitreVu]!)
      ? jeu.chapitreVu
      : (prochain?.chapitre ?? 0);
  const id = PC.CHAPITRES[ch]!;
  const dansCeChapitre =
    prochain && prochain.chapitre === ch
      ? prochain.niveau
      : (PC.NIVEAUX.find((d) => PC.etoilesDe(e, id, d.n) < PC.ETOILES_MAX)?.n ?? 1);
  const d = PC.niveauN(dansCeChapitre)!;

  $("heroCarte").innerHTML = carteVignette(id);
  $("heroEyebrow").textContent = tp().eyebrowHero(ch + 1, d.n, tp().niveau[d.id]);
  $("heroNom").textContent = nomDeRegleId(id);
  // La règle se lit ici seulement si le joueur l'a déjà rencontrée (n°7) ;
  // sinon on dit ce que le niveau apporte — le brief la révélera.
  const rule = ONE_RULES.find((r) => r.id === id)!;
  $("heroBrief").textContent = s.encountered[id]
    ? briefDeRegle(rule.id, rule.brief)
    : tp().apport[d.id];

  // La piste : cinq niveaux, leurs étoiles, lequel est le prochain.
  const piste = $("heroPiste");
  piste.innerHTML = "";
  for (const def of PC.NIVEAUX) {
    const et = PC.etoilesDe(e, id, def.n);
    const ouvert = PC.niveauOuvert(e, ch, def.n, chapitreJouable, PC.CHAPITRES, reglesConnues());
    const li = document.createElement("li");
    const b = document.createElement("button");
    b.type = "button";
    b.className =
      "piste__pas" +
      (et > 0 ? " is-fait" : "") +
      (def.n === dansCeChapitre ? " is-courant" : "") +
      (!ouvert ? " is-verrou" : "") +
      (def.n === PC.NIVEAU_BOSS ? " is-boss" : "");
    b.disabled = !ouvert;
    b.setAttribute("aria-label", `${tp().niveau[def.id]} · ${et}/3`);
    b.innerHTML = `<b class="piste__n"></b><span class="piste__etoiles"></span>`;
    b.querySelector<HTMLElement>(".piste__n")!.textContent = def.n === PC.NIVEAU_BOSS ? "♛" : String(def.n);
    b.querySelector<HTMLElement>(".piste__etoiles")!.textContent = "★".repeat(et) + "☆".repeat(PC.ETOILES_MAX - et);
    b.addEventListener("click", () => {
      sfx.ui();
      lanceNiveau({ chapitre: ch, ruleId: id, niveau: def.n });
    });
    li.appendChild(b);
    piste.appendChild(li);
  }

  const go = $<HTMLButtonElement>("btnHeroJouer");
  if (!prochain && jeu.chapitreVu === null) {
    $("heroEyebrow").textContent = tp().parfait;
    $("heroBrief").textContent = tp().parfaitNote;
  }
  go.textContent = tp().jouerNiveau(ch + 1, d.n);
  go.onclick = () => {
    sfx.ui();
    lanceNiveau({ chapitre: ch, ruleId: id, niveau: d.n });
  };

  /*
   * LES MODES SE DÉCOUVRENT, ILS NE S'AFFICHENT PAS VERROUILLÉS.
   *
   * Rapporté par Pierre : « tout semble important — un nouveau joueur doit
   * savoir : ah, il y a un parcours, ah, des cartes, une boutique, des potes ».
   * Quatre tuiles de couleur au même poids que le niveau à jouer, dont trois
   * cadenassées, disaient tout d'un coup à quelqu'un qui n'a pas fini son
   * premier chapitre. Un mode fermé n'apparaît donc PAS ; il paraît le jour
   * où il s'ouvre, marqué NOUVEAU jusqu'au premier appui. Le bloc entier se
   * tait tant qu'aucun ne l'est — le multi est dans la barre du bas.
   */
  const modes: [string, string, keyof typeof VERROU_MODES][] = [
    ["profJour", "jour", "jour"],
    ["profLibre", "libre", "libre"],
    ["profEscalade", "escalade", "escalade"],
  ];
  if (s.modesVus === undefined) {
    // Premier passage depuis ce correctif : ce qui est déjà ouvert est déjà vu.
    const deja = modes.filter(([, , q]) => modeOuvert(q, s)).map(([, m]) => m);
    P.mutate((st) => {
      st.modesVus = deja;
    });
    s.modesVus = deja;
  }
  let ouverts = 0;
  for (const [btn, m, q] of modes) {
    const ouvert = modeOuvert(q, s);
    if (ouvert) ouverts++;
    $(btn).classList.toggle("hidden", !ouvert);
    $(btn).classList.remove("is-verrou");
    const neuf = ouvert && !s.modesVus.includes(m);
    $(btn).classList.toggle("is-neuf", neuf);
    $(btn).dataset.neuf = neuf ? tp().nouveau : "";
  }
  $("profJourNote").textContent = CHAINES[langue()]["prof.jourNote"] ?? "";
  $("profLibreNote").textContent = CHAINES[langue()]["prof.libreNote"] ?? "";
  $("profEscaladeNote").textContent = CHAINES[langue()]["prof.escaladeNote"] ?? "";
  $("profondeur").classList.toggle("hidden", ouverts === 0);
  $("modesTitre").classList.toggle("hidden", ouverts === 0);
  $("modesTitre").textContent = tp().modesTitre;

  /*
   * Le chemin : un chapitre par ligne — jusqu'au PROCHAIN seulement.
   *
   * Il déroulait les seize chapitres, soit 1 524 px au téléphone dont douze
   * lignes de « ??? 🔒 » : un mur de cadenas sous le niveau à jouer. On montre
   * ce qui est ouvert, le prochain chapitre fermé (le suivant se VOIT, c'est
   * ce qui fait envie), et une ligne qui compte le reste.
   */
  const chemin = $("chemin");
  chemin.innerHTML = "";
  const ouvertsChemin = PC.CHAPITRES.map(
    (cid, i) => chapitreJouable(cid) && PC.chapitreOuvert(e, i, chapitreJouable, PC.CHAPITRES, reglesConnues()),
  );
  const dernierOuvert = ouvertsChemin.lastIndexOf(true);
  let reste = 0;
  PC.CHAPITRES.forEach((cid, i) => {
    if (i > Math.max(dernierOuvert, ch) + 1) {
      if (chapitreJouable(cid)) reste++;
      return;
    }
    const jouable = chapitreJouable(cid);
    const ouvert = ouvertsChemin[i]!;
    const fini = PC.chapitreFini(e, cid);
    const et = PC.etoilesChapitre(e, cid);
    const li = document.createElement("li");
    li.className =
      "chap" +
      (fini ? " is-fini" : "") +
      (i === ch ? " is-vu" : "") +
      (!ouvert ? " is-verrou" : "") +
      (!jouable ? " is-hors" : "");
    const b = document.createElement("button");
    b.type = "button";
    b.className = "chap__btn";
    b.disabled = !ouvert;
    b.innerHTML =
      `<span class="chap__img"></span>` +
      `<span class="chap__txt"><span class="chap__num"></span><b class="chap__nom"></b></span>` +
      `<span class="chap__etoiles"></span>`;
    // ⚠️ Une carte verrouillée ne laisse RIEN fuiter : ni image, ni nom (n°7).
    b.querySelector<HTMLElement>(".chap__img")!.innerHTML = ouvert ? carteVignette(cid) : "";
    b.querySelector<HTMLElement>(".chap__num")!.textContent = tp().chapitre(i + 1);
    b.querySelector<HTMLElement>(".chap__nom")!.textContent = !jouable
      ? tp().horsAppareil
      : ouvert || fini
        ? nomDeRegleId(cid)
        : tp().inconnue;
    b.querySelector<HTMLElement>(".chap__etoiles")!.textContent = ouvert ? `★ ${tp().etoilesSur(et, 15)}` : "🔒";
    b.addEventListener("click", () => {
      sfx.ui();
      jeu.chapitreVu = i;
      renderParcours();
      $("hero").scrollIntoView({ behavior: "smooth", block: "start" });
    });
    li.appendChild(b);
    chemin.appendChild(li);
  });
  if (reste > 0) {
    const li = document.createElement("li");
    li.className = "chap chap--reste";
    li.textContent = tp().chapitresRestants(reste);
    chemin.appendChild(li);
  }
}

/**
 * Lance un niveau du parcours.
 *
 * Par le brief, comme tout le reste : c'est lui qui montre la règle en grand
 * et qui porte le battement de lecture. `niveauDemande` est consommé par
 * `openBrief`, donc aucun autre lancement ne peut hériter du niveau.
 */
export function lanceNiveau(pos: Position): void {
  if (estNouveau()) {
    ouvreOnboarding();
    return;
  }
  if (!PC.niveauOuvert(etoilesDuCarnet(P.load()), pos.chapitre, pos.niveau, chapitreJouable, PC.CHAPITRES, reglesConnues())) return;
  jeu.niveauDemande = pos;
  openBrief("training");
}

/** Le niveau qui suit `pos` quand il vient d'être réussi, ou `null`. */
function niveauSuivant(pos: Position): Position | null {
  if (pos.niveau < PC.NIVEAU_BOSS) return { ...pos, niveau: pos.niveau + 1 };
  return PC.prochainNiveau(etoilesDuCarnet(P.load()), chapitreJouable, PC.CHAPITRES, reglesConnues());
}

/** Les sons de l'écran de fin, annulés si l'on quitte avant qu'ils sonnent. */
export let sonsNiveau: ReturnType<typeof setTimeout>[] = [];

export function finNiveau(
  pos: Position,
  gain: PC.Gain,
  end: NonNullable<Session["end"]>,
  rule: OneRule,
  carteNeuve: boolean,
  piecesQuetes: number,
  combo = 0,
): void {
  hud.hideStamp();
  hud.setRule(null);
  hud.setVies(null);
  musicApi.stop();
  for (const t0 of sonsNiveau) clearTimeout(t0);
  sonsNiveau = [];

  const d = PC.niveauN(pos.niveau)!;
  const reussi = gain.etoiles > 0;
  const T = tp();
  $("niveauEyebrow").textContent = `${T.chapitre(pos.chapitre + 1)} · ${T.niveau[d.id]}`;
  $("niveauTitre").textContent = reussi ? T.reussi : T.rate;
  $("niveau").classList.toggle("is-rate", !reussi);
  $("niveau").classList.toggle("is-reussi", reussi);

  // Les étoiles s'allument l'une après l'autre, chacune avec sa note.
  const etoiles = $("niveauEtoiles");
  etoiles.setAttribute("aria-label", `${gain.etoiles} / ${PC.ETOILES_MAX}`);
  etoiles.classList.remove("joue");
  Array.from(etoiles.children).forEach((el, k) => {
    el.classList.toggle("is-on", k < gain.etoiles);
    (el as HTMLElement).style.setProperty("--k", String(k));
  });
  void etoiles.offsetWidth;
  etoiles.classList.add("joue");
  for (let k = 0; k < gain.etoiles; k++) {
    sonsNiveau.push(setTimeout(() => sfx.success(k + 2), 420 + k * 330));
  }

  $("niveauNote").textContent = reussi ? T.reussiNote(end.vies) : T.rateNote(end.score, d.manches);
  $("niveauMotif").textContent = reussi ? "" : traduisMotif(end.reason);
  $("niveauManches").textContent = `${end.score}/${d.manches}`;
  $("niveauPieges").textContent = String(end.trapsSurvived);
  const pieces = gain.pieces + piecesQuetes;
  const mult = REC.multiplicateurCombo(combo);
  $("niveauPieces").textContent =
    mult > 1 && gain.pieces > 0 ? `${T.nouvellesPieces(pieces)} · ${t("comboPieces")(mult)}` : T.nouvellesPieces(pieces);
  $("niveauPieces").parentElement!.classList.toggle("is-vide", pieces === 0);

  /*
   * La révélation : chapitre bouclé d'abord, sinon carte GAGNÉE.
   *
   * ⚠️ « Gagnée » = le niveau 1 de son chapitre réussi pour la première fois,
   * et non « entrée au carnet » : un premier essai raté l'y inscrit déjà, et la
   * carte aurait alors été révélée sur un échec — puis plus jamais.
   */
  const revele = $("niveauRevele");
  const carteGagnee = carteNeuve || (gain.premiereFois && pos.niveau === 1);
  const montreRevele = gain.chapitreBoucle || (reussi && carteGagnee);
  revele.classList.toggle("hidden", !montreRevele);
  if (montreRevele) {
    $("niveauReveleCarte").innerHTML = carteVignette(rule.id);
    $("niveauReveleTitre").textContent = gain.chapitreBoucle ? T.chapitreBoucle : T.carteGagnee;
    $("niveauReveleNote").textContent = gain.chapitreBoucle
      ? T.chapitreBoucleNote(nomDeRegle(rule.id, rule.name))
      : T.carteGagneeNote;
    revele.classList.toggle("is-maitrise", gain.chapitreBoucle);
    revele.classList.remove("joue");
    void revele.offsetWidth;
    revele.classList.add("joue");
    sonsNiveau.push(setTimeout(() => sfx.win(), 420 + gain.etoiles * 330 + 200));
  }

  // UNE suite évidente : le niveau d'après, ou réessayer.
  const suite = reussi ? niveauSuivant(pos) : pos;
  const btn = $<HTMLButtonElement>("btnNiveauSuite");
  btn.textContent = !reussi
    ? T.reessayer
    : suite && suite.chapitre !== pos.chapitre
      ? T.chapitreSuivant
      : suite
        ? T.suivant(suite.chapitre + 1, suite.niveau)
        : T.retourParcours;
  btn.onclick = () => {
    sfx.ui();
    if (!suite) {
      backHome();
      return;
    }
    jeu.chapitreVu = null;
    lanceNiveau(suite);
  };
  track("niveau_fin", {
    rule: rule.id,
    chapitre: pos.chapitre + 1,
    niveau: pos.niveau,
    etoiles: gain.etoiles,
    manches: end.score,
    vies: end.vies,
  });
  if (reussi) sfx.win();
  show("niveau");
  btn.focus({ preventScroll: true });
  inviteSiPremiere(end.score);
}

$("btnNiveauParcours").addEventListener("click", () => {
  sfx.ui();
  jeu.chapitreVu = null;
  backHome();
});

/**
 * JOUER, où qu'il soit : le tutoriel pour un nouveau venu, sinon le PROCHAIN
 * NIVEAU du parcours. Plus d'entraînement sans fin et sans but par défaut —
 * c'était 538 runs sur 572, et le mode qui ne menait nulle part.
 */
export function joueLaSuite(): void {
  if (estNouveau()) {
    ouvreOnboarding();
    return;
  }
  const pos = PC.prochainNiveau(etoilesDuCarnet(P.load()), chapitreJouable, PC.CHAPITRES, reglesConnues());
  if (pos) {
    jeu.chapitreVu = null;
    lanceNiveau(pos);
    return;
  }
  // Parcours parfait : l'entraînement libre reprend son rôle.
  openBrief("training");
}

/**
 * Un mode encore fermé le DIT, avec ce qui l'ouvre — et renvoie au parcours.
 * Un bouton qui ne répond pas se lit comme une panne ; un verrou qui explique
 * se lit comme un objectif.
 */
export function refuseSiFerme(quoi: keyof typeof VERROU_MODES): boolean {
  if (modeOuvert(quoi)) {
    // Le premier appui éteint « NOUVEAU » : le mode est désormais connu.
    P.mutate((st) => {
      if (st.modesVus && !st.modesVus.includes(quoi)) st.modesVus.push(quoi);
    });
    return false;
  }
  sfx.fail();
  montreToast(tp().verrouMode(VERROU_MODES[quoi]), tp().verrouChapitre(VERROU_MODES[quoi]), 2200);
  return true;
}
