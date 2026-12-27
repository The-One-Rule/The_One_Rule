/**
 * LE BRIEF : la règle et ses réglages, juste avant la partie. Tout lancement y passe.
 */
import {
  DAILY_ESSAIS,
  DAILY_LENGTH,
  fenetreAllure,
  GRACE_ROUNDS,
  PACE_CHOICES,
  PACE_DEFAULT,
  PACE_LABELS,
  windowMs,
} from "../engine/difficulty";
import type { OneRule } from "../engine/types";
import { ONE_RULES, withoutHold, withoutInk, withoutLetters } from "../engine/rules";
import { PALIER, PALIER_CAMELEON, PALIER_MAX } from "../engine/escalade";
import { ruleOfDay, trainingRule } from "../game/daily";
import * as PC from "../game/parcours";
import { estMaitrisee, resteAMaitriser } from "../game/maitrise";
import { TOUCH_ONLY } from "../appareil";
import * as P from "../game/progress";
import { Session } from "../game/session";
import type { Mode } from "../game/session";
import { fillOptions } from "../render/option";
import { lancementRefuse, vueDuJour } from "../render/jour";
import { montreToast } from "../render/micro";
import { briefDeRegle, nomAllure, nomDeRegle, t, tp } from "../i18n";
import { sfx } from "../audio";
import { jeu } from "./etat";
import { rafraichitJour } from "./jour";
import { backHome, show } from "./navigation";
import { startRun } from "./partie";
import { chargeRival } from "./rival";
import { $ } from "./socle";
import { estNouveau, ouvreOnboarding } from "./tutoriel";

/** Dernière règle servie à l'entraînement — pour ne pas la resservir aussitôt. */
let derniereEntrainement: string | null = null;

/**
 * Choix de l'allure, sur l'écran d'annonce et pour l'ENTRAÎNEMENT seulement.
 *
 * La courbe de difficulté suppose un joueur qui a automatisé la vérification
 * de sa règle unique ; un débutant ne l'a pas encore, et il meurt avant de
 * l'acquérir. L'entraînement est l'endroit prévu pour combler ce trou — et le
 * seul : le run du jour reste identique pour tout le monde.
 */
export function renderPace(): void {
  const box = $("briefPace");
  const hint = $("briefPaceHint");
  /*
   * Pas d'allure sur un DUEL, même s'il passe par le mode entraînement.
   *
   * Un duel se compare aux temps de passage d'un fantôme : élargir sa fenêtre
   * rendrait la comparaison fausse sans que personne ne le voie. Le lien de
   * défi n'aurait plus le même sens des deux côtés.
   */
  // Un niveau du parcours impose son allure : la montrer serait promettre un réglage.
  const isTraining = jeu.pendingMode === "training" && !jeu.challenge && !jeu.niveauEnCours;
  box.classList.toggle("hidden", !isTraining);
  hint.classList.toggle("hidden", !isTraining);
  if (!isTraining) return;

  const current = P.load().trainingPace;
  const opts = $("optPace");
  /*
   * Chaque allure porte SA fenêtre, plutôt qu'une ligne qui n'annonçait que
   * celle du choix courant. On compare les trois d'un coup d'œil, ce qui est
   * la seule question qu'on se pose ici : « combien de temps j'aurai ».
   *
   * Les allures sont rangées de la plus lente à la plus rapide — `PACE_CHOICES`
   * les donne dans l'autre sens, et une jauge qui descend de gauche à droite
   * se lit à l'envers.
   */
  const lentesDabord = [...PACE_CHOICES].sort((a, b) => b - a);
  fillOptions(
    opts,
    lentesDabord.map((v, i) => ({
      value: String(v),
      label: nomAllure(v, PACE_LABELS[v] ?? String(v)),
      hint: `${Math.round(fenetreAllure(windowMs(10), v))} MS`,
      level: i + 1,
      steps: lentesDabord.length,
      icon: "bars" as const,
      selected: v === current,
      aria: `${nomAllure(v, PACE_LABELS[v] ?? String(v))} — ${Math.round(fenetreAllure(windowMs(10), v))} ms`,
    })),
  );
  for (const btn of Array.from(opts.children)) {
    btn.addEventListener("click", () => {
      const v = Number((btn as HTMLElement).dataset.value);
      const avant = nomAllure(current, PACE_LABELS[current] ?? String(current));
      sfx.ui();
      P.mutate((st) => {
        st.trainingPace = v;
      });
      renderPace();
      if (v !== current) {
        montreToast(
          t("toastAllure"),
          `${avant} → ${nomAllure(v, PACE_LABELS[v] ?? String(v))}`,
        );
      }
    });
  }

  // La ligne ne porte plus le chiffre — il est sur chaque bouton. Elle dit ce
  // qu'aucune jauge ne peut dire : à quoi sert l'allure choisie, et laquelle
  // des trois compte pour le record.
  const ref = nomAllure(PACE_DEFAULT, PACE_LABELS[PACE_DEFAULT] ?? "NORMAL");
  hint.textContent =
    current === PACE_DEFAULT
      ? t("allureRef")
      : current > PACE_DEFAULT
        ? t("alluurePlus")(ref)
        : t("allureMoins")(ref);
}

/**
 * LE CAMÉLÉON — le réglage de LA PILE : les règles s'ajoutent, ou changent.
 *
 * Seulement sur le brief de LA PILE, et jamais sur un niveau du parcours. Le
 * choix est retenu (`pileCameleon`) et repeint le brief en entier : son nom,
 * sa phrase et sa ligne d'avertissement disent l'un ou l'autre.
 */
function renderPile(): void {
  const box = $("briefPile");
  const visible = jeu.pendingMode === "escalade" && !jeu.challenge && !jeu.niveauEnCours;
  box.classList.toggle("hidden", !visible);
  if (!visible) return;
  const cameleon = P.load().pileCameleon;
  const opts = $("optPile");
  fillOptions(opts, [
    // Des segments de barre (`compact`) : deux choix, aucun n'est « plus ».
    { value: "pile", label: t("pileAjoutent"), level: 1, steps: 2, icon: "bars", compact: true, selected: !cameleon, aria: t("pileAjoutent") },
    { value: "cameleon", label: t("pileChangent"), level: 2, steps: 2, icon: "bars", compact: true, selected: cameleon, aria: t("pileChangent") },
  ]);
  for (const btn of Array.from(opts.children)) {
    btn.addEventListener("click", () => {
      const voulu = (btn as HTMLElement).dataset.value === "cameleon";
      sfx.ui();
      if (voulu === P.load().pileCameleon) return;
      P.mutate((st) => {
        st.pileCameleon = voulu;
      });
      openBrief("escalade");
    });
  }
}

/**
 * N'a jamais terminé un run.
 *
 * `recent` reçoit le score de CHAQUE run achevé, quel qu'en soit le mode :
 * une liste vide veut donc dire « ce joueur n'a encore rien joué jusqu'au
 * bout ». C'est le signal le plus proche de ce qu'on veut savoir, et il ne
 * demande aucun champ de plus.
 */
const jamaisJoue = (): boolean => P.load().recent.length === 0;

/**
 * Une règle qui exige une touche maintenue est INJOUABLE sans clavier.
 *
 * LA MAIN GAUCHE demande de garder ESPACE enfoncée toute la partie. Sur un
 * téléphone, `startRun()` refuse donc de lancer — « APPUIE SUR ESPACE ET
 * GARDE-LA ENFONCÉE POUR LANCER » — devant un écran qui n'a pas de touche
 * ESPACE. Le run du jour tirant dans les douze règles, un jour sur douze
 * aucun joueur mobile ne pouvait jouer. Et la lever sans plus serait pire :
 * la règle ne juge que sur un relâchement d'ESPACE, donc elle serait
 * parfaitement inerte — un avantage gratuit et invisible, exactement ce que
 * le catalogue s'interdit.
 *
 * C'est la décision déjà prise deux fois ailleurs, pour le même motif : les
 * consignes clavier sortent du tirage tactile (`TOUCH_ONLY`), et LA MAIN
 * GAUCHE sort du pool multijoueur. Elle sort donc aussi du tirage solo quand
 * l'appareil ne peut pas la tenir.
 *
 * Le remplacement est DÉTERMINISTE — la règle suivante du catalogue qui n'a
 * pas de contrainte de maintien — pour que deux téléphones aient la même
 * règle le même jour, et donc des scores encore comparables entre eux.
 */
export const regleJouableIci = (rule: OneRule): OneRule => {
  // Au doigt, LA VOYELLE ne pourrait jamais piéger : voir `withoutLetters`.
  const sansMaintien = TOUCH_ONLY ? withoutLetters(withoutHold(rule)) : rule;
  // Et en mode daltonien, LE DALTONIEN sort aussi : elle ne serait pas
  // injouable mais INERTE, ce qui est pire — voir `withoutInk`.
  return P.load().daltonien ? withoutInk(sansMaintien) : sansMaintien;
};

/**
 * La même décision, en prédicat.
 *
 * L'escalade CHOISIT ses règles au lieu d'en remplacer une : elle a besoin de
 * savoir si une règle est jouable ici, pas par quoi la remplacer. Dérivé de
 * `regleJouableIci` plutôt que réécrit — deux listes d'exclusions finiraient
 * par diverger, et la divergence donnerait une règle injouable à quelqu'un.
 */
export const estJouableIci = (rule: OneRule): boolean => regleJouableIci(rule) === rule;

/**
 * La règle telle que le BANDEAU doit la montrer.
 *
 * Le nom composé tient — mesuré, 45 signes à quatre règles, et la hauteur du
 * bandeau ne bouge pas d'un pixel (56 px), donc le champ ne rétrécit pas.
 * L'explication, elle, ne tient pas : elle vit sur UNE ligne de hauteur fixe,
 * et quatre briefs bout à bout y sont tronqués au premier tiers du premier.
 *
 * On y met donc le brief de la DERNIÈRE règle acquise, préfixé de son nom. Les
 * précédentes ont été tenues huit manches au moins ; celle-ci est la seule
 * qu'on doive encore relire.
 */
export function regleAffichee(s: Session): OneRule {
  const nouvelle = s.derniereAjoutee;
  if (!nouvelle || s.pile.length < 2) return s.rule;
  return {
    ...s.rule,
    brief: `${nomDeRegle(nouvelle.id, nouvelle.name)} — ${briefDeRegle(nouvelle.id, nouvelle.brief)}`,
  };
}

/* ------------------------------------------------------------------ *
 * CHOISIR SA RÈGLE — entraînement uniquement
 *
 * La boucle que ça referme : on rencontre LE GAUCHER en multijoueur, on se
 * fait massacrer, la règle entre au carnet, on va la travailler seul, on
 * revient. L'entraînement cesse d'être un tutoriel pour devenir un outil.
 *
 * UNE SEULE GRILLE, pas un filtre PLUS une grille : le choix est unique, donc
 * le mécanisme doit l'être. Un sélecteur de source (« rencontrées » /
 * « maîtrisées ») posé à côté d'une grille de règles, ce sont deux façons de
 * répondre à la même question, et l'écran cesse de dire ce qu'il fait.
 *
 * Les règles jamais rencontrées restent VISIBLES et verrouillées. C'est ce qui
 * rend le compteur lisible plutôt que triste — un joueur du premier jour n'a
 * qu'une règle au carnet, et une grille à un seul bouton se lit comme une
 * fonctionnalité cassée, pas comme une progression. Le carnet fait déjà
 * exactement ça avec ses « — — — — » (décision n°7 : on ne brûle pas la
 * surprise du run du jour).
 * ------------------------------------------------------------------ */
function renderPick(): void {
  const s = P.load();
  const boite = $("briefPick");
  const grille = $("pickGrid");
  grille.innerHTML = "";

  /*
   * RIEN À CHOISIR ? PAS DE SÉLECTEUR.
   *
   * Un joueur qui n'a encore rencontré aucune règle voyait douze barres
   * censurées, un seul bouton actif, et une ligne qui lui disait d'aller
   * débloquer des règles ailleurs. Trois défauts d'un coup :
   *
   *   · un sélecteur à une seule option n'est pas un sélecteur — c'est
   *     exactement la « fonctionnalité cassée » que la grille visible était
   *     censée éviter, retournée contre elle-même ;
   *   · la ligne MENTAIT : c'est l'entraînement LUI-MÊME qui débloque une
   *     règle, en la jouant. L'envoyer ailleurs était faux, et faux au pire
   *     endroit — l'entraînement est le mode vers lequel on pousse les
   *     nouveaux (« COMMENCE ICI · TU NE PERDS RIEN ») ;
   *   · « 0 / 12 DÉCOUVERTES » comme toute première chose lue.
   *
   * Le seuil est UN : dès qu'une règle est au carnet, choisir « celle que je
   * viens de me prendre » est exactement la boucle qu'on cherche à créer.
   */
  /*
   * DEUX COMPTAGES, parce que ce sont DEUX QUESTIONS.
   *
   *   · `jouables` — « y a-t-il quelque chose à choisir ICI ? » Une règle
   *     rencontrée sur un PC puis descendue par le compte sur un téléphone
   *     (LA MAIN GAUCHE, qui demande de tenir ESPACE) n'y est pas jouable :
   *     compter les rencontrées rouvrirait la grille sur une seule barre
   *     censurée et un bouton, le défaut qu'on vient de corriger.
   *
   *   · `rencontrees` — « où j'en suis dans le catalogue ? » Celui-là ignore
   *     l'appareil, comme le carnet : une règle découverte l'est pour de bon.
   *
   * Les avoir confondus donnait une ligne absurde — « 3 DÉCOUVERTES ·
   * 3 MAÎTRISÉES » avec quatre règles au carnet, et à un cran de plus on
   * pouvait afficher PLUS de maîtrisées que de découvertes.
   */
  const jouables = ONE_RULES.filter((r) => !!s.encountered[r.id] && estJouableIci(r)).length;
  if (jouables === 0) {
    boite.classList.add("hidden");
    return;
  }
  const rencontrees = ONE_RULES.filter((r) => !!s.encountered[r.id]).length;

  const puce = (
    libelle: string,
    opts: { on: boolean; verrou?: boolean; maitrisee?: boolean; aria?: string; sur?: () => void },
  ): void => {
    const b = document.createElement("button");
    b.type = "button";
    b.className =
      "pick__chip" +
      (opts.on ? " is-on" : "") +
      (opts.verrou ? " is-locked" : "") +
      (opts.maitrisee ? " is-mastered" : "");
    b.textContent = libelle;
    b.disabled = !!opts.verrou;
    if (opts.aria) b.setAttribute("aria-label", opts.aria);
    b.setAttribute("aria-pressed", opts.on ? "true" : "false");
    if (opts.sur) b.addEventListener("click", opts.sur);
    grille.appendChild(b);
  };

  const choisit = (id: string | null): void => {
    sfx.ui();
    P.mutate((st) => {
      st.trainingRegle = id;
    });
    // Rouvrir le brief plutôt que repeindre à la main : c'est lui qui décide
    // du nom, du texte, de l'avertissement de touche maintenue et du bouton.
    openBrief("training");
  };

  puce(t("pickAleatoire"), {
    on: s.trainingRegle === null,
    sur: () => choisit(null),
  });

  let maitrisees = 0;
  for (const r of ONE_RULES) {
    const rec = s.encountered[r.id];
    const nom = nomDeRegle(r.id, r.name);
    const maitrisee = estMaitrisee(r, rec);
    if (maitrisee) maitrisees++;
    /*
     * Une règle rencontrée mais injouable ici — LA MAIN GAUCHE sur un
     * téléphone — reste VERROUILLÉE plutôt que d'être masquée : la faire
     * disparaître du compteur ferait croire à un carnet incomplet, et
     * l'afficher cliquable promettrait une partie qu'on ne peut pas jouer.
     */
    const dispo = !!rec && estJouableIci(r);
    puce(dispo ? nom : t("pickVerrouille"), {
      on: s.trainingRegle === r.id,
      verrou: !dispo,
      maitrisee,
      aria: dispo ? nom : undefined,
      sur: dispo ? () => choisit(r.id) : undefined,
    });
  }

  $("pickCount").textContent = t("pickCompte")(rencontrees, ONE_RULES.length, maitrisees);

  /*
   * L'aide dit ce qu'il RESTE à faire, pas ce qui est fait.
   *
   * « MAÎTRISÉE » se lit sur la puce ; ce qu'un joueur cherche à savoir, c'est
   * combien il lui manque. Et sur une règle qui piège, ce qui manque le plus
   * souvent n'est pas des manches — c'est le piège lui-même, qui est
   * précisément ce que l'entraînement doit apprendre.
   */
  const choisieMaintenant = s.trainingRegle
    ? ONE_RULES.find((r) => r.id === s.trainingRegle)
    : undefined;
  const aide = $("pickHint");
  if (!choisieMaintenant) {
    aide.textContent = t("pickAideAleatoire");
  } else if (estMaitrisee(choisieMaintenant, s.encountered[choisieMaintenant.id])) {
    aide.textContent = t("pickMaitrisee");
  } else {
    const reste = resteAMaitriser(choisieMaintenant, s.encountered[choisieMaintenant.id]);
    const bouts: string[] = [];
    if (reste.manches > 0) bouts.push(t("pickResteManches")(reste.manches));
    if (reste.piege) bouts.push(t("pickRestePiege"));
    // « MAÎTRISÉE : 6 MANCHES » se lisait comme un constat — le mot d'état en
    // tête d'une ligne qui énonce ce qui MANQUE. L'intitulé dit donc l'intention.
    aide.textContent = bouts.length
      ? t("pickPourMaitriser")(bouts.join(" · "))
      : t("pickAideChoisie")(nomDeRegle(choisieMaintenant.id, choisieMaintenant.name));
  }

  boite.classList.remove("hidden");
}

export function openBrief(mode: Mode): void {
  /*
   * ⚠️ LE TUTORIEL SE GARDE ICI, AU POINT DE PASSAGE COMMUN.
   *
   * Il n'était testé que sur JOUER : un nouveau venu qui cliquait RUN DU JOUR,
   * ESCALADE ou une carte SOLO entrait en vraie partie sans avoir appris le
   * piège — et brûlait un essai du jour à l'aveugle. La leçon est celle du
   * REJOUER muet : la prochaine porte oubliera de poser le garde-fou.
   */
  /*
   * ⚠️ UN DÉFI NE SURVIT PAS AU LANCEMENT D'AUTRE CHOSE. Un défi et un match
   * classé ont leur propre ouverture (`loadChallenge`, `openRanked`) et leur
   * revanche ne passe pas par ici : tout ce qui y passe est une partie à soi.
   * Resté armé, le lien d'un ami ouvert puis quitté faisait jouer le RUN DU
   * JOUR sur SA graine — un essai perdu, un score du jour faux.
   */
  jeu.challenge = null;
  jeu.ranked = null;
  if (estNouveau() && mode !== "ranked") {
    /*
     * ⚠️ LE TUTORIEL EST LA PREMIÈRE PARTIE, PAS UNE PORTE.
     *
     * Directive de Pierre (30/09). Il se joue une fois, au premier lancement,
     * puis on REPART vers ce que le joueur avait choisi — run du jour, pile,
     * libre ou niveau — au lieu de le détourner vers le niveau 1-1. PASSER y
     * mène aussi : sauter le tutoriel ne doit jamais coûter la partie voulue.
     */
    jeu.modeApresTuto = mode;
    jeu.niveauDemande = null;
    ouvreOnboarding();
    return;
  }
  rafraichitJour();
  const s = P.load();
  jeu.pendingMode = mode;
  /*
   * ⚠️ LE NIVEAU SE CONSOMME ICI, ET NULLE PART AILLEURS.
   *
   * `openBrief` est le passage obligé de tout lancement solo. Y consommer
   * l'armement garantit deux choses d'un coup : un run lancé depuis le
   * parcours porte son niveau, et TOUT autre run — entraînement libre, run du
   * jour, pile, défi — repart forcément à `null`.
   */
  jeu.niveauEnCours = mode === "training" ? jeu.niveauDemande : null;
  jeu.niveauDemande = null;

  const regleNiveau = jeu.niveauEnCours ? ONE_RULES.find((r) => r.id === jeu.niveauEnCours!.ruleId) : undefined;
  if (regleNiveau) {
    jeu.pendingRule = regleNiveau;
  } else if (mode === "daily") {
    jeu.pendingRule = regleJouableIci(ruleOfDay(jeu.day));
  } else if (mode === "escalade") {
    /*
     * Le brief n'annonce que la PREMIÈRE règle.
     *
     * Montrer la pile entière retirerait tout l'intérêt : le mode vit de
     * l'arrivée d'une contrainte de plus quand on croyait avoir compris. Et
     * c'est la même raison qui fait que le carnet « n'explique que les règles
     * rencontrées » — on ne brûle pas la surprise.
     *
     * La règle affichée ici n'est pas tirée : `startRun` retire la pile depuis
     * la graine du run, qui n'existe pas encore. On montre donc l'engagement
     * du mode, pas son contenu.
     */
    jeu.pendingRule = ONE_RULES.find(estJouableIci) ?? ONE_RULES[0]!;
  } else {
    /*
     * LE CHOIX DU JOUEUR D'ABORD, le tirage ensuite.
     *
     * Trois garde-fous avant de l'honorer, et chacun a sa raison : la règle
     * doit exister (une sauvegarde peut nommer une règle retirée du
     * catalogue), avoir été RENCONTRÉE (sinon le verrouillage ne verrouille
     * rien, et il est toute la valeur du dispositif), et être jouable ici —
     * LA MAIN GAUCHE demande de tenir ESPACE, ce qu'un téléphone ne peut pas.
     * Un choix invalide ne bloque personne : on retombe sur le tirage.
     */
    const choisie = s.trainingRegle
      ? ONE_RULES.find(
          (r) =>
            r.id === s.trainingRegle && !!s.encountered[r.id] && estJouableIci(r),
        )
      : undefined;
    jeu.pendingRule =
      choisie ??
      trainingRule({
        duJour: ruleOfDay(jeu.day).id,
        connues: new Set(Object.keys(s.encountered)),
        derniere: derniereEntrainement,
        sansMaintien: TOUCH_ONLY,
        rng: Math.random,
        // ⚠️ LE CATALOGUE JOUABLE ICI, pas le catalogue entier : le tirage ne
        // connaissait que le maintien, et servait LA VOYELLE au doigt (inerte)
        // et LE DALTONIEN en mode motifs. Vu en jouant au téléphone.
      }, ONE_RULES.filter(estJouableIci));
    derniereEntrainement = jeu.pendingRule.id;
  }

  $("briefMeme").classList.toggle("hidden", mode !== "daily");
  $("briefMeme").textContent = t("briefMeme")(TOUCH_ONLY);
  $("briefEyebrow").textContent =
    mode === "daily" ? t("modeDaily")(jeu.day) : mode === "escalade" ? t("modeEscalade") : t("modeTraining");
  const cameleon = mode === "escalade" && P.load().pileCameleon;
  $("briefName").textContent =
    mode === "escalade"
      ? cameleon ? t("briefCameleonNom") : t("briefUneDePlus")
      : nomDeRegle(jeu.pendingRule.id, jeu.pendingRule.name);
  $("briefText").textContent =
    mode === "escalade"
      ? cameleon ? t("briefCameleon")(PALIER_CAMELEON) : t("briefEscalade")(PALIER)
      : briefDeRegle(jeu.pendingRule.id, jeu.pendingRule.brief);
  renderPile();

  // La grille ne vit QUE sur l'entraînement : le run du jour et l'escalade
  // n'offrent aucun choix de règle, et en montrer un là serait un mensonge.
  // Un niveau du parcours non plus : sa règle EST le chapitre.
  if (mode === "daily") chargeRival();
  if (mode === "training" && !jeu.niveauEnCours) renderPick();
  else $("briefPick").classList.add("hidden");
  if (jeu.niveauEnCours) {
    const d = PC.niveauN(jeu.niveauEnCours.niveau)!;
    $("briefEyebrow").textContent =
      `${tp().briefEyebrow(jeu.niveauEnCours.chapitre + 1, d.n)} — ${tp().niveau[d.id]}`;
  }

  /*
   * LES TROIS CHIFFRES DU RUN DU JOUR.
   *
   * Ils REMPLACENT la ligne « 40 manches » plutot que de s'y ajouter : le
   * brief est une annonce, pas un tableau de bord.
   *
   * ⚠️ ECHAUFFEMENT est celui qui manquait. Mesure : 76 morts a la manche 3
   * sur 572 runs, plus du double de n'importe quelle autre manche — pendant
   * trois manches on APPREND au joueur que se tromper ne coute rien, puis le
   * message disparait en silence et la manche suivante tue. Le dire avant vaut
   * mieux que le decouvrir en mourant.
   */
  const stats = $("briefStats");
  stats.classList.toggle("hidden", mode !== "daily");
  if (mode === "daily") {
    stats.innerHTML = "";
    const vj = vueDuJour(s, jeu.day);
    for (const [val, lab] of [
      [String(DAILY_LENGTH), t("briefLongueur")],
      [`${vj.restants} / ${DAILY_ESSAIS}`, t("briefEssais")],
      [String(GRACE_ROUNDS), t("briefEchauffement")],
    ] as const) {
      const cel = document.createElement("div");
      cel.className = "briefstats__cel";
      cel.innerHTML = `<b class="briefstats__val"></b><span class="briefstats__lab"></span>`;
      cel.querySelector<HTMLElement>(".briefstats__val")!.textContent = val;
      cel.querySelector<HTMLElement>(".briefstats__lab")!.textContent = lab;
      stats.appendChild(cel);
    }
  }

  const warn = $("briefWarn");
  const hold = mode !== "escalade" && jeu.pendingRule.watchRelease === " ";
  const lines: string[] = [];
  if (jeu.niveauEnCours) {
    const d = PC.niveauN(jeu.niveauEnCours.niveau)!;
    lines.push(tp().briefObjectif(d.manches, PC.VIES_NIVEAU));
    if (d.annonce !== "jamais") lines.push(tp().briefPiegeAnnonce);
  }
  if (mode === "escalade") {
    lines.push(cameleon ? t("briefCameleonLignes")(PALIER_MAX) : t("briefEscaladeLignes")(PALIER_MAX));
  }
  if (hold) lines.push(t("briefTiens"));
  warn.textContent = lines.join(" · ");
  warn.classList.toggle("hidden", lines.length === 0);

  /*
   * Un nouveau venu qui choisit le run du jour le perd en quinze secondes.
   *
   * Constaté sur un vrai testeur : il a cliqué RUN DU JOUR en arrivant, n'a
   * rien lu, et a brûlé son unique essai avant d'avoir compris la mécanique.
   * L'avertissement existait DÉJÀ sur cet écran — il ne l'a pas lu. En ajouter
   * un deuxième ne répare rien : un texte qu'on ne lit pas ne devient pas
   * lisible parce qu'on le répète.
   *
   * On ne bloque donc pas, on OFFRE l'autre chemin au moment exact du choix,
   * et on met l'enjeu sur le bouton lui-même plutôt que dans une ligne au
   * -dessus. Pour tous les autres, l'écran ne change pas d'un pixel.
   */
  const neuf = mode === "daily" && jamaisJoue();
  const btnTry = $<HTMLButtonElement>("btnBriefTraining");
  btnTry.classList.toggle("hidden", !neuf);
  $("btnGo").textContent = hold
    ? t("goMaintiens")
    : neuf
      ? t("goUnSeulEssai")
      : t("goCommencer");
  $("btnGo").classList.toggle("btn--primary", !neuf);
  btnTry.classList.toggle("btn--primary", neuf);

  /*
   * LA JOURNÉE CLOSE VERROUILLE AUSSI LE BRIEF.
   *
   * `vueDuJour().verrouille` était appliqué sur `#btnDaily` (l'écran SOLO) et
   * sur `#btnAgain` (l'écran de fin), mais PAS ici — or `navDaily` ouvre ce
   * brief directement, sans passer par l'un ni l'autre. Le quatrième essai
   * partait donc par la barre du bas, avec « 0 / 3 ESSAIS » affiché juste
   * au-dessus d'un COMMENCER parfaitement actif.
   *
   * Mesuré en jouant les trois essais : le brief s'ouvrait, le bouton lançait,
   * la manche démarrait.
   *
   * C'est la même faute que le REJOUER muet, à l'envers : là un bouton
   * promettait ce que la fonction refusait, ici il autorise ce que la règle
   * interdit. Le garde-fou appartient au point de passage COMMUN — le brief —
   * et non à chacune des portes qui y mènent, dont la prochaine oubliera de le
   * poser.
   */
  const closeJour = lancementRefuse({ mode, defi: !!jeu.challenge, classe: !!jeu.ranked, vue: vueDuJour(s, jeu.day) });
  const go = $<HTMLButtonElement>("btnGo");
  go.disabled = closeJour;
  if (closeJour) go.textContent = t("goReviensDemain");

  renderPace();
  show("brief");
}
$("btnGo").addEventListener("click", () => startRun());
$("btnBriefTraining").addEventListener("click", () => {
  sfx.ui();
  openBrief("training");
});
$("btnBack").addEventListener("click", () => backHome());
