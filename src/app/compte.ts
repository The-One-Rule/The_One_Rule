/**
 * L'ÉCRAN DU PROFIL ET DU COMPTE, et ce que le compte fait au démarrage.
 */
import { ONE_RULES } from "../engine/rules";
import { dayIndex } from "../game/daily";
import {
  classementDuJour,
  compte,
  connexion,
  deconnexion,
  estConnecte,
  fournisseurs,
  mesPerfs,
  rafraichit,
  sessionRecuperable,
  supprimeCompte,
} from "../compte";
import type { EtatCarte } from "../render/carte";
import * as P from "../game/progress";
import { vide } from "../compte/file";
import { cercle } from "../compte/amis";
import { rendProfil } from "../profil";
import { appareilAMoi, revendiqueSiNecessaire, signeAffiche, synchronise } from "../compte/revendication";
import { glyphSvg } from "../net/glyph";
import { t } from "../i18n";
import { sfx } from "../audio";
import { track } from "../analytics";
import { repeintChiffres } from "./adresses";
import { majPastilleAmis } from "./amis";
import { etatDeRegle } from "./cartes";
import { rafraichitClassement, traiteEnvois } from "./classement";
import { jeu } from "./etat";
import { monScoreDuJour, rafraichitJour } from "./jour";
import { backHome, show } from "./navigation";
import { multi } from "./salon";
import { $ } from "./socle";

/**
 * Les fournisseurs branchés sur ce déploiement, relevés une fois.
 *
 * `null` = pas encore demandé, `[]` = comptes indisponibles. La distinction
 * compte : tant qu'on ne sait pas, on ne montre RIEN. Proposer d'enregistrer
 * une performance sur un déploiement sans comptes serait une promesse rompue,
 * et c'est le piège de confiance le plus facile à commettre ici.
 */
let fournisseursDispo: string[] | null = null;
/** Refusée une fois, l'invitation ne revient pas de la session. */
let inviteEcartee = false;

const nomFournisseur = (f: string): string =>
  f === "google" ? t("cptGoogle") : f === "discord" ? t("cptDiscord") : f.toUpperCase();

export async function chargeFournisseurs(): Promise<string[]> {
  if (fournisseursDispo === null) fournisseursDispo = await fournisseurs();
  return fournisseursDispo;
}

export const comptesPossibles = (): boolean => (fournisseursDispo?.length ?? 0) > 0;

function ligneCompte(quoi: string, valeur: string, signe?: string): HTMLElement {
  const el = document.createElement("div");
  el.className = "account__ligne";
  el.innerHTML = `<span class="account__quoi"></span><span class="account__valeur"></span>`;
  el.querySelector<HTMLElement>(".account__quoi")!.textContent = quoi;
  const cible = el.querySelector<HTMLElement>(".account__valeur")!;
  // Le signe est du SVG que nous produisons ; le texte, lui, vient du joueur
  // et n'est jamais injecté en HTML. Voir tests/invariants-compte.test.ts.
  if (signe) cible.innerHTML = signe;
  cible.appendChild(document.createTextNode(valeur));
  return el;
}

/** Le numéro de la dernière peinture du compte : une réponse d'une peinture passée se jette. */
let peintureCompte = 0;

export function renderCompte(): void {
  const peinture = ++peintureCompte;
  rafraichitJour();
  const s = P.load();
  const c = compte();
  const connecte = c !== null;

  $("compteAnon").classList.toggle("hidden", connecte);
  $("compteConnecte").classList.toggle("hidden", !connecte);
  // La porte des amis : là où les comptes existent. Anonyme, l'écran des
  // amis dit lui-même comment se connecter.
  void chargeFournisseurs().then(() => {
    $("btnProfilAmis").classList.toggle("hidden", !comptesPossibles());
    majPastilleAmis(jeu.cercleAmis);
  });
  // Rouvrir l'écran DÉSARME la suppression : une confirmation qui survit à une
  // sortie et un retour n'est plus une confirmation.
  suppressionArmee = false;
  $("compteDanger").classList.add("hidden");
  $("btnCompteSupprimer").textContent = t("compteSupprimer");
  /*
   * CONNECTE : le NOM est le titre, et il n'y en a pas deux.
   *
   * Un « MON COMPTE » pose au-dessus de « PIERRE » repete la meme chose deux
   * fois et repousse d'autant les chiffres, qui sont ce qu'on vient voir. Le
   * titre et le chapo ne servent donc que l'etat ANONYME, ou il faut d'abord
   * dire a quoi sert un compte.
   */
  $("compteTitre").classList.toggle("hidden", connecte);
  $("compteLede").classList.toggle("hidden", connecte);
  $("compteTitre").textContent = connecte ? t("compteTitreConnecte") : t("compteTitreAnonyme");

  /*
   * La REPARTITION de la collection, et une case par regle.
   *
   * C'est la meme jauge que la barre laterale du carnet : un seul objet a
   * apprendre, et il dit la meme chose aux deux endroits.
   */
  const etats = ONE_RULES.map((r) => etatDeRegle(r, s.encountered[r.id]));
  // ⚠️ Pas `compte` : ce nom est deja celui de l'etat du COMPTE, importe de
  // `./compte`. Le masquer ici cassait `c.pseudo` vingt lignes plus bas.
  const combien = (e: EtatCarte): number => etats.filter((x) => x === e).length;
  const jaugeCpt = $("cptJauge");
  jaugeCpt.innerHTML = "";
  for (const e of etats) {
    const i = document.createElement("i");
    if (e !== "verrouillee") {
      i.className = `est-${e === "parfaite" ? "parfaite" : e === "maitrisee" ? "maitrisee" : "decouverte"}`;
    }
    jaugeCpt.appendChild(i);
  }
  $("cptRepartition").textContent = t("cptRepartition")(
    combien("parfaite"),
    combien("maitrisee"),
    combien("decouverte") + combien("encours"),
    combien("verrouillee"),
  );

  /** Une cellule de la grille de chiffres — quatre faits, aucun jugement. */
  const grille = (hote: HTMLElement, cellules: ReadonlyArray<readonly [string, string]>): void => {
    hote.innerHTML = "";
    for (const [valeur, label] of cellules) {
      const cel = document.createElement("div");
      cel.className = "cpt__cel";
      cel.innerHTML = `<b class="cpt__val"></b><span class="cpt__lab"></span>`;
      cel.querySelector<HTMLElement>(".cpt__val")!.textContent = valeur;
      cel.querySelector<HTMLElement>(".cpt__lab")!.textContent = label;
      hote.appendChild(cel);
    }
  };

  const vues = ONE_RULES.filter((r) => !!s.encountered[r.id]).length;
  const maitriseesN = combien("maitrisee") + combien("parfaite");
  const monRecord = P.recordDeSonAllure(s);

  /*
   * LE PROFIL D'ABORD — il existe sans compte (décision n°12). Le nom vient
   * de l'appareil, qui est aussi ce que le salon reçoit ; celui du jeton ne
   * sert que si l'appareil n'en a pas encore.
   */
  rendProfil();
  $("profilNom").textContent = s.ranked.name || c?.pseudo || t("cptSansNom");
  $("profilVia").textContent = connecte ? t("cptConnecte") : t("profilLocal");
  // La section COMPTE se tait entière quand ce déploiement n'en a pas.
  $("profilCompte").classList.toggle("hidden", !connecte && !comptesPossibles());

  if (connecte) {
    $("compteLede").textContent = t("cptEnregistre");
    /*
     * ⚠️ Le FOURNISSEUR n'est pas affiché, et c'est un manque assumé.
     *
     * La maquette montre « CONNECTÉ · GOOGLE », mais le jeton ne porte pas le
     * fournisseur : `EtatCompte` a le pseudo, le glyphe et la péremption, rien
     * de plus. L'afficher demanderait une revendication de plus dans le JWT —
     * donc de toucher aussi le serveur de salons, qui le vérifie. Deviner
     * serait pire que se taire.
     */
    grille($("cptGrille"), [
      [String(monRecord), t("cptMeilleur")],
      [`${vues} / ${ONE_RULES.length}`, t("cptRegleCarnet")],
      [String(maitriseesN), t("cptMaitrisees")],
      [t("cptEnJours")(P.serieVivante(s, jeu.day)), t("cptSerieEnCours")],
    ]);

    /*
     * LE RUN DU JOUR est le seul resultat OPPOSABLE a quelqu'un d'autre.
     *
     * C'est la decision n°14 rendue visible : ce qui est opposable est REJOUE
     * par le serveur, le reste est une declaration de l'appareil. Le badge ne
     * parait donc que si le serveur a bien rejoue ce run — sinon on affiche le
     * score sans le presenter comme une preuve.
     */
    const mienDuJourHaut = monScoreDuJour(s);
    $("cptJourVal").textContent = mienDuJourHaut != null
      ? t("cptJourFait")(mienDuJourHaut)
      : t("cptJourRien");
    $("cptJourNote").textContent = "";
    $("cptOpposable").classList.add("hidden");
    void classementDuJour(jeu.day).then((cl) => {
      if (jeu.screen !== "compte" || !cl || peinture !== peintureCompte) return;
      const moi = cl.moi ?? cl.top?.find((e) => e.moi) ?? null;
      if (!moi) return;
      $("cptJourNote").textContent = t("cptJourRang")(moi.rang);
      $("cptOpposable").classList.remove("hidden");
    });

    const hote = $("compteIdentite");
    hote.innerHTML = "";
    hote.appendChild(ligneCompte(t("cptCarnet"), t("cptRegles")(vues, ONE_RULES.length)));
    hote.appendChild(
      ligneCompte(t("cptSerie"), t("cptJours")(P.serieVivante(s, jeu.day))),
    );
    /*
     * ⚠️ UNE SEULE SOURCE POUR « TON RECORD ».
     *
     * La grille du haut lit `recordDeSonAllure`. Cette ligne lisait
     * `s.bestTraining` — l'allure de référence, où un joueur à DÉBUT a 0
     * alors que son vrai record est 40. Le libellé ne nomme pas l'allure
     * de référence, donc ce n'est pas le chiffre de `bestTraining`.
     */
    hote.appendChild(ligneCompte(t("cptRecordEntrainement"), t("cptManches")(monRecord)));

    /*
     * L'historique des runs du jour, chargé après coup.
     *
     * Il vient du serveur et il est VÉRIFIÉ : chaque ligne a été rejouée par
     * `verifyRun`, le score n'est pas celui que le navigateur a annoncé. C'est
     * la seule chose de cet écran qui soit opposable à quelqu'un d'autre — et
     * c'est aussi ce qui rendra un classement possible sans repartir de faits
     * invérifiables. Ne pas le confondre avec les trois lignes du dessus, qui
     * sont des affirmations de l'appareil.
     */
    const jourDemande = jeu.day;
    void mesPerfs().then((perfs) => {
      // L'écran se peint deux fois (local, puis après la synchro) : sans ce
      // numéro, chaque peinture ajoutait ses lignes et l'historique doublait.
      if (jeu.screen !== "compte" || jourDemande !== jeu.day || peinture !== peintureCompte) return;
      /*
       * ⚠️ ON NE GARDE QUE LE RUN DU JOUR, et les deux lignes le disent.
       *
       * Elles comptaient et comparaient TOUTES les performances, tous modes
       * confondus, sous des intitules qui annoncent « RUN DU JOUR ». La table
       * ne contient aujourd'hui que du run du jour — `enfile` n'enregistre que
       * ce mode — donc rien ne se voyait ; mais le jour ou l'entrainement y
       * entrerait, l'ecran aurait affiche un record d'entrainement sous
       * l'etiquette du jour. C'est le chiffre faux que `render/but.ts` existe
       * pour interdire, laisse en clair a deux lignes de la mention qui dit
       * qu'on ne melange pas les epreuves.
       *
       * ⚠️ L'ÉCART SE CALCULE CONTRE LA PERF DU MÊME JOUR, jamais le max
       * de carrière. Un 40 d'hier sous « meilleur run du jour » à côté d'un
       * 12 d'aujourd'hui est le même chiffre faux, juste déplacé.
       */
      const duJour = perfs.filter((p) => p.mode === "daily");
      if (!duJour.length) return;
      hote.appendChild(ligneCompte(t("cptRunsEnregistres"), `${duJour.length}`));
      const aujourdHui = duJour.filter((p) => p.jour === jourDemande);
      if (!aujourdHui.length) return;
      const meilleur = aujourdHui.reduce((m, p) => (p.valeur > m.valeur ? p : m));
      hote.appendChild(ligneCompte(t("cptMeilleurRun"), t("cptManches")(meilleur.valeur)));
      /*
       * ⚠️ ET ON SIGNALE L'ECART AVEC LE CHIFFRE LOCAL.
       *
       * C'est exactement ce que Pierre a vu : « 34 aujourd'hui » plus haut sur
       * le meme ecran — son score LOCAL — et « meilleur run du jour : 23 »
       * ici, qui vient du serveur. Sans cette ligne, les deux chiffres se
       * contredisent en silence et le joueur conclut que le classement est
       * casse.
       */
      const mienDuJour = monScoreDuJour(P.load()) ?? 0;
      if (mienDuJour > meilleur.valeur) {
        hote.appendChild(ligneCompte(t("cptEcart"), t("cptEcartQuoi")));
      }
    });
    return;
  }

  /*
   * ANONYME : le titre porte SON chiffre.
   *
   * « GARDE CE 31 » dit ce qu'un compte sert a faire ; « cree un compte » ne
   * dit que ce qu'on lui demande. Et sans chiffre — un joueur qui n'a encore
   * rien fait — la promesse porte sur la progression plutot que sur un zero.
   */
  $("compteTitre").textContent =
    monRecord > 0 ? t("cptGarde")(monRecord) : t("cptGardeRien");
  /*
   * ⚠️ Trois libelles COURTS ici, longs dans la grille du connecte.
   *
   * L'anonyme les met sur UNE rangee — mesure a 375 px : « MEILLEUR SCORE » et
   * « REGLES AU CARNET » repliaient la troisieme cellule sur sa propre ligne.
   * C'est la quatrieme fois que ce projet paie un libelle long dans une barre
   * segmentee ; le remede est toujours de raccourcir le mot, pas la barre.
   */
  grille($("cptGrilleAnon"), [
    [String(monRecord), t("cptCourtRecord")],
    [String(vues), t("cptCourtCartes")],
    [t("cptEnJours")(P.serieVivante(s, jeu.day)), t("cptCourtSerie")],
  ]);
  $("compteLede").textContent = t("cptSansCompte");

  /*
   * La raison d'un retour raté, montrée plutôt qu'avalée.
   *
   * `litRetourConnexion` efface le fragment de l'URL dès qu'il l'a lu — c'est
   * nécessaire, un jeton n'a rien à faire dans une barre d'adresse. Mais quand
   * le retour ÉCHOUE, ça effaçait aussi la seule trace exploitable, et il ne
   * restait plus que « ça ne marche pas ». Les trois causes ne se réparent
   * pas au même endroit, donc les distinguer vaut le peu de place que ça prend.
   */
  const RAISONS: Record<string, string> = {
    annule: t("cptErrAnnule"),
    echec: t("cptErrEchange"),
    etat_invalide: t("cptErrExpire"),
    banni: t("cptErrSuspendu"),
    indisponible: t("cptErrNonConfig"),
  };
  $("compteQuoi").textContent = t("cptCeQuiSerait");

  const rangee = $("compteFournisseurs");
  rangee.innerHTML = "";
  for (const f of fournisseursDispo ?? []) {
    const b = document.createElement("button");
    b.className = "btn";
    b.textContent = nomFournisseur(f);
    b.addEventListener("click", () => {
      track("compte_start", { f });
      sfx.ui();
      connexion(f);
    });
    rangee.appendChild(b);
  }
  const err = $("compteErr");
  const vide = (fournisseursDispo ?? []).length === 0;
  const refus =
    jeu.retourCompte.quoi === "refus"
      ? (RAISONS[jeu.retourCompte.code] ?? t("cptErrRetour")(jeu.retourCompte.code))
      : "";
  err.classList.toggle("hidden", !vide && !refus);
  err.textContent = refus || (vide ? t("compteIndispo") : "");
}

/**
 * Le bouton PROFIL de la barre haute : ton visage et ton nom.
 *
 * Il était masqué tant que ce déploiement n'avait pas de comptes. Or l'écran
 * est devenu un PROFIL — photo, carte, nom et signe — qui se tient sans
 * compte : le masquer cachait la photo à tout le monde, ce qui est exactement
 * le défaut rapporté. Le bouton est donc toujours là ; c'est la section
 * COMPTE, dans l'écran, qui se tait sans fournisseur.
 */
export function peintBoutonProfil(): void {
  const s = P.load();
  const b = $("btnTopCompte");
  b.classList.remove("hidden");
  const visage = document.createElement("span");
  visage.className = "topprofil__visage";
  visage.setAttribute("aria-hidden", "true");
  if (s.profil.photo) {
    const img = document.createElement("img");
    img.src = s.profil.photo;
    img.alt = "";
    visage.appendChild(img);
  } else {
    visage.innerHTML = glyphSvg(signeAffiche(s), 22);
  }
  const nom = document.createElement("span");
  nom.className = "topprofil__nom";
  nom.textContent = s.ranked.name || t("profilTop");
  b.replaceChildren(visage, nom);
  b.setAttribute("aria-label", t("profilTop"));
}

export async function ouvreCompte(): Promise<void> {
  await chargeFournisseurs();
  /*
   * Doctrine n°12 : un échec réseau n'empêche PAS d'afficher. On peint
   * local tout de suite, on repeint quand `synchronise()` revient — si
   * l'on est encore sur cet écran.
   */
  rafraichitJour();
  renderCompte();
  show("compte");
  await synchronise();
  if (jeu.screen === "compte") renderCompte();
}

/**
 * L'invitation de l'écran de fin.
 *
 * Elle ne s'affiche que quand les trois conditions sont réunies : les comptes
 * existent, le joueur n'en a pas, et il y a quelque chose à perdre. Sans la
 * troisième, l'invitation serait une réclame ; avec elle, c'est une
 * information.
 */
export function renderInvite(score: number, record: boolean, mesureDemandee = false): void {
  const boite = $("compteInvite");
  const montrer =
    !mesureDemandee &&
    comptesPossibles() &&
    !estConnecte() &&
    // Jeton périmé mais renouvelable : on ne demande PAS de se reconnecter à
    // quelqu'un qui l'est déjà — on renouvelle, en arrière-plan.
    !sessionRecuperable() &&
    !inviteEcartee &&
    score > 0;
  boite.classList.toggle("hidden", !montrer);
  if (!montrer) return;

  // Le CHIFFRE, pas la fonctionnalité. « Créer un compte » est abstrait ;
  // « ce 23 » ne l'est pas.
  const texte = $("compteInviteText");
  texte.innerHTML = record ? t("cptRecordLocal") : t("cptManchesLocal");
  texte.querySelector("b")!.textContent = String(score);
  track("compte_invite", { score, record });
}
$("btnCompteBack").addEventListener("click", () => backHome());
$("btnCompteInvite").addEventListener("click", () => {
  // Ouvrir l'écran vaut acceptation de l'invitation : elle ne réapparaîtra
  // plus de la session, qu'on aille au bout ou non. Une invitation qui
  // revient à chaque run est une réclame.
  inviteEcartee = true;
  sfx.ui();
  void ouvreCompte();
});
/**
 * Suppression en deux temps.
 *
 * Le premier clic dit exactement ce qui disparaît, le second l'exécute. Un
 * bouton destructeur qui agit au premier clic est une trappe — et celui-ci
 * est le seul geste irréversible de tout le jeu.
 */
let suppressionArmee = false;
$("btnCompteSupprimer").addEventListener("click", () => {
  const danger = $("compteDanger");
  const bouton = $<HTMLButtonElement>("btnCompteSupprimer");
  sfx.ui();
  if (!suppressionArmee) {
    suppressionArmee = true;
    danger.classList.remove("hidden");
    danger.textContent = t("cptSupprimerAvert1") + t("cptSupprimerAvert2");
    bouton.textContent = t("compteConfirmer");
    return;
  }
  bouton.disabled = true;
  void supprimeCompte().then((fait) => {
    bouton.disabled = false;
    if (!fait) {
      danger.textContent = t("compteSuppressionKo");
      return;
    }
    // Le lien local part avec le compte : cet appareil redevient anonyme, et
    // il pourra revendiquer à nouveau s'il se rattache un jour ailleurs.
    P.mutate((st) => {
      st.compte.revendiquePar = null;
      st.compte.glyphe = null;
    });
    suppressionArmee = false;
    bouton.textContent = t("compteSupprimer");
    danger.classList.add("hidden");
    renderCompte();
  });
});

/*
 * CHANGER DE NOM — depuis le compte, sur l'écran qui sait déjà le faire.
 *
 * Rapporté par Pierre : « impossible de changer nom après connexion ». Deux
 * défauts se cachaient derrière, et le second est le pire :
 *
 * 1. le nom n'était saisissable QUE sur le chemin du multijoueur, donc un
 *    joueur solo qui se connectait arrivait avec un pseudo VIDE — vérifié en
 *    production, le classement rendait `{"rang":1,"pseudo":"",…}` ;
 * 2. `changeIdentite` existait, avec sa route serveur complète, et n'était
 *    appelée de NULLE PART.
 *
 * On rouvre l'écran NOM ET SIGNE du multi plutôt que d'en bâtir un second :
 * deux champs de nom finiraient par diverger, et c'est là que vivent déjà la
 * grille des signes et la limite de quatorze caractères.
 */
$("btnCompteNom").addEventListener("click", () => {
  sfx.ui();
  // On repasse par `ouvreCompte` plutôt que de rappeler `show` : c'est le
  // point d'entrée unique de cet écran, et `tests/invariants-compte` vérifie
  // qu'il le reste — le compte ne doit jamais s'ouvrir autrement que par un
  // clic délibéré.
  multi.ouvreIdentite(() => void ouvreCompte());
});

$("btnCompteQuitter").addEventListener("click", () => {
  deconnexion();
  P.mutate((st) => {
    // La progression LOCALE reste : se déconnecter n'est pas se punir. Seul
    // le lien avec le compte s'efface — et avec lui le droit de revendiquer à
    // nouveau depuis cet appareil, qui a déjà donné ce qu'il avait.
    st.compte.glyphe = null;
  });
  sfx.ui();
  renderCompte();
});

/**
 * Ce que le compte doit faire au démarrage, en tâche de fond.
 *
 * TOUT est asynchrone et rien n'est attendu : l'accueil s'affiche, le lien
 * d'invitation s'ouvre, la partie se lance. Une panne de compte ne doit
 * jamais retarder d'une frame le chemin « code/lien → rejoindre → jouer ».
 */
export async function demarreCompte(): Promise<void> {
  try {
    await rafraichit();
    await chargeFournisseurs();
    // Le bouton de compte dépend de ce qu'on vient d'apprendre : l'accueil a
    // déjà été peint sans lui, il faut le repeindre — et l'écran d'arrivée
    // n'est pas forcément l'accueil (adresse `/solo`, `/compte`, `/classement`).
    repeintChiffres();

    if (!estConnecte()) return;

    /*
     * La revendication.
     *
     * On la tente à CHAQUE ouverture et pas seulement au retour de connexion :
     * un aller-retour raté ne doit pas coûter sa progression à quelqu'un, et
     * elle est idempotente — union et maximum de bout en bout. Le marquage
     * `compte.revendiquePar` fait qu'elle ne s'exécute réellement qu'une fois.
     */
    const issue = await revendiqueSiNecessaire();
    if (issue.quoi === "faite") {
      track("compte_lie", { neuf: jeu.retourCompte.quoi === "connecte" });
    } else if (issue.quoi === "deja") {
      // Appareil déjà rattaché : la synchronisation fait monter ce qui a été
      // joué depuis, et descendre ce que les autres appareils ont ajouté. Elle
      // sait aussi ne RIEN faire monter depuis l'appareil d'un autre.
      await synchronise();
    }
    /*
     * Une perf du jour VÉRIFIÉE dit qu'au moins un essai a été consommé.
     *
     * Les agrégats peuvent porter `essais: 0` à côté d'un score (champ
     * ajouté après). Sur un navigateur neuf, ça rendait trois essais
     * alors que l'autre appareil affichait « 0 / 3 ».
     */
    const jour = dayIndex();
    const perfs = await mesPerfs();
    const preuve = perfs.find((p) => p.mode === "daily" && p.jour === jour);
    if (preuve && appareilAMoi()) P.mutate((st) => P.posePreuveDuJour(st, jour, preuve.valeur));
    // Ce qui attendait dans la file part maintenant : un run joué hors ligne,
    // ou joué avant que le compte n'existe.
    traiteEnvois(await vide());
    // Se connecter change ce que le classement peut nous dire — ne serait-ce que
    // pour marquer notre propre ligne — et un run en attente vient peut-etre
    // d'entrer dans la table.
    await rafraichitClassement(true);
    repeintChiffres();
    // Les demandes d'ami en attente allument la pastille du profil : une
    // demande qu'on ne voit pas est une demande qui pourrit. Un seul appel au
    // démarrage, jamais sur un chemin de jeu (n°12).
    void cercle().then((c) => {
      if (!c) return;
      jeu.cercleAmis = c;
      majPastilleAmis(c);
    });
  } finally {
    jeu.compteBootFini = true;
  }
}
