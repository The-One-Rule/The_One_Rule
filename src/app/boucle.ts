/**
 * LA BOUCLE : une seule pour toute l'application (`requestAnimationFrame`).
 */
import { DAILY_LENGTH, TIER_NAMES } from "../engine/difficulty";
import { PALIER_MAX, pileA } from "../engine/escalade";
import * as ESC from "../game/escalier";
import * as PC from "../game/parcours";
import { MANCHES_MAITRISE } from "../game/maitrise";
import { imageDeCarte } from "../render/carte";
import * as P from "../game/progress";
import { Session } from "../game/session";
import { montreMicro, montrePastille } from "../render/micro";
import { cibleDuPied } from "../game/rival";
import { palierTension } from "../render/tension";
import { briefDeRegle, nomDeRegle, t, tp } from "../i18n";
import { RESERVE_AIDE_TUTO } from "../render/orientation";
import { mancheAttend } from "../game/premier-coup";
import { musicApi, sfx } from "../audio";
import { accueilNeuf, peintVitrine } from "./accueil";
import { heatOf, poseTension, setHeat } from "./ambiance";
import { montreAnnonce } from "./annonce";
import { regleAffichee } from "./brief";
import { etatDeRegle } from "./cartes";
import { updateGhost } from "./defi";
import { gesteAffiche } from "./entrees";
import { jeu, palierDuRun } from "./etat";
import { finishRun } from "./fin";
import { terrainMasque } from "./navigation";
import { lecture, majLecture, recordAvantRun, runId } from "./partie";
import { pointDeFaute, react, vibre } from "./reactions";
import { annonceRival, rivaux, scoresDuJourVus } from "./rival";
import { multi } from "./salon";
import { $, appEl, hud, scene } from "./socle";
import { gutters, reserveEnBas, reserveSalon } from "./terrain";
import { majTuto, premierCoup, regleTuto, tuto } from "./tutoriel";

/** À qui appartient la série : la session solo, ou le multi. Change → série à zéro. */
let porteurSerie: object | null = null;
/** L'index de manche multi vu à l'image précédente — il redescend à un match neuf. */
let dernierIdxMulti = -1;
/** Le cercle du maintien est-il déjà passé au vert (la vibration part une fois). */
let maintienPleinDit = false;
/** La dernière manche dont la consigne a claqué. */
let mancheClaquee: object | null = null;

/**
 * Puces d'interdit — seulement dès que l'escalade en tient DEUX.
 *
 * Une seule règle tient dans le bandeau. Deux deviennent des puces sous
 * la consigne, fusionnées à `#sub` : zéro pixel de terrain.
 */
export function peintPuces(s: Session): void {
  if (s.mode !== "escalade" || s.paliers < 2) {
    hud.setPuces([]);
    return;
  }
  hud.setPuces(pileA(s.pile, s.level).map((r) => t("puceDe")(r.id)));
}

/**
 * Le but chiffré d'un entraînement CIBLÉ, ou `null` s'il n'y en a pas.
 *
 * Ciblé veut dire : le mode est l'entraînement, une règle a été choisie
 * (par la fiche ou la salle de travail), et c'est bien celle qu'on joue. Un
 * entraînement au hasard n'a pas de but — il sert à découvrir, pas à valider.
 */
function objectifExercice(): number | null {
  if (!jeu.session || jeu.session.mode !== "training") return null;
  // Un palier porte SON but, qui n'est pas celui de l'échelle de maîtrise.
  const pal = palierDuRun();
  if (pal) return pal.manches;
  const choisie = P.load().trainingRegle;
  if (!choisie || jeu.session.rule.id !== choisie) return null;
  return MANCHES_MAITRISE;
}

/**
 * LES GOUTTIERES DU SOLO — ta carte a gauche, ce run a droite.
 *
 * ⚠️ Elles vivent HORS FLUX, dans la meme bande que les plaques du
 * multijoueur : elles ne rognent pas le champ, et la taille du champ est du
 * gameplay. Elles ne paraissent que quand la gouttiere est assez large — c'est
 * `has-gutters`, decide par la geometrie et pas par le mode.
 *
 * Elles se rafraichissent A CHAQUE MANCHE et pas a chaque image : la seule
 * chose qui bouge est la liste des marques, et repeindre soixante fois par
 * seconde ce qui change une fois toutes les deux secondes est du travail rendu
 * au ramasse-miettes sur le chemin le plus chaud du jeu.
 */
export function majGouttieres(): void {
  const el = $("gout");
  if (!jeu.session) {
    el.classList.add("hidden");
    return;
  }
  const r = jeu.session.rule;
  const rec = P.load().encountered[r.id];

  // Une carte parfaite n'a plus rien à dire : la gouttière s'efface.
  if (etatDeRegle(r, rec) === "parfaite") {
    el.classList.add("hidden");
    return;
  }

  el.classList.remove("hidden");

  $<HTMLImageElement>("goutImg").src = imageDeCarte(r.id) ?? "";
  $("goutNom").textContent = nomDeRegle(r.id, r.name);
  /*
   * La jauge : les cinq niveaux du CHAPITRE, allumés quand ils ont au moins
   * une étoile — la même progression que l'accueil et la fiche, plus
   * l'ancienne échelle à six cases.
   */
  const jauge = $("goutJauge");
  jauge.innerHTML = "";
  for (const d of PC.NIVEAUX) {
    const i = document.createElement("i");
    if ((rec?.etoiles?.[d.n - 1] ?? 0) > 0) i.className = "is-on";
    jauge.appendChild(i);
  }
  $("goutNote").textContent = jeu.niveauEnCours
    ? tp().piedNiveau(jeu.niveauEnCours.chapitre + 1, jeu.niveauEnCours.niveau)
    : "";

  /*
   * Les marques du moteur, telles quelles : 🟩 propre, 🟦 piege dejoue,
   * 🟨 faute d'echauffement. Aucune donnee nouvelle — c'est ce que l'ecran de
   * fin affiche deja, montre pendant au lieu d'apres.
   */
  const marques = $("goutMarques");
  marques.innerHTML = "";
  for (const m of jeu.session.marks.slice(-40)) {
    const i = document.createElement("i");
    i.className = m === "🟦" ? "est-piege" : m === "🟨" ? "est-faute" : "est-tenue";
    marques.appendChild(i);
  }

  // Le fantome d'un defi : ou en est l'adversaire, et qui mene.
  const f = $("goutFantome");
  f.classList.toggle("hidden", !jeu.challenge);
  if (jeu.challenge) {
    $("goutFantomeQui").textContent = jeu.challenge.who ?? "";
    $("goutFantomeEtat").textContent = String(jeu.session.level);
  }
}

/** Les manches multi déjà vues par `__tor.joueMulti`, et quand (−1 = jouée). */
export const mancheVue = new WeakMap<object, number>();

/** Le dernier rendu multi — lu par le crochet de dev `__tor.joueMulti`. */
export let dernierMultiDraw: ReturnType<typeof multi.syncFrame> = null;
let urgentDone = false;

const CRITICAL_RATIO = 0.76;

export function loop(now: number): void {
  requestAnimationFrame(loop);

  /*
   * La démo de l'accueil, et RIEN d'autre quand on y est.
   *
   * Elle est peinte par cette boucle plutôt que par la sienne : une
   * application n'a qu'une horloge, et un décor ne doit jamais pouvoir
   * disputer ses images au jeu. Le test `screen === "home"` suffit à la
   * couper — l'accueil est en `display: none` dès qu'on joue.
   */
  // Seulement sur l'accueil NEUF : sur le parcours, la démo est masquée, et un
  // décor qu'on ne voit pas n'a pas à coûter une image.
  if (jeu.screen === "home" && accueilNeuf) peintVitrine(now);

  /*
   * TOUT CE QUI N'EST PAS UNE PARTIE SOLO RÉSERVE UNE BANDE BASSE : les plaques
   * d'un salon, ou la ligne d'aide et PASSER du tutoriel.
   *
   * ⚠️ DANS LES DEUX SENS depuis le bug rapporté par Pierre — « le canvas est
   * traversé par les glyphes des joueurs ». Mesuré à 1280 × 800 : 152 px de
   * terrain sous les plaques. Voir `RESERVE_HUD_MULTI`.
   *
   * ⚠️ SAUF EN COLONNES : quand `has-gutters` est posé, les plaques vivent dans
   * les gouttières latérales et ne touchent plus le champ — y réserver une
   * bande lui volerait de la hauteur pour rien.
   *
   * Le test ne dépend ni de la manche ni de l'interlude : la réserve est posée
   * à l'entrée sur l'écran de jeu et ne bouge plus jusqu'à la sortie.
   */
  {
    // Hors de l'écran de jeu, la réserve se RELÂCHE : sinon elle survit au
    // match et rogne un champ que plus personne ne regarde — mesuré, un champ
    // de 31 px sur l'écran de fin d'un salon.
    const r =
      jeu.screen !== null || jeu.session || gutters
        ? 0
        : tuto
          ? RESERVE_AIDE_TUTO
          : reserveSalon();
    reserveEnBas(r);
  }

  // Le battement de lecture du solo, avant tout le reste : tant qu'il court,
  // aucune session n'existe encore.
  if (lecture) majLecture(now);
  if (tuto) majTuto(now);

  let multiDraw: ReturnType<typeof multi.syncFrame> = null;
  // La montée : qui joue, à quelle manche, dans quel état. Posée en fin de
  // branche, une seule fois par image.
  let tension: { manche: number; grace: number; enManche: boolean; critique: boolean } | null = null;

  const tempsReel = now;
  if (jeu.session) {
    /*
     * ⚠️ SUSPENDUE PAR « ÉCHAUFFEMENT TERMINÉ », LA PARTIE EST FIGÉE ENTIÈRE.
     * Ne pas tiquer ne suffisait pas : la barre de temps et le seuil critique
     * lisaient l'horloge réelle, donc la barre se vidait derrière l'annonce
     * (0,94 → 0,05 en 3 s, mesuré) et l'alerte sonore pouvait partir pendant
     * la pause. Tout ce bloc lit l'instant où la pause a commencé.
     */
    const now = jeu.annoncePause ?? tempsReel;
    const combo = jeu.session.level;
    /*
     * ⚠️ ON CAPTURE LA MANCHE AVANT LE `tick`.
     *
     * `survive()` ouvre la manche SUIVANTE avant de rendre son verdict : au
     * moment où `react` s'exécute, `session.round` est déjà la manche d'après.
     * Le retour du piège déjoué affichait donc la consigne de la manche
     * suivante — « la consigne demandait NE FAIS RIEN », vu à l'écran.
     */
    const manche = jeu.session.round;
    // Suspendue par « Échauffement terminé » : le temps ne court pas.
    const outcome = jeu.annoncePause === null ? jeu.session.tick(now) : null;
    if (outcome) react(outcome, combo, manche);

    if (jeu.session.phase === "over") {
      try {
        finishRun();
      } finally {
        // Sans ce `finally`, une exception ici rejouerait la fin à CHAQUE image :
        // un essai et des pièces de plus soixante fois par seconde.
        jeu.session = null;
      }
      $("gout").classList.add("hidden");
    } else if (jeu.session.phase === "playing") {
      const key = `${jeu.session.mode}:${runId}:${jeu.session.level}`;
      if (key !== jeu.lastRoundKey) {
        jeu.lastRoundKey = key;
        urgentDone = false;
        sfx.roundStart();
        majGouttieres();
        /*
         * Le compteur du bandeau, une fois par MANCHE et pas par image.
         * `setPieges` ignore une valeur inchangee, donc rien n'est reecrit
         * tant qu'aucun piege n'est tombe.
         */
        hud.setPieges(jeu.session.trapsSurvived);
        /*
         * L'EXERCICE EST VALIDÉ, et il se dit à l'instant où il tombe.
         *
         * On l'apprenait sur l'écran de fin, donc une fois mort — alors que
         * c'est l'aboutissement de la boucle longue : on s'est fait avoir par
         * une règle, on est venu la travailler, et voilà. L'annonce passe par
         * le même canal que « règle ajoutée » : rien de neuf à l'écran, et
         * elle s'efface toute seule.
         *
         * ⚠️ L'ÉGALITÉ STRICTE, pas `>=`. Le test tourne à chaque manche
         * nouvelle : avec `>=`, l'annonce reviendrait à toutes les manches
         * suivantes du run.
         */
        const but = objectifExercice();
        if (but !== null && jeu.session.level === but) {
          hud.announce(t("exerciceValide"));
          sfx.win();
        }
      }
      /*
       * Une règle qui s'ajoute doit se VOIR, et prime sur le palier de vitesse.
       *
       * C'est une question d'équité, pas de confort : passer sous une deuxième
       * contrainte sans qu'on te le dise, c'est mourir sur un interdit qu'on ne
       * t'a jamais montré. Le bandeau est mis à jour dans la foulée, sinon il
       * continuerait d'afficher l'ancienne pile.
       */
      if (jeu.session.regleAjoutee && jeu.session.cameleon) {
        /*
         * LE CAMÉLÉON : la règle CHANGE. Pas une pastille de 1,6 s pendant la
         * manche — la manche d'après tuerait sur une règle pas encore lue —,
         * mais le plein cadre de l'échauffement, partie SUSPENDUE et décalée
         * d'autant (`Session.decale`) : la manche ouverte reprend avec tout
         * son temps, et le rejeu ne voit aucun trou.
         */
        const nouvelle = jeu.session.regleAjoutee;
        jeu.session.regleAjoutee = null;
        jeu.session.tierJustCrossed = false;
        hud.setRule(jeu.session.rule);
        jeu.annoncePause = now;
        montreAnnonce(
          () => {
            if (jeu.session && jeu.annoncePause !== null) jeu.session.decale(performance.now() - jeu.annoncePause);
            jeu.annoncePause = null;
          },
          {
            // Le NOM en titre — c'est lui qu'on emporte en partie ; collé à
            // « TA RÈGLE CHANGE », il se coupait seul à la ligne à 375 px.
            titre: nomDeRegle(nouvelle.id, nouvelle.name),
            quoi: `${t("regleChange")} — ${briefDeRegle(nouvelle.id, nouvelle.brief)}`,
          },
        );
      } else if (jeu.session.regleAjoutee) {
        hud.setRule(regleAffichee(jeu.session));
        peintPuces(jeu.session);
        const ajoutee = jeu.session.regleAjoutee;
        montreMicro({
          kind: "decouverte",
          eyebrow: t("microDecouverte"),
          nom: nomDeRegle(ajoutee.id, ajoutee.name),
          quoi: `${briefDeRegle(ajoutee.id, ajoutee.brief)}\n${t("microCarnet")(jeu.session.paliers, PALIER_MAX)}`,
          ms: 1600,
        });
        jeu.session.regleAjoutee = null;
        jeu.session.tierJustCrossed = false;
      } else if (jeu.session.tierJustCrossed) {
        jeu.session.tierJustCrossed = false;
        // Le nom du régime, dans la langue du joueur : `TIER_NAMES` est le
        // français du moteur, jamais affiché tel quel.
        hud.announce(t("nomsPaliers")[jeu.session.tier] ?? TIER_NAMES[jeu.session.tier] ?? "");
      } else if (jeu.session.graceJustEnded && !jeu.finEchauffementDite) {
        // Une seule fois par run : la boucle passe ici soixante fois par
        // seconde, et relancer l'annonce à chaque image la figerait.
        jeu.finEchauffementDite = true;
        /*
         * ⚠️ UN TOAST, PAS UN PLEIN CADRE.
         *
         * Rapporté par Pierre : « l'image qui apparaît quand l'échauffement
         * est fini, supprime-la ou fais quelque chose de différent, ce n'est
         * pas agréable ». Il avait raison, et pour une raison mesurable : le
         * plein cadre arrivait PENDANT une manche — la seule annonce du jeu à
         * le faire. Les autres micro-états tombent dans un interlude, où il
         * n'y a rien à regarder. Celle-ci couvrait la scène au moment précis
         * où le joueur venait d'apprendre qu'une erreur coûte désormais une
         * vie, c'est-à-dire au pire moment pour lui prendre les yeux.
         *
         * Le toast dit la même chose : deux secondes, en bas, hors du champ,
         * et `pointer-events: none` — il ne peut ni cacher le terrain ni
         * intercepter un clic.
         */
        /*
         * ⚠️ ET MAINTENANT UN PLEIN CADRE — mais ENTRE deux manches (maquette
         * 2.6). Le toast ci-dessus remplaçait un plein cadre qui tombait
         * PENDANT une manche ; celui-ci SUSPEND la partie, qui reprend avec
         * tout son temps à l'appui.
         */
        jeu.annoncePause = now;
        montreAnnonce(() => {
          if (jeu.session && jeu.annoncePause !== null) jeu.session.decale(performance.now() - jeu.annoncePause);
          jeu.annoncePause = null;
        });
      }
      // L'urgence s'entend avant d'être lue : on ne quitte pas la consigne
      // des yeux pour vérifier une barre.
      const ratio = jeu.session.ratio(now);
      const aJouer = jeu.session.round.steps.length > 0;
      if (!urgentDone && ratio > CRITICAL_RATIO && aJouer) {
        urgentDone = true;
        sfx.urgent();
      }
      // L'œil apprend le même seuil que l'oreille, au même instant.
      setHeat(heatOf(ratio, jeu.session.level), ratio > CRITICAL_RATIO && aJouer);
      tension = {
        manche: jeu.session.level,
        grace: jeu.session.manchesGrace,
        enManche: true,
        critique: ratio > CRITICAL_RATIO && aJouer,
      };
      hud.updateRound(jeu.session.round, jeu.session.elapsed(now), jeu.session.ratio(now));
      musicApi.level(jeu.session.level, jeu.session.pace);
      if (jeu.challenge) updateGhost(jeu.session.runTime(now), jeu.session.level);
      /*
       * LE PIED DIT LE DEPASSEMENT DE RECORD, EN DIRECT.
       *
       * Il affichait « TON RECORD · 23 » pendant qu'on venait de faire 24 : le
       * seul instant du run qui vaut d'etre vecu passait sans un mot, et on
       * l'apprenait sur l'ecran de fin, une fois mort.
       *
       * ⚠️ Pas pour le RUN DU JOUR : sa case du milieu dit « SUR 40 », c'est
       * la longueur de l'epreuve et non un record. Et pas non plus quand le
       * record de reference est nul — « +1 SUR TON MIEUX » a un joueur qui
       * n'a encore rien fait ne compare rien.
       */
      const recAv = recordAvantRun;
      let cibleRival: ReturnType<typeof cibleDuPied>;
      if (jeu.session.mode !== "daily" && recAv > 0 && jeu.session.level > recAv) {
        hud.setFooterRecord(jeu.session.level, jeu.session.level - recAv, t("modeTraining"));
        if (!jeu.pastilleDite) {
          jeu.pastilleDite = true;
          montrePastille(t("pastilleRecord")(jeu.session.level), t("pastilleSur")(jeu.session.level - recAv));
        }
      } else if (
        jeu.session.mode === "daily" &&
        !jeu.challenge &&
        (cibleRival = cibleDuPied(rivaux, scoresDuJourVus, jeu.session.level))
      ) {
        /*
         * LE RIVAL DANS LA CASE DU MILIEU, à la place de « SUR 40 ».
         *
         * Même case, même hauteur, zéro pixel ajouté (n°10) : c'est le mot et
         * le chiffre qui changent. Un ami d'abord — « LÉA · 14 » —, puis le
         * prochain palier anonyme — « TOP 25 % · 12 ». Devant tout le monde,
         * on retombe sur « SUR 40 », qui reste vrai.
         */
        annonceRival(jeu.session.level);
        hud.setFooter(
          jeu.session.level,
          cibleRival.valeur,
          t("piedDaily")(jeu.day),
          cibleRival.kind === "ami" ? cibleRival.nom : t("piedTop")(cibleRival.top),
        );
      } else {
        if (jeu.session.mode === "daily" && !jeu.challenge) annonceRival(jeu.session.level);
        const st = P.load();
        const ciblePied =
          jeu.session.mode === "daily"
            ? DAILY_LENGTH
            : jeu.session.mode === "escalade"
              ? PALIER_MAX
              : jeu.session.mode === "training" && Number.isFinite(jeu.session.maxRounds)
                ? jeu.session.maxRounds
                : P.recordDeSonAllure(st);
        hud.setFooter(
          jeu.session.level,
          ciblePied,
          jeu.niveauEnCours
            ? tp().piedNiveau(jeu.niveauEnCours.chapitre + 1, jeu.niveauEnCours.niveau)
            : jeu.session.mode === "daily"
              ? t("piedDaily")(jeu.day)
              : jeu.session.mode === "escalade"
                ? t("modeEscalade")
                : t("modeTraining"),
          jeu.niveauEnCours
            ? tp().piedCible
            : jeu.session.mode === "daily"
              ? t("piedSur")
              : jeu.session.mode === "escalade"
                ? t("piedRegles")
                : t("piedRecord"),
        );
      }
      /*
       * L'OBJECTIF DE L'EXERCICE, dans la case META du bandeau.
       *
       * Un entraînement CIBLÉ — la fiche a posé la règle et l'allure — a un
       * but chiffré : `MANCHES_MAITRISE` manches à cette allure, c'est-à-dire
       * une case de l'échelle. Rien ne le disait pendant le run, donc on ne
       * savait pas qu'on y était presque.
       *
       * ⚠️ ZÉRO PIXEL AJOUTÉ, et c'est la condition. La case META existe déjà
       * et ne sert que pendant l'échauffement, c'est-à-dire trois manches sur
       * un run entier. Un bandeau qui grossit rogne la scène, et la taille du
       * champ EST du gameplay (n°10). L'échauffement garde la priorité : lui
       * dire qu'une erreur ne coûte rien prime sur lui dire où il en est.
       */
      const cible = objectifExercice();
      const pieges =
        window.innerWidth >= 900 && jeu.session.trapsSurvived > 0
          ? t("hudPieges")(jeu.session.trapsSurvived)
          : "";
      /*
       * L'ANNONCE DU PIÈGE — premiers niveaux d'un chapitre, jamais ailleurs.
       *
       * ⚠️ Elle croise la décision n°5 (« le piège n'est révélé qu'après la
       * mort »), et c'est délibéré : la justification complète est dans
       * `game/escalier.ts`, § `Annonce`. En deux lignes — n°5 protège
       * l'ÉPREUVE, et elle n'est levée sur aucun mode dont un résultat se
       * compare ; le parcours est un APPRENTISSAGE, et l'échafaudage est
       * retiré avant le boss qui déclare la maîtrise.
       *
       * ⚠️ ELLE PASSE DEVANT L'OBJECTIF, JAMAIS DEVANT L'ÉCHAUFFEMENT. Trois
       * choses se disputent une seule case, et l'ordre n'est pas libre : « une
       * erreur ne coûte rien » change ce qu'on risque, « ce tour est un
       * piège » change ce qu'on fait, « il te reste 4 manches » ne change que
       * ce qu'on espère.
       */
      const palRun = palierDuRun();
      const annonce =
        palRun !== undefined &&
        jeu.session.round.trap &&
        ESC.annonceIci(palRun.annonce, jeu.session.level);
      /*
       * ⚠️ L'ANNONCE SE POSE SUR LA CONSIGNE, PAS SEULEMENT DANS LA CASE META.
       *
       * Sur téléphone la case META est masquée (le bandeau tient sur une
       * ligne) : au niveau 1-2, dont c'est toute la raison d'être, le joueur
       * ne voyait AUCUN signal. La consigne se barre et porte une pastille —
       * au même endroit que ce qu'on lit, donc impossible à manquer.
       */
      if (annonce !== jeu.piegeAffiche) {
        jeu.piegeAffiche = annonce;
        $("instr").dataset.piege = t("escAnnonce");
        appEl.classList.toggle("piege-annonce", annonce);
      }
      hud.setMeta(
        jeu.session.inGrace
          ? t("echauffement")
          : annonce
            ? t("escAnnonce")
            : cible !== null && jeu.session.level < cible
              ? t("objectifReste")(cible - jeu.session.level)
              : pieges,
      );
    }
  } else if (multi.isPlayingMulti()) {
    multiDraw = multi.syncFrame();
    dernierMultiDraw = multiDraw;
    const fx = multi.takeFx();
    if (fx) {
      if (fx.burstScreen) scene.burstScreen("#CFC9F2");
      if (fx.flashViolet) scene.flashViolet(now);
      if (fx.kick != null) scene.kick(now, fx.kick);
      if (fx.reussi) jeu.serie++;
      if (fx.mort) {
        // Le verdict du SERVEUR dit la mort : la rupture part du dernier geste
        // s'il date de la manche, du centre sinon (un temps écoulé).
        const p = pointDeFaute(now - 2600);
        jeu.serie = 0;
        scene.rompt(p.x, p.y, now);
        vibre([70, 50, 160]);
      }
    }
    // Même grammaire en multijoueur : la pause entre deux manches redescend à
    // froid, ce qui rend la reprise plus franche.
    const r = multiDraw?.ratio;
    const enManche = r != null && !!multiDraw?.round;
    setHeat(enManche ? heatOf(r, multi.roundIndex()) : 0, enManche && r > CRITICAL_RATIO);
    // Le multi n'a pas d'échauffement : une manche de mise en jambes, puis
    // le cœur. Les salons durent moins longtemps que les runs solo.
    tension = {
      manche: multi.roundIndex(),
      grace: 1,
      enManche,
      critique: enManche && r > CRITICAL_RATIO,
    };
  } else {
    setHeat(0, false);
  }
  // Une session hors manche (interlude, gel) garde son palier, sans battre.
  if (!tension && jeu.session && jeu.screen === null) {
    tension = { manche: jeu.session.level, grace: jeu.session.manchesGrace, enManche: false, critique: false };
  }
  poseTension(tension?.manche ?? null, tension?.grace ?? 0, !!tension?.enManche, !!tension?.critique, now);

  /*
   * L'INTENSITÉ GAGNÉE — le palier de la partie ET la série en cours. Une
   * nouvelle partie (solo ou salon) repart d'une série nulle.
   */
  {
    const porteur: object | null = jeu.session ?? (multi.isPlayingMulti() ? multi : null);
    /*
     * ⚠️ En multi le porteur est l'objet `multi`, le MÊME d'un match à
     * l'autre : sans ce second test, la série d'un match gagné entrait dans
     * la revanche, qui démarrait à pleine intensité sans l'avoir gagnée. Un
     * match neuf se reconnaît à son index de manche qui REDESCEND.
     */
    const idxMulti = porteur === multi ? multi.roundIndex() : -1;
    if (porteur !== porteurSerie || idxMulti < dernierIdxMulti) {
      porteurSerie = porteur;
      jeu.serie = 0;
    }
    dernierIdxMulti = idxMulti;
    scene.poseIntensite(tension ? palierTension(tension.manche, tension.grace).n : 0, tension ? jeu.serie : 0);
  }

  /*
   * LE MAINTIEN VALIDÉ SE SENT AU DOIGT : quand le cercle passe au vert, une
   * impulsion brève. C'est l'instant où lâcher devient juste, et c'est au
   * doigt — qui tient la pièce — qu'on le sent le mieux.
   */
  const gesteCourant = jeu.session || multiDraw ? gesteAffiche() : null;
  {
    const plein = gesteCourant?.kind === "hold" && gesteCourant.progres >= 1;
    if (plein && !maintienPleinDit) {
      maintienPleinDit = true;
      vibre(14);
    }
    if (!plein) maintienPleinDit = false;
  }

  /*
   * LA CONSIGNE CLAQUE à l'arrivée d'une manche, quand l'intensité l'a
   * gagné : un coup d'échelle, `transform` seul — la bande de la consigne ne
   * bouge pas d'un pixel (décision n°17).
   */
  {
    const r = jeu.session ? jeu.session.round : multiDraw?.round ?? null;
    if (r && r !== mancheClaquee) {
      mancheClaquee = r;
      if (scene.intensite >= 0.5) {
        const el = $("instr");
        el.classList.remove("a-claque");
        void el.offsetWidth;
        el.classList.add("a-claque");
      }
    }
  }

  // Le piège n'est révélé qu'une fois la manche perdue : le montrer pendant
  // qu'elle se joue reviendrait à donner la réponse.
  if (tuto?.manche) {
    /*
     * Le tutoriel se dessine AVANT la session parce qu'il n'y en a aucune.
     *
     * `ratio` reste indéfini au temps 3 : la barre de temps ne descend pas,
     * et c'est exactement ce qu'on promet à l'écran — « le chrono est
     * désactivé ». Au temps 5 elle descend, lentement, et c'est elle qui
     * valide en arrivant au bout.
     */
    const m = tuto.manche;
    // Carte « Raté » ouverte : l'horloge se fige là où elle s'est arrêtée.
    // LE PREMIER COUP : l'horloge n'a pas démarré, le cadre reste plein.
    const ecoule = mancheAttend(premierCoup, tuto.temps) ? 0 : (tuto.rate ? tuto.gel : now) - tuto.debut;
    const ratio = Math.min(1, ecoule / m.round.durationMs);
    hud.updateRound(m.round, ecoule, ratio);
    scene.draw({ round: m.round, rule: regleTuto(), now, ratio });
  } else if (tuto) {
    // La respiration entre deux temps : le terrain reste, vide.
    scene.draw({ round: null, rule: regleTuto(), now });
  } else if (jeu.session) {
    scene.draw({
      round: jeu.session.round,
      rule: jeu.session.rule,
      now,
      reveal: jeu.session.phase === "freeze" && !!jeu.session.round.trap,
      ratio: jeu.session.phase === "playing" ? jeu.session.ratio(now) : undefined,
      geste: gesteCourant,
    });
  } else if (multiDraw) {
    scene.draw({
      round: multiDraw.round,
      rule: multiDraw.rule,
      now,
      reveal: multiDraw.reveal,
      ratio: multiDraw.ratio,
      needs: multiDraw.needs,
      charges: multiDraw.charges,
      geste: gesteCourant,
    });
    multi.paintCursors(now, scene.fieldRect());
  } else if (!terrainMasque) {
    scene.draw({ round: null, rule: null, now });
  }
}
