import { DAILY_LENGTH, GRACE_ROUNDS, isTierBoundary, pardonnable, tierOf } from "../engine/difficulty";
import { leverAttendu } from "../engine/resolve";
import { INSTRUCTIONS_SOLO, TOUCH_INSTRUCTIONS_SOLO } from "../engine/instructions";
import { buildRound } from "../engine/round";
import { combineRules } from "../engine/rules/combine";
import { pileA, regleCameleonA } from "../engine/escalade";
import { resolveAction, resolveTimeout } from "../engine/resolve";
import type { Action, Instruction, OneRule, Outcome, Rng, Round, RoundProgress } from "../engine/types";
import type { LoggedInput } from "../engine/verify";

export type Mode = "daily" | "training" | "ranked" | "escalade";
export type Phase = "playing" | "freeze" | "over";

export interface SessionEnd {
  score: number;
  /** instants cumulés de franchissement de chaque manche, pour le duel */
  splits: number[];
  cleared: boolean;
  cause: "macro" | "wrong" | "timeout" | "complete";
  reason: string;
  marks: string[];
  trapsSurvived: number;
  usedKeyboard: boolean;
  /** Vies restantes à l'arrivée (parcours). 0 hors parcours. */
  vies: number;
}

/**
 * Le gel après la mort. 520 → 820 ms : la mort est devenue une RUPTURE
 * (éclair, terrain qui s'éteint, fissures — `render/intensite.ts`), et à
 * 520 ms l'écran de fin la coupait au moment où les fissures finissaient de
 * courir. Hors jeu : aucune manche ne se joue pendant ce gel, et le rejeu
 * serveur s'arrête à la mort.
 */
const FREEZE_MS = 820;

/**
 * Orchestrateur d'un run. Ne connaît pas le DOM et ne lit jamais l'horloge :
 * l'appelant lui passe `now`. Un run est donc rejouable à l'identique.
 */
export class Session {
  readonly mode: Mode;
  /**
   * La pile de règles du run.
   *
   * Un seul élément partout sauf en ESCALADE, où elle est tirée d'avance et
   * se révèle par paliers. La garder ici plutôt que dans le mode permet à tout
   * le reste — `buildRound`, `resolveAction`, `verify.ts`, le bandeau — de
   * continuer à ne connaître qu'UNE règle : c'est `combineRules` qui fait le
   * pont, et c'est ce qui a évité de toucher au moteur.
   */
  readonly pile: readonly OneRule[];
  /**
   * LE CAMÉLÉON (réglage de l'escalade) : la pile se lit UNE règle à la fois,
   * la suivante REMPLACE la précédente toutes les 10 manches. Faux partout
   * ailleurs — et sans lui, rien de ce qui suit ne change.
   */
  readonly cameleon: boolean;
  /** La composée du palier courant. Recalculée seulement quand le palier change. */
  private _rule!: OneRule;
  /** Règle qui vient d'être ajoutée, à annoncer une fois. Remise à null après. */
  regleAjoutee: OneRule | null = null;
  /**
   * La dernière règle acquise, elle CONSERVÉE.
   *
   * C'est celle dont le bandeau montre l'explication : les précédentes, on les
   * a tenues huit manches au moins, on les a automatisées. La nouvelle est la
   * seule qu'on doive encore relire — et la ligne de brief est unique et de
   * hauteur fixe, donc il faut choisir laquelle y mettre.
   */
  derniereAjoutee: OneRule | null = null;
  private rng: Rng;
  level = 0;
  round!: Round;
  progress: RoundProgress = { step: 0 };
  phase: Phase = "playing";
  marks: string[] = [];
  trapsSurvived = 0;
  usedKeyboard = false;
  end: SessionEnd | null = null;
  /** temps écoulé depuis le début du run, à chaque manche franchie */
  splits: number[] = [];
  /** Journal complet, rejoué tel quel par le serveur pour valider le score. */
  log: LoggedInput[] = [];
  readonly seed: number;
  /** Pool de consignes : tactile sur téléphone, complet ailleurs. */
  private pool: Instruction[];
  /** Palier franchi à la manche précédente, pour l'annoncer une seule fois. */
  tierJustCrossed = false;

  /**
   * L'ouverture de la manche, en ms DEPUIS LE DÉBUT DU RUN — l'unité du journal
   * et du rejeu, pas l'horloge de la page.
   *
   * ⚠️ L'ÉCRAN ET `verifyRun` DOIVENT JUGER LA MÊME PARTIE, et ils divergeaient
   * de trois façons (audit du 27/12 : 2 à 9 % des runs du jour simulés, cinq
   * manches perdues en moyenne entre l'écran et le classement) :
   *   · le journal arrondit à la milliseconde, l'écran jugeait en fractions ;
   *   · un clic arrivé APRÈS l'échéance mais avant l'image suivante était
   *     accepté ici, et compté « temps écoulé » là-bas ;
   *   · une manche échue ouvrait la suivante à l'instant de l'IMAGE ici, à
   *     l'instant de l'ÉCHÉANCE là-bas (voir `tick`).
   * D'où : tout ce qui juge lit ce temps-là, avec les mêmes nombres que le rejeu.
   */
  private debutManche = 0;
  private freezeUntil = 0;
  private lastDeath: { cause: SessionEnd["cause"]; reason: string } = { cause: "wrong", reason: "" };
  /** manches d'échauffement restantes : elles ne tuent pas */
  private grace: number;
  /** Multiplicateur de fenêtre — 1 hors entraînement, toujours. */
  readonly pace: number;
  /** NIVEAU DU PARCOURS : manches à tenir. `undefined` = la borne du mode. */
  private readonly longueur?: number;
  /** NIVEAU DU PARCOURS : cadence de pièges forcés. `undefined` = `FORCED_TRAP_ROUNDS`. */
  private readonly forcePiege?: (level: number) => boolean;
  /** Vies restantes (parcours). 0 = mode sans vies : la première faute tue. */
  vies: number;
  readonly viesMax: number;
  /** Vrai à la manche où une vie vient d'être perdue — pour l'annoncer une fois. */
  vieJustePerdue = false;

  private runStart: number;

  /**
   * La règle en vigueur À CETTE MANCHE.
   *
   * Un accesseur et non un champ : en escalade elle change au palier. Elle
   * n'est recomposée que dans `majRegle`, pas à chaque lecture — `buildRound`
   * et `resolveAction` l'interrogent plusieurs fois par manche, et
   * `combineRules` alloue.
   */
  get rule(): OneRule {
    return this._rule;
  }

  /** Nombre de règles tenues à cette manche — c'est le score de l'escalade. */
  get paliers(): number {
    return this.cameleon ? this.pile.indexOf(this.tenues(this.level)[0]!) + 1 : pileA(this.pile, this.level).length;
  }

  /** Ce qui est tenu à une manche : la pile qui monte, ou la règle du caméléon. */
  private tenues(level: number): OneRule[] {
    return this.cameleon ? regleCameleonA(this.pile, level) : pileA(this.pile, level);
  }

  /**
   * Les règles RÉELLEMENT tenues, une par une.
   *
   * ⚠️ `rule` rend leur COMPOSÉE, dont l'identifiant est fabriqué par
   * `combineRules` en collant les autres avec des `+` — « azur+pointe+voyelle
   * +colosse ». C'est un identifiant de calcul, pas une règle du catalogue, et
   * tout ce qui le traite comme tel se casse : une carte cherchée à
   * `/cartes/azur+pointe+voyelle+colosse.png` rend une image morte, et une
   * entrée de carnet écrite sous ce nom est un fantôme qui compte dans les
   * totaux et voyage jusqu'au compte.
   *
   * Cet accesseur existe pour que l'appelant puisse toujours redescendre aux
   * VRAIES règles.
   */
  get reglesTenues(): readonly OneRule[] {
    return this.tenues(this.level);
  }

  constructor(opts: {
    mode: Mode;
    rule: OneRule;
    rng: Rng;
    now: number;
    seed: number;
    touchOnly?: boolean;
    /** Allure — n'a d'effet qu'en entraînement, voir PACE_CHOICES. */
    pace?: number;
    /** ESCALADE : la pile complète, tirée d'avance. Voir engine/escalade.ts. */
    pile?: readonly OneRule[];
    /** LE CAMÉLÉON : la pile se lit une règle à la fois. Voir `cameleon`. */
    cameleon?: boolean;
    /**
     * NIVEAU DU PARCOURS : le nombre de manches à tenir, et la cadence de pièges.
     *
     * ⚠️ Les deux sont OPTIONNELS et absents partout ailleurs. C'est la même
     * astuce que l'escalade et que le DUO : le mode existant devient un cas
     * particulier du nouveau, donc aucun branchement de mode n'entre dans un
     * chemin chaud et l'existant ne peut pas régresser. Sans `longueur`,
     * `maxRounds` répond exactement ce qu'il répondait ; sans `forcePiege`,
     * `buildRound` reprend `FORCED_TRAP_ROUNDS`.
     */
    longueur?: number;
    forcePiege?: (level: number) => boolean;
    /**
     * LE PARCOURS : des vies au lieu d'une mort sèche, et pas d'échauffement.
     *
     * Absent partout ailleurs — le run du jour, le classé et l'entraînement
     * libre gardent exactement leur comportement (une faute hors échauffement
     * tue). Avec `vies`, une faute coûte une vie et la manche suivante part ;
     * la dernière vie perdue termine le run. Les vies RESTANTES à l'arrivée
     * sont les étoiles du niveau : c'est ce qui rend la récompense lisible
     * sans rien inventer — « tu as fini avec 2 cœurs » se voit et se compte.
     */
    vies?: number;
    /** Manches d'échauffement. `undefined` = `GRACE_ROUNDS`. */
    grace?: number;
  }) {
    this.mode = opts.mode;
    this.pile = opts.pile?.length ? opts.pile : [opts.rule];
    this.cameleon = opts.cameleon === true && opts.mode === "escalade";
    this.rng = opts.rng;
    this.seed = opts.seed;
    this.runStart = opts.now;
    // L'allure ne s'applique qu'à l'entraînement : le run du jour et le classé
    // doivent rester identiques pour tout le monde, sinon un score ne se
    // compare plus à rien.
    this.pace = opts.mode === "training" ? (opts.pace ?? 1) : 1;
    /*
     * L'échauffement vaut AUSSI pour l'entraînement.
     *
     * Il était à zéro : le mode censé servir à apprendre tuait à la première
     * faute, alors que le run du jour offrait trois manches de grâce. Le bac à
     * sable était donc strictement plus punitif que l'épreuve — inversé, et
     * c'est ce qui bloquait les débutants avant qu'ils aient pu automatiser la
     * vérification de leur règle unique.
     */
    this.grace = opts.grace ?? GRACE_ROUNDS;
    this.vies = opts.vies ?? 0;
    this.viesMax = this.vies;
    this.pool = opts.touchOnly ? TOUCH_INSTRUCTIONS_SOLO : INSTRUCTIONS_SOLO;
    this.longueur = opts.longueur;
    this.forcePiege = opts.forcePiege;
    this.majRegle();
    this.nextRound(0);
  }

  /**
   * Recompose la règle du palier courant.
   *
   * Renvoie la règle nouvellement acquise, ou `null` si rien n'a changé —
   * c'est ce qui permet de l'annoncer UNE fois. Hors escalade, la pile ne
   * contient qu'un élément et `combineRules` rend cet élément lui-même : le
   * mode ordinaire ne paie donc rien de tout ça.
   */
  private majRegle(): OneRule | null {
    if (this.cameleon) {
      // Une règle qui en REMPLACE une autre s'annonce comme une règle ajoutée.
      const avant = this._rule;
      this._rule = this.tenues(this.level)[0]!;
      return avant && avant !== this._rule ? this._rule : null;
    }
    const avant = this._rule ? pileA(this.pile, this.level - 1).length : 0;
    const tenue = pileA(this.pile, this.level);
    this._rule = combineRules(tenue);
    return tenue.length > avant && avant > 0 ? (tenue[tenue.length - 1] ?? null) : null;
  }

  get maxRounds(): number {
    // Un niveau du parcours porte sa propre borne : c'est ce qui fait qu'on
    // le FRANCHIT au lieu d'y survivre. Ailleurs, rien n'a bougé — le classé
    // est borné comme le quotidien, deux runs de longueur différente ne se
    // comparant pas, et l'entraînement libre n'a pas de fin.
    if (this.longueur !== undefined) return this.longueur;
    return this.mode === "training" ? Infinity : DAILY_LENGTH;
  }

  get inGrace(): boolean {
    return this.level < this.grace;
  }

  /** Le nombre de manches d'échauffement de CE run (le parcours le règle). */
  get manchesGrace(): number {
    return this.grace;
  }

  /**
   * La manche où l'échauffement vient de s'arrêter.
   *
   * ⚠️ LA FALAISE, MESURÉE. Sur 569 runs réels, la répartition des morts par
   * manche est : 0 à la manche 0, 0 à la 1, 0 à la 2 — l'échauffement protège
   * — puis **76 à la manche 3**, contre 30 à la 4 et 21 à la 6. La première
   * manche qui compte tue plus du double de n'importe quelle autre.
   *
   * La cause est de conception : pendant trois manches on APPREND au joueur
   * que se tromper ne coûte rien, et le bandeau le lui dit en toutes lettres.
   * Puis le message disparaît en silence et la règle change sans prévenir.
   * L'échauffement n'enseignait pas, il repoussait.
   *
   * On ne touche NI à la courbe de difficulté NI à `GRACE_ROUNDS` : les deux
   * entrent dans `VERSION_CONTENU` et couperaient la comparabilité de tous les
   * scores déjà enregistrés. On annonce le passage, c'est tout — la même
   * doctrine que la rotation de règle en multijoueur, qui coûtait deux tiers
   * des pertes de vies tant qu'elle était muette.
   */
  get graceJustEnded(): boolean {
    return this.grace > 0 && this.level === this.grace;
  }

  get tier(): number {
    return tierOf(this.level);
  }

  elapsed(now: number): number {
    return this.runTime(now) - this.debutManche;
  }

  /** Le geste en cours (MAINTENIR, GLISSER), pour que la scène le dessine. */
  geste(now: number): { kind: "hold"; idx: number; progres: number } | { kind: "drag"; idx: number } | null {
    if (this.phase !== "playing") return null;
    const st = this.round.steps[this.progress.step];
    if (st?.kind === "hold" && this.progress.holdAt !== undefined) {
      return { kind: "hold", idx: st.idx, progres: (this.elapsed(now) - this.progress.holdAt) / st.ms };
    }
    if (st?.kind === "drop") {
      const avant = this.round.steps[this.progress.step - 1];
      if (avant?.kind === "click") return { kind: "drag", idx: avant.idx };
    }
    return null;
  }

  /** 0 → 1 sur la fenêtre de la manche courante. */
  ratio(now: number): number {
    return Math.min(1, this.elapsed(now) / this.round.durationMs);
  }

  /** @param t l'instant d'ouverture, depuis le début du run — comme tout ce qui conclut une manche. */
  private nextRound(t: number): void {
    // L'ordre compte : la règle du palier doit être à jour AVANT de bâtir la
    // manche, sinon le premier tour d'un nouveau palier se jouerait encore
    // sous l'ancienne pile — et le piège annoncé ne serait pas celui posé.
    this.regleAjoutee = this.majRegle();
    if (this.regleAjoutee) this.derniereAjoutee = this.regleAjoutee;
    // `round` n'existe pas encore à la première manche : rien ne la précède.
    const apresPiege = (this.round as Round | undefined)?.trap ?? false;
    this.round = buildRound(
      this.rng,
      this.level,
      this.rule,
      this.pool,
      this.pace,
      this.forcePiege,
      apresPiege,
    );
    this.progress = { step: 0 };
    this.debutManche = t;
  }

  /**
   * UNE PAUSE HORS MANCHE — l'écran « Échauffement terminé » (maquette 2.6).
   *
   * Le DÉBUT du run est décalé de `ms`, et la manche ouverte avec lui puisqu'elle
   * se compte depuis ce début : elle reprend avec tout son temps, et le journal
   * ne voit aucun trou. `verifyRun` rejoue donc exactement la partie qu'on
   * aurait jouée sans pause (testé).
   *
   * ⚠️ Seulement entre deux manches, jamais pendant : Pierre avait fait
   * retirer un plein cadre qui tombait PENDANT une manche.
   */
  decale(ms: number): void {
    if (!(ms > 0)) return;
    this.runStart += ms;
  }

  /** Temps écoulé depuis le début du run — repère du duel asynchrone. */
  runTime(now: number): number {
    return now - this.runStart;
  }

  private survive(t: number): void {
    this.splits.push(Math.round(t));
    this.marks.push(this.round.trap ? "🟦" : "🟩");
    if (this.round.trap) this.trapsSurvived++;
    this.level++;
    this.tierJustCrossed = isTierBoundary(this.level);
    if (this.level >= this.maxRounds) {
      this.finish("complete", "TENU JUSQU'AU BOUT", true);
      return;
    }
    this.nextRound(t);
  }

  private die(
    outcome: Extract<Outcome, { kind: "death" }>,
    t: number,
    /**
     * L'action fautive, quand il y en a une.
     *
     * ⚠️ Absente sur un dépassement de temps — et c'est juste : `pardonnable`
     * ne refuse le pardon qu'à un relâchement, jamais à l'horloge.
     */
    action?: Action,
  ): void {
    // échauffement : la manche est perdue mais le run continue — sauf pour une
    // violation de MAINTIEN, qui décrit un état et non un geste (voir
    // `pardonnable`, engine/difficulty.ts).
    if (this.inGrace && (!action || pardonnable(this.rule, action))) {
      this.marks.push("🟨");
      // Une manche d'échauffement ratée est FRANCHIE : sans son temps de
      // passage, un défi lancé après « 12 manches » en annonçait 11.
      this.splits.push(Math.round(t));
      this.level++;
      this.nextRound(t);
      return;
    }
    // Parcours : une vie de moins, et on continue — sauf la dernière.
    if (this.vies > 1) {
      this.vies--;
      this.vieJustePerdue = true;
      this.marks.push("🟨");
      this.level++;
      if (this.level >= this.maxRounds) {
        this.finish("complete", "TENU JUSQU'AU BOUT", true);
        return;
      }
      this.nextRound(t);
      return;
    }
    if (this.vies === 1) this.vies = 0;
    this.marks.push("🟥");
    this.lastDeath = { cause: outcome.cause, reason: outcome.reason };
    this.phase = "freeze";
    this.freezeUntil = this.runStart + t + FREEZE_MS;
  }

  private finish(cause: SessionEnd["cause"], reason: string, cleared: boolean): void {
    this.phase = "over";
    this.end = {
      score: this.level,
      splits: this.splits,
      cleared,
      cause,
      reason,
      marks: this.marks,
      trapsSurvived: this.trapsSurvived,
      usedKeyboard: this.usedKeyboard,
      vies: this.vies,
    };
  }

  /** Une action du joueur. Retourne le verdict pour que l'UI puisse réagir. */
  input(action: Action, now: number): Outcome {
    if (this.phase !== "playing") return { kind: "pending" };
    // L'instant JOURNALISÉ est celui qui juge. Vers le haut, jamais au plus
    // proche : une entrée ne peut pas précéder l'ouverture de sa manche.
    const t = Math.ceil(this.runTime(now));
    // Trop tard : la manche est échue, seule l'image manquait pour le dire.
    // L'action ne répond à aucune manche, elle n'entre pas au journal.
    if (t - this.debutManche >= this.round.durationMs) return this.tick(now) ?? { kind: "pending" };
    if (action.kind === "key") this.usedKeyboard = true;
    // Un lever ne se journalise que s'il RÉPOND à quelque chose : chaque clic
    // se lève aussi, et journaliser tous les levers doublerait le journal.
    if (action.kind !== "lift" || leverAttendu(this.round, this.progress)) this.record(action, t);

    const { outcome, progress } = resolveAction(
      this.round,
      this.progress,
      action,
      t - this.debutManche,
      this.rule.judge,
    );
    this.progress = progress;

    if (outcome.kind === "survive") this.survive(t);
    else if (outcome.kind === "death") this.die(outcome, t, action);
    return outcome;
  }

  /**
   * Journalise l'entrée sous une forme rejouable.
   *
   * On enregistre l'INDEX de la pièce, jamais des coordonnées d'écran : le
   * serveur reconstruit la scène depuis la graine et n'a aucune idée de la
   * résolution du joueur.
   */
  private record(action: Action, t: number): void {
    if (this.log.length > 3900) return;
    if (action.kind === "click") {
      if (action.ent) this.log.push({ t, k: "c", i: action.ent.idx });
      else this.log.push({ t, k: "x", x: Math.round(action.x), y: Math.round(action.y) });
    } else if (action.kind === "key") {
      this.log.push({ t, k: "k", key: action.key });
    } else if (action.kind === "release") {
      this.log.push({ t, k: "r", key: action.key });
    } else if (action.kind === "lift") {
      // MAINTENIR et GLISSER : le lever conclut, `verifyRun` le rejoue.
      this.log.push({ t, k: "l", i: action.ent ? action.ent.idx : null });
    }
  }

  /**
   * Avance le temps. Retourne le verdict si la manche s'est conclue seule.
   *
   * ⚠️ Une manche échue se conclut à son ÉCHÉANCE, jamais à l'image qui la
   * découvre. Le retard — une image, ou huit secondes d'onglet masqué — sort du
   * run par `decale`, comme une pause entre deux manches.
   */
  tick(now: number): Outcome | null {
    if (this.phase === "freeze") {
      if (now >= this.freezeUntil) {
        this.finish(this.lastDeath.cause, this.lastDeath.reason, false);
      }
      return null;
    }
    if (this.phase !== "playing") return null;
    const retard = this.elapsed(now) - this.round.durationMs;
    if (retard < 0) return null;
    this.decale(retard);

    const echeance = this.debutManche + this.round.durationMs;
    const outcome = resolveTimeout(this.round, this.progress);
    if (outcome.kind === "survive") this.survive(echeance);
    else if (outcome.kind === "death") this.die(outcome, echeance);
    return outcome;
  }
}
