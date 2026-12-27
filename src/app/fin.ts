/**
 * LA FIN D'UN RUN : ce qui s'enregistre, puis ce que l'écran en montre.
 */
import { DAILY_LENGTH, PACE_DEFAULT } from "../engine/difficulty";
import { ONE_RULES } from "../engine/rules";
import { tomorrowRule } from "../game/daily";
import * as PC from "../game/parcours";
import type { Position } from "../game/parcours";
import { exploitDuRun } from "../render/exploit";
import { actionsDeFin } from "../render/finactions";
import { TOUCH_ONLY } from "../appareil";
import { rafraichit } from "../compte";
import * as P from "../game/progress";
import { bump, claimAll, ensureDay, viewQuests } from "../game/quests";
import { ghostFinal } from "../game/replay";
import { vueDuJour } from "../render/jour";
import { MEILLEUR_CONNU } from "../render/but";
import { montreMicro } from "../render/micro";
import { lisRun } from "../game/echelle";
import { cleEntrainement, cleEscalade } from "../game/perfs";
import * as REC from "../game/recompenses";
import { relancePossible } from "../render/relance";
import { enfile, vide } from "../compte/file";
import { synchronise } from "../compte/revendication";
import { CHAINES, langue, nomDeRegle, t, traduisMotif } from "../i18n";
import { CATALOGUE_SOLO } from "../engine/instructions";
import { musicApi, sfx } from "../audio";
import { track } from "../analytics";
import { repeintChiffres } from "./adresses";
import { peintAvance } from "./cartes";
import { oublieRecordDuJour, renderPodium, traiteEnvois } from "./classement";
import { renderInvite } from "./compte";
import { jeu } from "./etat";
import { sendRanked } from "./mode-classe";
import { backHome, show } from "./navigation";
import { finNiveau } from "./parcours";
import { recordAvantRun, replay } from "./partie";
import { inviteSiPremiere, montreRelance } from "./relance";
import { $, appEl, hud } from "./socle";
import { proposeAvis, proposeInstall, proposeMesure } from "./sollicitations";
import { renderQuests } from "./solo";

/** Le niveau du dernier run terminé, figé à la fin. */
let niveauDuDernierRun: Position | null = null;

/*
 * CE QUE LE DERNIER RUN A ÉTÉ — retenu pour l'écran de fin et pour la carte.
 *
 * On fige la valeur au moment où le run se termine, comme `lastRun` fige
 * déjà le reste — « une valeur mémorisée doit l'être à un instant où l'on
 * sait ce qu'elle vaut ».
 */
export let avanceDuRun = 0;

export function finishRun(): void {
  if (!jeu.session?.end) return;
  jeu.piegeAffiche = false;
  appEl.classList.remove("piege-annonce");
  const { end, rule, mode } = jeu.session;
  // La manche fatale, pour la PREUVE de la carte de relance (lot C).
  const mortRound = jeu.session.round;
  const pace = jeu.session.pace;
  jeu.lastRun = { end, rule, mode, pace, seed: jeu.session.seed };
  // Les VRAIES règles de la pile, avant que la session ne soit libérée.
  const reglesTenues = jeu.session.reglesTenues;
  niveauDuDernierRun = jeu.niveauEnCours;
  /** Ce que le niveau du parcours a rapporté, s'il y en avait un. */
  let gainNiveau: PC.Gain | null = null;
  /** Les pièces de PARTIE de ce run (manches jouées), plafond du jour compris. */
  let piecesPartie = 0;
  let partiePlafonnee = false;
  /** Le COMBO du parcours après ce niveau (0 hors parcours). */
  let comboNiveau = 0;

  /** L'état de la règle AVANT ce run — voir la note dans la mutation. */
  let avant: P.RuleRecord | undefined;
  /** Le record de LA PILE avant ce run, en règles tenues — pour la carte de relance. */
  const pileAvant = P.load().records[cleEscalade(jeu.session?.cameleon)] ?? 0;

  const s = P.mutate((st) => {
    ensureDay(st, jeu.day);
    /*
     * « 0,25 PIÈCE PAR MANCHE JOUÉE » (kanban) — en tête de la mutation, avant
     * tout retour anticipé (l'escalade en a un) : chaque mode y a droit.
     * Jouées = tenues, plus la fatale. Plafond du jour : `game/recompenses.ts`.
     */
    const credit = REC.crediteParties(
      st.bourse,
      jeu.day,
      0,
      REC.QUARTS_PAR_MANCHE * REC.manchesJoueesSolo(end.score, end.cause !== "complete"),
    );
    st.bourse = credit.bourse;
    st.coins += credit.pieces;
    piecesPartie = credit.pieces;
    partiePlafonnee = credit.plafonne;
    /*
     * Ce que ce run apprend sur la règle, pour l'échelle de maîtrise.
     *
     * Tout se lit dans les MARQUES que le moteur produisait déjà — 🟩 propre,
     * 🟦 piège déjoué, 🟨 faute d'échauffement, 🟥 la mort. Rien n'a été ajouté
     * au moteur : une progression qui demande d'instrumenter le chemin chaud
     * est une progression qu'on paie à chaque manche.
     */
    /*
     * ⚠️ LA PHOTO D'AVANT, prise ICI et nulle part ailleurs.
     *
     * `majCarnet` remplace l'entrée : après elle, il n'y a plus aucun moyen de
     * savoir ce que ce run a fait avancer. Et c'est exactement la question à
     * laquelle l'écran de fin doit répondre — « qu'est-ce que je viens de
     * gagner ? ». Le score seul n'y répond pas : il dit ce qu'on a fait, pas ce
     * qu'on a acquis.
     */
    avant = st.encountered[rule.id] ? { ...st.encountered[rule.id]! } : undefined;
    /*
     * ⚠️ **UN NIVEAU DU PARCOURS NOURRIT SES ÉTOILES, JAMAIS CE QUI JUGE.**
     *
     * Il écrit `best` et `pieges` — des faits — et rien d'autre : ni
     * `parAllure`, ni `serie`, ni `sansFaute`, ni `recent`, ni le moindre
     * record. Sa longueur est bornée, son allure imposée, sa cadence forcée,
     * et ses premiers niveaux annoncent le piège : quinze manches là ne
     * prouvent pas ce que quinze manches en entraînement libre prouvent
     * (décision n°14). Le passage de `run` à `undefined` suffit à tout
     * suspendre d'un coup : `majCarnet` n'écrit ces champs QUE s'il le reçoit.
     */
    /*
     * ⚠️ **L'ESCALADE N'ÉCRIT PAS SA COMPOSÉE AU CARNET.**
     *
     * `session.rule` y rend la composée de la pile, dont l'identifiant est
     * « azur+pointe+voyelle+colosse ». Écrite telle quelle, elle créait une
     * entrée FANTÔME : absente du catalogue, donc invisible dans la collection,
     * mais bien comptée dans `Object.keys(s.encountered)` — le nombre de règles
     * rencontrées, la jauge du compte, le seuil « ce joueur connaît le jeu » de
     * l'accueil — et expédiée au compte, où elle occupait une place sur les 64
     * que `api/moi.ts` accepte. Une seule partie d'escalade suffisait.
     *
     * Ce qu'un run d'escalade prouve VRAIMENT, c'est qu'on a rencontré chacune
     * des règles tenues. On les inscrit donc une par une, sans rien d'autre :
     * ni `best` — un score d'escalade se compte en RÈGLES tenues, pas en
     * manches, et le poser sous une règle le rendrait incomparable au reste —
     * ni les pièges, qu'on ne saurait pas attribuer entre quatre règles.
     */
    if (mode === "escalade") {
      for (const r of reglesTenues) {
        st.encountered[r.id] = P.majCarnet(st.encountered[r.id], 0, false, 0, undefined);
      }
    }

    /*
     * ⚠️ **LES COMPTEURS DE QUÊTES PASSENT AVANT TOUTE SORTIE DE MODE.**
     *
     * Rapporté : « j'ai déjoué des pièges mais ma to-do list ne s'est pas mise
     * à jour dans l'escalade, alors que ça me le valide en entraînement ». Bug
     * introduit au commit précédent : le retour anticipé de l'escalade — posé
     * pour empêcher sa règle COMPOSÉE d'entrer au carnet — sautait du même coup
     * les cinq `bump`, qui sont plus bas dans la fonction.
     *
     * Or ils ne dépendent d'aucun mode : un piège déjoué est un piège déjoué,
     * une manche tenue est une manche tenue. Les remonter ici les met hors de
     * portée du prochain `return` qu'on ajoutera — et il y en aura un.
     */
    bump(st, "runs", 1);
    bump(st, "traps", end.trapsSurvived);
    bump(st, "rounds", end.score);
    bump(st, "best", end.score, "max");
    if (!end.usedKeyboard) bump(st, "noKey", end.score, "max");

    // Un niveau du parcours est un run borné : il n'écrit ni record ni case
    // d'échelle (décision n°14), seulement des faits.
    const surPalier = jeu.niveauEnCours !== null;
    /*
     * ⚠️ ET ON S'ARRÊTE LÀ POUR L'ESCALADE.
     *
     * Sans ce retour, la ligne d'en dessous réécrirait `st.encountered` sous
     * l'identifiant de la COMPOSÉE, et le fantôme reviendrait par la porte
     * qu'on vient de fermer. Le reste de la mutation — `recent`, les records
     * d'entraînement — ne la concerne pas davantage : un score d'escalade se
     * compte en RÈGLES tenues, pas en manches, et sa clé de comparabilité est
     * `cleEscalade`, jamais celle d'une règle.
     */
    if (mode === "escalade") {
      st.recent = [...st.recent, end.score].slice(-5);
      P.inscritRecord(st, cleEscalade(jeu.session!.cameleon), jeu.session!.paliers);
      return;
    }

    st.encountered[rule.id] = P.majCarnet(
      st.encountered[rule.id],
      end.score,
      end.cleared,
      end.trapsSurvived,
      surPalier ? undefined : { allure: pace, ...lisRun(end.marks) },
    );
    if (jeu.niveauEnCours) {
      /*
       * LES ÉTOILES : les vies restantes si le niveau est franchi. Un maximum
       * case par case — un essai moins bon n'efface rien — et seules les
       * étoiles NOUVELLES rapportent des pièces.
       */
      gainNiveau = PC.enregistreEssai(
        st.encountered[rule.id]!.etoiles,
        jeu.niveauEnCours.niveau,
        PC.etoilesDeLEssai(end.cleared, end.vies),
      );
      st.encountered[rule.id]!.etoiles = gainNiveau.cases;
      /*
       * LE COMBO (kanban) : des niveaux franchis d'affilée sans perdre de vie
       * multiplient ce que celui-ci rapporte, jusqu'à ×2. Il ne multiplie que
       * des étoiles NEUVES : rejouer un niveau déjà plein ne rapporte toujours
       * rien, donc le combo ne fabrique pas de boucle sur le 1-1.
       */
      st.comboNiveaux = REC.comboApres(st.comboNiveaux, end.cleared, PC.VIES_NIVEAU - end.vies);
      comboNiveau = st.comboNiveaux;
      gainNiveau = { ...gainNiveau, pieces: REC.piecesAvecCombo(gainNiveau.pieces, comboNiveau) };
      st.coins += gainNiveau.pieces;
    } else {
      // `recent` calibre la quête de performance et la médiane de l'écran de
      // fin. Un niveau borné la ferait mentir.
      st.recent = [...st.recent, end.score].slice(-5);
    }

    if (mode === "daily") {
      /*
       * LE MEILLEUR DES ESSAIS, jamais le dernier.
       *
       * `st.daily = {…}` écrasait le score : avec trois essais, un second run
       * raté aurait effacé un bon premier. C'est la même loi que le carnet et
       * que la fusion des comptes — un maximum, jamais une affectation.
       *
       * Et surtout, le SERVEUR fait déjà ça : `posePerf` améliore et ne
       * remplace pas. Garder le dernier ici ferait afficher à la carte SOLO un
       * chiffre différent de celui du classement, pour le même joueur et le
       * même jour.
       */
      st.daily = P.majJour(st.daily, jeu.day, end.score, end.cleared);
      // AVOIR JOUÉ suffit à la quête de présence ; TERMINER reste un exploit et
      // se compte à part. Voir la note de `game/quests.ts`.
      bump(st, "dailyPlayed", 1);
      if (end.cleared) bump(st, "dailyCleared", 1);
      // Idempotent par jour : `touchStreak` sort sans rien faire quand
      // `lastDay` est déjà aujourd'hui, donc trois essais ne triplent rien.
      P.touchStreak(st, jeu.day);
    } else {
      /*
       * ⚠️ CHAQUE ALLURE INSCRIT SON RECORD, sous SA clé.
       *
       * `inscritRecord` existait — avec sa clé de comparabilité, sa loi du
       * maximum et sa passerelle vers le compte — et n'était appelée de NULLE
       * PART. `s.records` n'était donc rempli que par une fusion de compte,
       * jamais en jouant. Du code mort qui ressemblait à une fonctionnalité
       * livrée, la même famille que `changeIdentite`.
       *
       * Ça n'a commencé à mordre qu'hier : l'allure par défaut d'un joueur neuf
       * est passée à DÉBUT, donc son `bestTraining` — qui ne s'écrit qu'à
       * l'allure de référence — ne bougeait plus jamais. Il n'avait aucun
       * record, sur aucun écran.
       */
      // ⚠️ Un palier n'inscrit AUCUN record : il est plafonné, donc son score
      // n'est pas un score mais une cible atteinte. Poser 50 comme record
      // d'entraînement à × 0,8 comparerait deux épreuves différentes.
      if (!surPalier) P.inscritRecord(st, cleEntrainement(pace), end.score);
      if (pace === PACE_DEFAULT && !surPalier) {
        // Un record obtenu en DÉCOUVERTE ne se compare pas à un record obtenu
        // en RAPIDE. `bestTraining` reste l'allure de référence et rien
        // d'autre : trois écrans et la passerelle du compte en dépendent.
        st.bestTraining = Math.max(st.bestTraining, end.score);
      }
    }
  });

  /*
   * Le run du jour part en file, compte ou pas.
   *
   * Sans compte, il ATTEND — et c'est ce qui rend l'invitation honnête : si le
   * joueur en crée un dans la foulée, ce run-là est enregistré. Lui promettre
   * d'enregistrer une performance déjà perdue serait la promesse rompue la
   * plus facile à commettre ici.
   *
   * Seul le run du jour : c'est le seul mode dont deux résultats se comparent
   * (même graine, même règle pour tout le monde). Voir api/perf.ts.
   */
  if (mode === "daily" && !jeu.challenge) {
    const duree = jeu.session.log.length ? jeu.session.log[jeu.session.log.length - 1]!.t : 0;
    enfile({
      mode: "daily",
      jour: jeu.day,
      inputs: jeu.session.log,
      pose: Date.now(),
      valeur: end.score,
      valeur2: duree,
      // Les MÊMES critères que `regleJouableIci` et que le tirage de `Session`.
      capacites: { clavier: !TOUCH_ONLY, maintien: !TOUCH_ONLY, encre: !P.load().daltonien, lettres: !TOUCH_ONLY },
      catalogue: CATALOGUE_SOLO,
    });
    /*
     * Le run qui vient de finir a pu prendre la tête du classement : la valeur
     * en mémoire n'est plus sûre, on la jette. Sans cela, l'accueil continuait
     * d'annoncer le record d'avant — y compris quand c'est le joueur lui-même
     * qui venait de le battre, ce qui est le pire moment pour se taire.
     */
    oublieRecordDuJour();
    /*
     * ⚠️ **LE PODIUM SE REPEINT UNE FOIS LE SCORE PARTI, PAS AVANT.**
     *
     * Rapporté deux fois : « le record ne s'actualise pas dans le classement
     * exactement au moment où je termine la run ». C'était une COURSE, et elle
     * était perdue d'avance : `vide()` envoie la performance au serveur, et
     * `renderPodium` allait lire `?a=top` dans la foulée — donc presque
     * toujours AVANT que le POST n'ait abouti. L'écran de fin affichait le
     * classement d'il y a une seconde, celui qui ne contient pas encore le run
     * qu'on vient de faire.
     *
     * On attend donc l'envoi. `vide()` rend une promesse ; on la suit, et on ne
     * repeint que si le joueur est encore sur cet écran-là.
     *
     * ⚠️ Un échec ne repeint rien, et c'est juste : hors ligne ou sans compte,
     * le score n'est PAS au classement, et l'y afficher serait un mensonge que
     * le prochain chargement démentirait.
     *
     * `traiteEnvois` dit un refus au joueur et force le rechargement du
     * classement dès qu'un run est accepté.
     */
    /*
     * ⚠️ LE JETON D'ABORD. Un onglet resté ouvert plus d'une journée porte un
     * jeton périmé : l'envoi partait avec lui, se faisait refuser, et le
     * joueur lisait « non enregistré » sous un compte pourtant affiché. On
     * renouvelle (sans rien faire s'il est frais), PUIS on envoie.
     */
    void rafraichit()
      .then(() => vide())
      .then((r) => {
        traiteEnvois(r);
        repeintChiffres();
      });
  }

  /*
   * Le compte apprend ce qui vient de se passer.
   *
   * Sans cet appel, rien de ce qui est joue APRES la connexion ne quitte
   * l'appareil : la revendication ne passe qu'une fois. C'est le bug rapporte
   * apres deploiement — « la serie et le carnet ne se conservent pas ».
   *
   * Non attendu, et sans consequence s'il echoue : la fusion est une union et
   * un maximum, donc le prochain run, ou la prochaine ouverture, rattrapera.
   * On repeint quand elle revient : c'est l'écran visible qui lisait encore
   * les chiffres d'avant.
   */
  void synchronise().then(() => {
    repeintChiffres();
  });

  track("run_end", {
    mode,
    rule: rule.id,
    score: end.score,
    cause: end.cause,
    cleared: end.cleared,
    traps: end.trapsSurvived,
  });

  const claimedBefore = P.load().quests.claimed.length;
  const gained = claimGains();
  const claimedAfter = P.load().quests.claimed;
  const fraiches = claimedAfter.slice(claimedBefore);
  for (const id of fraiches) track("quest_complete", { quest: id });
  renderQuests("overQuests", fraiches);

  // LE PARCOURS a son propre écran : des étoiles, une carte, une suite.
  if (niveauDuDernierRun && gainNiveau) {
    finNiveau(niveauDuDernierRun, gainNiveau, end, rule, avant === undefined, gained + piecesPartie, comboNiveau);
    return;
  }

  /*
   * L'issue se voit avant de se lire.
   *
   * « TENU » et « ÉLIMINÉ » s'affichaient au même gris, dans le même cadre :
   * il fallait lire le mot pour savoir comment le run s'était terminé. C'est
   * l'écran qu'on voit le plus souvent en solo, et le seul qui dise si l'on a
   * réussi. La classe porte l'issue jusqu'à la feuille de style, qui colore la
   * tête entière — le mot reste le même, il n'est plus seul à le dire.
   */
  const ancien = recordAvantRun;
  const battu = !jeu.challenge && mode !== "ranked" && ancien > 0 && end.score > ancien;
  const verdict = $("verdict");
  $("over").classList.toggle("is-win", end.cleared);
  $("over").classList.toggle("is-record", battu);
  verdict.classList.toggle("is-win", end.cleared);
  verdict.textContent = battu
    ? t("finBattu")
    : end.cleared
      ? t("finTenu")
      : end.cause === "macro"
        ? t("finRegleEnfreinte")
        : mode === "daily"
          ? t("finRompu")
          : t("finElimine");
  // Le motif vient du moteur, donc en français canonique : c'est ici, au
  // dernier moment, qu'il passe dans la langue du joueur.
  $("because").textContent = traduisMotif(end.reason);
  /*
   * En escalade, le titre est le nombre de RÈGLES tenues, pas de manches.
   *
   * C'est ce qui fait du mode autre chose qu'une variante : « 18 manches » ne
   * veut rien dire hors contexte, « j'ai tenu 3 règles » est un plafond, et un
   * plafond se compare et se raconte. Le taux de partage est à 0 % — c'est
   * peut-être exactement ce qui lui manquait. Le compte de manches reste
   * dessous, il n'est pas perdu.
   */
  const paliers = mode === "escalade" ? jeu.session.paliers : 0;
  $("tally").textContent = String(mode === "escalade" ? paliers : end.score);
  $("tallyLabel").textContent =
    mode === "escalade"
      ? t("finReglesTenues")(paliers, end.score)
      : end.cleared
        ? t("finSansFaute")
        : mode === "daily"
          ? t("finSurTotal")(DAILY_LENGTH)
          : t("finManchesTenues");
  renderMarks($("marks"), end.marks);

  /*
   * LES TROIS REPERES — ce qui transforme un nombre en resultat.
   *
   * « 23 » ne dit rien tout seul : ni si c'est bien, ni si l'on progresse. La
   * maquette le situe entre TON RECORD, TA MEDIANE et le MEILLEUR CONNU, et
   * c'est le bon triptyque — le premier dit le progres, le second l'ordinaire,
   * le troisieme l'horizon.
   *
   * ⚠️ Le record montre celui d'AVANT ce run, photographie au lancement
   * (`recordAvantRun`) : afficher celui d'apres reviendrait, quand on vient de
   * le battre, a se comparer a soi-meme et a n'annoncer aucun progres.
   *
   * La mediane vient des cinq derniers runs — `recent`, deja tenu pour la quete
   * de performance. Elle se tait sous trois runs : une mediane sur deux valeurs
   * n'est pas une mediane, c'est la moyenne de deux hasards.
   */
  const recents = s.recent;
  const triees = [...recents].sort((a, b) => a - b);
  const mediane = triees.length >= 3 ? triees[Math.floor(triees.length / 2)]! : null;
  const morceaux: string[] = [];
  /*
   * ⚠️ Chaque repere se TAIT quand il n'a rien a dire.
   *
   * « TON RECORD · 0 » a un joueur qui n'a pas encore de record ne le situe
   * pas : il lui apprend qu'il part de zero, au moment precis ou il vient de
   * jouer. Meme raison pour la mediane sous trois runs. Le meilleur connu,
   * lui, existe toujours — c'est l'horizon, pas une donnee personnelle.
   */
  /*
   * L'EXPLOIT — et le repère qu'il REMPLACE.
   *
   * Un run qui bat le record ne doit pas afficher « TON RECORD · 23 » sous
   * « TU AS BATTU TON RECORD » : les deux lignes se contredisent à un
   * centimètre d'intervalle, et la seconde a déjà dit le chiffre. Le bandeau
   * prend donc la place du repère plutôt que de s'y ajouter.
   *
   * ⚠️ Trois modes n'ont PAS de record personnel à battre, et aucun pour la
   * même raison — voir `render/exploit.ts`. Le calcul est là-bas, pur et
   * testé ; ici on ne fait que peindre ce qu'il décide.
   */
  const comparable =
    mode !== "daily" && niveauDuDernierRun === null && !jeu.challenge && mode !== "ranked";
  const exploit = exploitDuRun(end.score, recordAvantRun, comparable);
  const boiteEx = $("exploit");
  boiteEx.classList.toggle("hidden", exploit.id === "rien");
  if (exploit.id !== "rien") {
    $("exploitTitre").textContent =
      exploit.id === "record" ? t("finRecordTitre") : t("finEgaleTitre");
    $("exploitAncien").textContent = t("finRecordAncien")(exploit.ancien);
    // Vide sur un record ÉGALÉ : « +0 » se lirait comme un progrès nul, alors
    // que refaire son meilleur score n'en est pas un et n'est pas un échec.
    $("exploitAvance").textContent =
      exploit.avance > 0 ? t("finRecordAvance")(exploit.avance) : "";
  }

  if (recordAvantRun > 0 && exploit.id === "rien") {
    morceaux.push(t("finReperRecord")(recordAvantRun));
  }
  if (mediane !== null) morceaux.push(t("finReperMediane")(mediane));
  morceaux.push(t("finReperMeilleur")(MEILLEUR_CONNU.score));
  $("reperes").textContent = morceaux.join(" · ");
  // La carte de partage reprend l'écart : elle n'a pas à le recalculer, deux
  // jugements finiraient par diverger.
  avanceDuRun = exploit.avance;

  /*
   * LA LEGENDE DE LA FRISE.
   *
   * La frise etait la seule surface du jeu a ne dire son affaire QUE par la
   * teinte — le mode motifs lui avait deja donne des silhouettes, mais rien ne
   * disait ce que chacune veut dire. On la nomme, avec la meme silhouette que
   * la frise juste au-dessus.
   *
   * Seules les marques PRESENTES sont legendees : une legende qui annonce une
   * chute sur un run sans faute decrit un autre run que celui qu'on vient de
   * jouer.
   */
  const vues = new Set(end.marks);
  const leg: string[] = [];
  for (const [m, cle] of [
    ["🟩", "finLegTenue"],
    ["🟦", "finLegPiege"],
    ["🟨", "finLegFaute"],
    ["🟥", "finLegChute"],
  ] as const) {
    if (vues.has(m)) leg.push(`${SILHOUETTE[m]!.glyphe} ${t(cle)}`);
  }
  $("marksLegende").textContent = leg.join("   ");

  const reward = $("reward");
  /*
   * Les pièces du run : les quêtes, puis la partie (manches jouées). Le
   * plafond du jour se DIT quand il a mordu — sinon un joueur qui enchaîne
   * croirait que le jeu a cessé de compter.
   */
  const lignesPieces = [
    gained > 0 ? t("quetesValidees")(gained) : "",
    piecesPartie > 0 ? t("piecesPartie")(piecesPartie) : "",
    partiePlafonnee ? t("piecesPlafond") : "",
  ].filter(Boolean);
  reward.classList.toggle("hidden", lignesPieces.length === 0);
  reward.textContent = lignesPieces.join(" · ");

  const box = $("rankResult");
  if (mode === "ranked") {
    void sendRanked(jeu.session!.seed, rule.id, jeu.session!.log);
  } else {
    box.classList.add("hidden");
  }

  const teaser = $("teaser");
  if (jeu.challenge) {
    const target = ghostFinal(jeu.challenge);
    const won = end.score > target;
    const tie = end.score === target;
    teaser.innerHTML = `DUEL<b></b>`;
    teaser.querySelector("b")!.textContent = won
      ? t("defiGagne")(end.score, target)
      : tie
        ? t("defiEgalite")(target)
        : t("defiPerdu")(end.score, target);
    if (won) sfx.win();
  } else if (mode === "daily") {
    // « DEMAIN » était écrit en dur : en ASCII pur, le filet à accents ne le
    // voyait pas, et l'écran de fin anglais le gardait en français.
    teaser.innerHTML = `<span></span><b></b>`;
    teaser.querySelector("span")!.textContent = CHAINES[langue()]["solo.demain"] ?? "DEMAIN";
    const demain = tomorrowRule(jeu.day);
    teaser.querySelector("b")!.textContent = nomDeRegle(demain.id, demain.name);
    teaser.classList.remove("hidden");
  } else {
    /*
     * La serie a sa TUILE (voir `bilan`) : la redire en phrase ferait deux
     * lignes pour un chiffre, sur l'ecran le plus charge du jeu.
     */
    teaser.classList.add("hidden");
  }

  /*
   * LE BILAN EN TROIS TUILES — quetes, serie, carnet.
   *
   * Les trois grandeurs qu'un run fait bouger en dehors du score, et les seules
   * que le joueur suit d'une partie a l'autre. Elles etaient dispersees : les
   * quetes en liste, la serie en phrase, le carnet nulle part — il fallait
   * quitter l'ecran pour savoir ou l'on en etait de la collection.
   *
   * ⚠️ Des CHIFFRES, pas des barres : trois jauges cote a cote se comparent
   * alors qu'elles ne mesurent pas la meme chose. « 5 / 16 » et « 4 J » ne
   * vivent pas sur la meme echelle.
   */
  const quetes = viewQuests(s, jeu.day);
  const quetesFaites = quetes.filter((q) => q.done).length;
  const carnetVues = ONE_RULES.filter((r) => !!s.encountered[r.id]).length;
  const bilan = $("bilan");
  bilan.innerHTML = "";
  for (const [valeur, libelle] of [
    [`${quetesFaites}/${quetes.length}`, t("bilanQuetes")],
    [t("finJours")(P.serieVivante(s, jeu.day)), t("bilanSerie")],
    [`${carnetVues}/${ONE_RULES.length}`, t("bilanCarnet")],
  ] as const) {
    const cel = document.createElement("div");
    cel.className = "bilan__cel";
    cel.innerHTML = `<b class="bilan__val"></b><span class="bilan__lab"></span>`;
    cel.querySelector<HTMLElement>(".bilan__val")!.textContent = valeur;
    cel.querySelector<HTMLElement>(".bilan__lab")!.textContent = libelle;
    bilan.appendChild(cel);
  }

  // Un duel se rejoue à volonté : c'est la même partie, la comparaison reste
  // valable. Le run du jour, lui, reste à un seul essai.
  /*
   * REJOUER reste ouvert tant qu'un essai demeure.
   *
   * C'est le seul endroit où les trois essais se vivent : proposer de revenir
   * demain juste après un run raté à quatre manches était la fin de partie la
   * plus fréquente du jeu, et la plus décourageante.
   */
  /*
   * CE QUE L'ÉCRAN PROPOSE — décidé une fois, dans `render/finactions.ts`.
   *
   * Cinq boutons s'affichaient en toutes circonstances, et seuls deux
   * changeaient d'état.
   */
  const essaisRestants = mode === "daily" ? vueDuJour(s, jeu.day).restants : 0;
  const actes = actionsDeFin({
    mode,
    duel: !!jeu.challenge,
    essaisRestants,
    duelPossible: end.splits.length >= 3,
  });

  const again = $<HTMLButtonElement>("btnAgain");
  again.disabled = actes.bloquee;
  again.textContent =
    actes.principale === "matchSuivant"
      ? t("goMatchSuivant")
      : actes.principale === "revanche"
        ? t("goRevanche")
        : actes.principale === "demain"
          ? t("goReviensDemain")
          : // « · R » est un raccourci CLAVIER : au doigt, c'est du bruit.
            TOUCH_ONLY
            ? t("goRejouer").replace(/\s*·\s*R$/, "")
            : t("goRejouer");

  $("btnShare").classList.toggle("hidden", !actes.partage);
  $("btnShareCarte").classList.toggle("hidden", !actes.partage);
  $("btnDuel").classList.toggle("hidden", !actes.duel);
  $("btnShareCarte").textContent = t("finCarte");

  /*
   * L'invitation à enregistrer.
   *
   * Posée APRÈS les boutons, donc après `btnAgain` : elle ne doit ni décaler
   * ni retarder l'action évidente de cet écran, qui est de relancer.
   */
  const recordBattu = battu;
  // Le bandeau de mesure d'abord, une seule fois dans la vie du joueur ; il
  // fait céder l'invitation au compte pour ce run-là.
  const mesureDemandee = proposeMesure();
  // L'avis cède au bandeau de mesure, et l'invitation au compte cède aux deux :
  // une seule sollicitation par écran.
  const avisDemande = proposeAvis(mesureDemandee);
  // L'installation cède aux deux, et l'invitation au compte cède aux trois.
  const installDemande = proposeInstall(mesureDemandee || avisDemande);
  renderInvite(end.score, recordBattu, mesureDemandee || avisDemande || installDemande);
  renderPodium(mode);
  /*
   * ⚠️ NI « CE QUE CE RUN A FAIT AVANCER », NI « RÈGLE DÉCOUVERTE » EN ESCALADE.
   *
   * Les deux blocs décrivent l'échelle de maîtrise d'UNE règle. L'escalade en
   * tient jusqu'à quatre : en désigner une serait arbitraire, et leur passer la
   * composée revenait à afficher une carte qui n'existe pas — l'image morte
   * rapportée au playtest. Ils se taisent, comme le podium se tait plutôt que
   * de montrer un cadre vide.
   */
  const avance =
    mode === "escalade"
      ? { franchi: false, nom: "" }
      : peintAvance(rule, avant, s, pace, end.score);
  if (mode === "escalade") {
    $("avance").classList.add("hidden");
    $("decouverte").classList.add("hidden");
  }

  hud.hideStamp();
  hud.setRule(null);
  /*
   * ⚠️ **LA MUSIQUE S'ARRÊTE AVEC LE RUN, PAS AVEC L'ÉCRAN.**
   *
   * Rapporté : « la musique dans le mode escalier continue même lorsque le
   * palier est fini ». Elle ne s'arrêtait que dans `backHome()`, c'est-à-dire
   * quand on QUITTE — donc elle courait sur tout l'écran de fin, et sur le
   * suivant si l'on relançait. Le défaut se voit surtout sur un palier, qui se
   * termine net à sa cible au lieu de s'achever sur une mort.
   *
   * Elle accompagne une partie ; il n'y a plus de partie.
   */
  musicApi.stop();

  /*
   * LA CARTE DE RELANCE, ou l'écran de fin — voir `render/relance.ts`.
   *
   * Tout ce qui précède a été écrit de la même façon dans les deux cas :
   * l'écran de fin est PRÊT, seul son affichage est repoussé derrière BILAN.
   * Dès qu'il a quelque chose à donner, il passe devant.
   */
  const aDonner =
    mesureDemandee ||
    avisDemande ||
    installDemande ||
    fraiches.length > 0 ||
    avance.franchi ||
    !$("decouverte").classList.contains("hidden");
  const etatMort = {
    mode,
    duel: !!jeu.challenge,
    niveau: niveauDuDernierRun !== null,
    termine: end.cleared,
    essaisRestants,
    aDonner,
  };
  if (relancePossible(etatMort)) {
    // La carte se pose sur le terrain FIGÉ, bandeau compris : sans la règle,
    // il n'y restait qu'un tiret orphelin (vu à 390 × 844).
    hud.setRule(rule);
    montreRelance({
      score: mode === "escalade" ? paliers : end.score,
      ancien: mode === "escalade" ? pileAvant : recordAvantRun,
      pile: mode === "escalade",
      jour: mode === "daily",
      essaisRestants,
      motif: traduisMotif(end.reason),
      preuve: { round: mortRound, ruleId: rule.id, reason: end.reason },
    });
    inviteSiPremiere(end.score);
    return;
  }
  show("over");
  inviteSiPremiere(end.score);
  if (avance.franchi) {
    montreMicro({
      kind: "maitrise",
      eyebrow: t("microMaitrisee"),
      nom: avance.nom,
      quoi: t("microMaitriseQuoi"),
      stop: true,
      ms: 2400,
    });
  }
}

function claimGains(): number {
  let gained = 0;
  P.mutate((st) => {
    gained = claimAll(st, jeu.day);
  });
  return gained;
}

/**
 * Silhouette de chaque marque, pour le mode motifs.
 *
 * La frise est la seule surface du jeu qui ne dit son affaire QUE par la
 * couleur : quatre carrés, aucune autre marque. Et 🟩 contre 🟥, c'est
 * exactement la paire rouge-vert.
 *
 * Les marques du MODÈLE ne changent pas : elles partent telles quelles dans le
 * texte de partage, où les carrés de couleur sont la convention et où l'on ne
 * contrôle pas la police d'arrivée. Seul l'affichage de l'écran de fin gagne
 * une silhouette — et il garde la couleur, qui reste l'information première
 * pour qui la perçoit.
 */
const SILHOUETTE: Record<string, { glyphe: string; classe: string }> = {
  "🟩": { glyphe: "●", classe: "mark--ok" },
  "🟦": { glyphe: "◆", classe: "mark--trap" },
  "🟨": { glyphe: "▲", classe: "mark--grace" },
  "🟥": { glyphe: "✕", classe: "mark--dead" },
};

/**
 * Écrit la frise dans son conteneur.
 *
 * Hors mode motifs, rien ne change : un simple texte, comme avant. En mode
 * motifs, chaque manche devient un élément pour porter sa silhouette — d'où le
 * passage par le DOM plutôt que par `textContent`.
 */
function renderMarks(host: HTMLElement, marks: string[]): void {
  if (!P.load().daltonien) {
    host.textContent = marksToString(marks);
    return;
  }
  host.innerHTML = "";
  const montre = marks.length <= 24 ? marks : [...marks.slice(0, 12), "…", ...marks.slice(-11)];
  for (const m of montre) {
    const el = document.createElement("span");
    const s = SILHOUETTE[m];
    el.className = "mark" + (s ? ` ${s.classe}` : "");
    el.textContent = s ? s.glyphe : m;
    host.appendChild(el);
  }
}

/** 🟩 réussite · 🟦 piège déjoué · 🟨 échauffement · 🟥 fin */
export function marksToString(marks: string[]): string {
  if (marks.length <= 24) return marks.join("");
  return marks.slice(0, 12).join("") + " … " + marks.slice(-11).join("");
}
$("btnAgain").addEventListener("click", () => replay());
$("btnHome").addEventListener("click", () => backHome());
