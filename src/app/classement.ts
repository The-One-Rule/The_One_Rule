/**
 * LE CLASSEMENT DU JOUR : le podium, le mur des records, l'envoi des runs.
 */
import { PACE_CHOICES, PACE_DEFAULT, PACE_LABELS } from "../engine/difficulty";
import { ruleOfDay } from "../game/daily";
import { TOUCH_ONLY } from "../appareil";
import { classementDuJour, estConnecte } from "../compte";
import * as P from "../game/progress";
import type { Mode } from "../game/session";
import { vueDuJour } from "../render/jour";
import { montreToast } from "../render/micro";
import { cleEntrainement, cleEscalade } from "../game/perfs";
import { estRefusReel } from "../compte/file";
import type { Resultat } from "../compte/file";
import { lignesRecords } from "../game/murRecords";
import { glyphFromIndex, glyphSvg } from "../net/glyph";
import { nomAllure, nomDeRegle, t } from "../i18n";
import { sfx } from "../audio";
import { track } from "../analytics";
import { peintBut } from "./accueil";
import { openBrief } from "./brief";
import { chargeFournisseurs, comptesPossibles } from "./compte";
import { jeu } from "./etat";
import type { ScreenId } from "./etat";
import { monScoreDuJour, rafraichitJour } from "./jour";
import { show } from "./navigation";
import { nomDeRegleId } from "./parcours";
import { $ } from "./socle";
import { renderSolo } from "./solo";

/**
 * LE PODIUM DU JOUR, sur l'écran de fin.
 *
 * Il ne paraît qu'après un RUN DU JOUR — c'est le seul mode dont deux
 * résultats se comparent, puisque tout le monde y joue la même graine et la
 * même règle.
 *
 * ⚠️ IL SE TAIT PLUTÔT QUE DE MONTRER UN CADRE VIDE. Un déploiement sans
 * comptes, un réseau coupé, une base lente ou simplement personne qui a encore
 * joué aujourd'hui : dans tous ces cas `classementDuJour` rend `null` ou une
 * liste vide, et l'écran n'affiche rien. Un tableau vide se lirait comme un
 * chargement raté, et le joueur n'a rien à réparer.
 *
 * Il est appelé sans être attendu : l'écran de fin s'affiche tout de suite, le
 * podium s'y ajoute quand il arrive. Le faire attendre retarderait le seul
 * écran que le joueur veut voir vite — celui qui dit REJOUER.
 */
export function renderPodium(mode: Mode): void {
  if (mode !== "daily") {
    $("podium").classList.add("hidden");
    return;
  }
  peintPodium("podium", "over");
}

/**
 * Le podium, dans le conteneur demandé.
 *
 * Deux écrans l'affichent — la fin d'un run du jour, et le mur des records —
 * et un rendu écrit deux fois finit par diverger. Le conteneur porte donc son
 * identifiant en préfixe (`podiumListe`, `murPodiumListe`), et l'écran attendu
 * garde la garde contre une réponse qui arrive après un changement d'écran.
 *
 * @param quoi l'identifiant du bloc, aussi préfixe de ses enfants
 * @param ecran l'écran sur lequel la réponse a encore un sens
 */
function peintPodium(quoi: string, ecran: ScreenId): void {
  const boite = $(quoi);
  boite.classList.add("hidden");
  const enfant = (n: string): string => (quoi === "podium" ? `podium${n}` : `${quoi}${n}`);

  const jourDemande = jeu.day;
  void classementDuJour(jourDemande).then((c) => {
    // L'écran a pu changer, ou le joueur relancer, pendant l'appel : on ne
    // peint que si l'on est encore là où on a demandé.
    if (!c || jeu.screen !== ecran || jourDemande !== jeu.day) return;
    if (!c.top.length) return;

    $(enfant("Titre")).textContent = t("podiumTitre")(TOUCH_ONLY);
    const liste = $(enfant("Liste"));
    liste.innerHTML = "";
    for (const e of c.top) {
      const li = document.createElement("li");
      li.className = "podium__ligne" + (e.moi ? " is-moi" : "");
      li.innerHTML =
        `<span class="podium__rang"></span>` +
        `<span class="podium__glyphe"></span>` +
        `<span class="podium__nom"></span>` +
        `<span class="podium__score"></span>`;
      li.querySelector<HTMLElement>(".podium__rang")!.textContent = t("rangEme")(e.rang);
      li.querySelector<HTMLElement>(".podium__glyphe")!.innerHTML = glyphSvg(
        glyphFromIndex(e.glyphe),
        16,
      );
      // `textContent` et jamais `innerHTML` : un pseudo vient d'un joueur.
      li.querySelector<HTMLElement>(".podium__nom")!.textContent = e.pseudo || t("cptSansNom");
      li.querySelector<HTMLElement>(".podium__score")!.textContent = String(e.valeur);
      liste.appendChild(li);
    }

    /*
     * La ligne du dessous dit ce qui manque, pas ce qui va bien : hors du
     * podium on lit son rang, sans compte on lit comment y entrer, et sur le
     * podium on ne lit rien de plus — la ligne accentuée l'a déjà dit.
     */
    const moi = $(enfant("Moi"));
    moi.textContent = c.moi
      ? t("podiumRang")(c.moi.rang, c.moi.valeur)
      : estConnecte()
        ? ""
        : t("podiumAbsent");
    boite.classList.remove("hidden");
  });
}

/**
 * LE MUR DES RECORDS.
 *
 * Le podium existait, mais il ne paraissait que sur l'écran de FIN, après un
 * run du jour. Or 106 joueurs sur 139 n'ont jamais lancé une partie : ils ne
 * l'ont donc jamais vu, et c'est justement à eux qu'il servirait. Le porter
 * là où l'on décide de jouer est le levier nommé dans la mémoire du dépôt.
 *
 * ⚠️ AUCUNE INFRASTRUCTURE INVENTÉE. Trois sources, toutes existantes :
 * `vueBut` pour le record à battre et son épreuve, `recordDeSonAllure` pour
 * celui du joueur, et `classementDuJour` pour le podium — la même route que
 * l'écran de fin. Rien d'autre n'est affiché, parce que rien d'autre n'est
 * vrai.
 */
export function renderClassement(): void {
  rafraichitJour();
  const s = P.load();
  // On peint tout de suite avec ce qu'on a, on repeint quand le podium répond.
  void rafraichitClassement();

  /* --- LE RUN DU JOUR : la même épreuve pour tout le monde --- */
  const regle = ruleOfDay(jeu.day);
  $("murJourTitre").textContent = t("murJourTitre");
  $("murJourRegle").textContent = nomDeRegle(regle.id, regle.name);
  const vj = vueDuJour(s, jeu.day);
  const mien = monScoreDuJour(s);
  $("murJourMien").textContent = t("murJourMien")(mien, vj.restants);
  $<HTMLButtonElement>("btnMurJouer").disabled = vj.restants <= 0;

  /* --- TES RECORDS : chaque ligne dit son épreuve --- */
  const parAllure = new Map<number, number>();
  for (const v of PACE_CHOICES) {
    const r = Math.max(s.records[cleEntrainement(v)] ?? 0, v === PACE_DEFAULT ? s.bestTraining : 0);
    parAllure.set(v, r);
  }
  const parRegle = new Map<string, number>();
  for (const [id, rec] of Object.entries(s.encountered)) parRegle.set(id, rec.best);
  const lignes = lignesRecords({
    jour: mien,
    parAllure,
    pile: s.records[cleEscalade()] ?? 0,
    parRegle,
  });
  const liste = $("murRecords");
  liste.replaceChildren();
  for (const l of lignes) {
    const li = document.createElement("li");
    li.className = "records__ligne records__ligne--" + l.quoi;
    const quoi = document.createElement("span");
    quoi.className = "records__quoi";
    quoi.textContent =
      l.quoi === "jour"
        ? t("recordJour")
        : l.quoi === "allure"
          ? t("recordAllure")(nomAllure(l.cle as number, PACE_LABELS[l.cle as number] ?? String(l.cle)))
          : l.quoi === "pile"
            ? t("recordPile")
            : nomDeRegleId(l.cle as string);
    const val = document.createElement("b");
    val.className = "records__val";
    val.textContent = String(l.valeur);
    const unite = document.createElement("span");
    unite.className = "records__unite";
    unite.textContent = l.quoi === "pile" ? t("recordUnitePile") : t("recordUnite");
    li.append(quoi, val, unite);
    liste.appendChild(li);
  }
  $("murRecordsVide").classList.toggle("hidden", lignes.length > 0);

  peintPodium("murPodium", "classement");
  // Les amis ont leur écran : le mur n'en garde qu'une porte, qui se tait
  // sans comptes au déploiement comme le podium.
  void chargeFournisseurs().then(() => {
    $("btnMurAmis").classList.toggle("hidden", !comptesPossibles());
  });
}

/**
 * LE RECORD DU RUN DU JOUR, tenu une fois pour la session.
 *
 * Il vient du classement — donc vérifié par le serveur, qui a rejoué le
 * journal — et il change chaque jour. C'est la meilleure cible qu'on puisse
 * donner : vivante, opposable, et bien plus atteignable qu'un record de tous
 * les temps.
 */
export let recordDuJour: number | null = null;
/** Horodatage du dernier appel ABOUTI — voir `rafraichitClassement`. */
let recordDuJourVu = 0;
/** La demande EN VOL, partagee — voir `rafraichitClassement`. */
let demandeClassement: Promise<void> | null = null;
/** La relance forcée qui attend derrière elle, s'il y en a une. */
let demandeSuivante: Promise<void> | null = null;

/**
 * Au-dela de ce delai, le classement est redemande a l'ouverture d'un ecran
 * qui l'affiche. Trente secondes : assez court pour qu'un run qu'on vient de
 * poser apparaisse en revenant, assez long pour qu'aller-retourner entre deux
 * ecrans ne fasse pas une requete par clic.
 */
const FRAICHEUR_CLASSEMENT_MS = 30_000;

/**
 * ⚠️ CE QUE LE SERVEUR A FAIT DU RUN, DIT AU JOUEUR.
 *
 * SYMPTOME RAPPORTE : « les records des run du jour ne sont toujours pas
 * synchronises, un joueur a fait 40 mais le systeme ne s'est pas mis a jour ».
 * Sa capture le montre : « 34 aujourd'hui » a l'ecran — son score LOCAL — et
 * « meilleur run du jour : 23 » juste en dessous, qui vient du serveur.
 *
 * Les deux chemins d'echec de la soumission etaient MUETS. Un refus 4xx
 * faisait jeter l'entree de la file sans laisser de trace, et un
 * `enregistre: false` revenait dans une reponse 200 que personne ne lisait.
 * Un score pouvait donc se perdre sans que ni le joueur ni nous ne puissions
 * le savoir — et une perte silencieuse ne se signale pas, donc ne se corrige
 * jamais.
 *
 * On ne cache plus rien : accepte, on rafraîchit le classement ; un vrai
 * refus (4xx, journal invalide, jour trop ancien), on le DIT. Un 200
 * `enregistre: false` — `posePerf` n'améliore pas — est silencieux : ce
 * n'est pas une perte, le meilleur est déjà en base. On rafraîchit quand
 * même le classement pour l'afficher.
 */
export function traiteEnvois(resultats: readonly Resultat[]): void {
  if (!resultats.length) return;
  const perdus = resultats.filter(estRefusReel);
  for (const r of perdus) {
    track("perf_refusee", { raison: r.refus ?? "?", score: r.score });
  }
  if (perdus.length) {
    montreToast(t("perfRefusee"), perdus[0]!.refus ?? "", 3200);
  }
  /*
   * Un run accepté rend le classement faux. Un 200 `enregistre: false`
   * aussi : le meilleur est déjà en base, et c'est LUI qu'il faut afficher.
   * Un vrai refus (4xx), lui, n'a rien posé.
   */
  if (resultats.some((r) => r.enregistre || !estRefusReel(r))) {
    void rafraichitClassement(true);
  }
}

/**
 * ⚠️ LE CLASSEMENT SE REDEMANDE. IL NE SE DEMANDAIT QU'UNE FOIS.
 *
 * SYMPTOME RAPPORTE : « le classement ne se met pas a jour, ni pour le compte
 * ni pour le classement ».
 *
 * LA CAUSE, exactement : l'ancien code posait un drapeau
 * `recordDuJourDemande` a la PREMIERE peinture de l'accueil et ne le levait
 * jamais. Or la condition etait `recordDuJour === null && !demande` — donc
 * quand la reponse revenait VIDE, ce qui est le cas tous les matins avant que
 * quiconque ait joue, le cache restait nul ET le drapeau restait pose. Plus
 * aucune demande de toute la session.
 *
 * Enchainement vecu : on ouvre le jeu le matin, personne n'a joue, on joue son
 * run du jour, il part au serveur, il est accepte — et l'accueil continue
 * d'afficher « PERSONNE N'A ENCORE JOUE » et le mur son repli d'entrainement,
 * jusqu'au rechargement de la page.
 *
 * Et le MUR ne demandait rien du tout : il lisait ce cache sans jamais le
 * remplir, donc il n'affichait le classement que si l'accueil l'avait obtenu
 * avant lui.
 *
 * `force` sert aux evenements qui RENDENT le cache faux : une performance
 * acceptee, une connexion. La fraicheur sert au reste.
 */
export async function rafraichitClassement(force = false): Promise<void> {
  if (!force && Date.now() - recordDuJourVu < FRAICHEUR_CLASSEMENT_MS) return;
  /*
   * ⚠️ ON PARTAGE LA PROMESSE EN VOL, on ne pose pas un booleen.
   *
   * Mesure : avec un simple drapeau, trois ouvertures du mur produisaient
   * CINQ requetes, par paires a 1 et 3 ms d'ecart. Un booleen leve dans un
   * `finally` ne protege pas de deux entrees dans le meme lot de
   * microtaches — et repeindre l'ecran rappelle la fonction, donc les
   * occasions ne manquent pas.
   *
   * Rendre la promesse elle-meme fait attendre le second appelant au lieu de
   * lancer une seconde requete, et la fraicheur mesure alors quelque chose de
   * vrai.
   */
  if (demandeClassement) {
    if (!force) return demandeClassement;
    // ⚠️ Une demande FORCÉE veut l'état d'APRÈS (un run vient d'être accepté) :
    // celle en vol est partie avant lui. Une seule relance, derrière elle.
    demandeSuivante ??= demandeClassement.then(() => {
      demandeSuivante = null;
      return rafraichitClassement(true);
    });
    return demandeSuivante;
  }
  demandeClassement = (async () => {
    const c = await classementDuJour(jeu.day);
    // ⚠️ On note l'heure meme quand la reponse est VIDE : sans compte
    // configure elle le sera toujours, et redemander a chaque peinture
    // enverrait une requete par changement d'ecran pour rien.
    recordDuJourVu = Date.now();
    const top = c?.top?.[0]?.valeur ?? null;
    recordDuJour = top !== null && top > 0 ? top : null;
    // On repeint l'ecran qui l'affiche, et lui seul.
    if (jeu.screen === "home") peintBut(monScoreDuJour(P.load()), recordDuJour);
    else if (jeu.screen === "classement") renderClassement();
  })().finally(() => {
    demandeClassement = null;
  });
  return demandeClassement;
}

/**
 * Jette le record du jour en memoire pour qu'il soit redemande.
 *
 * Appele apres un run du jour : c'est le seul moment ou la valeur affichee peut
 * etre devenue fausse, puisque le run qu'on vient de finir a pu prendre la tete.
 * Le rechargement lui-meme n'a pas lieu ici — il se fera au prochain rendu de
 * l'accueil, la ou il ne retarde rien.
 */
export function oublieRecordDuJour(): void {
  recordDuJour = null;
  recordDuJourVu = 0;
}
$("btnMurBack").addEventListener("click", () => {
  sfx.ui();
  renderSolo();
  show("solo");
});
$("btnMurJouer").addEventListener("click", () => {
  sfx.ui();
  // Le RUN DU JOUR : c'est l'epreuve du podium juste au-dessus. Envoyer vers
  // l'entrainement proposerait de battre un chiffre dans un autre mode, ce que
  // tout ce module existe pour interdire.
  openBrief("daily");
});
