/**
 * L'ACCUEIL : la vitrine du nouveau venu, le run du jour, l'objectif, les portes.
 */
import { etatVitrine } from "../render/vitrine";
import { DAILY_ESSAIS } from "../engine/difficulty";
import * as P from "../game/progress";
import { vueDuJour } from "../render/jour";
import { vueBut } from "../render/but";
import { appliqueLangue, estLang, langue, t, TEXTES } from "../i18n";
import type { Lang } from "../i18n";
import { ECRITS } from "../i18n-parcours";
import { setEnabled, setMusicEnabled, sfx } from "../audio";
import { track } from "../analytics";
import { appliqueSkin } from "./boutique";
import { openBrief } from "./brief";
import { renderCodex } from "./cartes";
import { rafraichitClassement, recordDuJour, renderClassement } from "./classement";
import { peintBoutonProfil } from "./compte";
import { jeu } from "./etat";
import { monScoreDuJour, rafraichitJour } from "./jour";
import { show } from "./navigation";
import { joueLaSuite, refuseSiFerme, renderParcours } from "./parcours";
import { appliqueMotifs } from "./reglages";
import { multi } from "./salon";
import { $, hud } from "./socle";
import { renderSolo } from "./solo";
import { estNouveau } from "./tutoriel";

/**
 * LA VITRINE DE L'ARRIVÉE (maquette 1a) — voir `render/vitrine.ts`.
 *
 * Elle remplace le mode attract à l'écran : une démo ÉCRITE, la même pour
 * tout le monde, qui montre le piège. Peinte par la boucle de jeu, en
 * `transform` seulement pour ce qui bouge, et les textes ne sont réécrits que
 * quand ils changent — une propriété réécrite à l'identique invalide quand même.
 */
let vitrineDebut = 0;
let vitrineCle = "";
/** La langue a changé : la vitrine repeindra ses mots à la prochaine image. */
export function oublieVitrine(): void {
  vitrineCle = "";
}
/*
 * Créée UNE fois : une `MediaQueryList` est vivante, `.matches` suit le
 * réglage du système. L'appeler à chaque image allouait un objet et
 * réévaluait la requête 60 fois par seconde — `matchMedia` ressortait au
 * profil de l'accueil (23 ms sur 1,5 s, processeur ×4).
 */
const MOUVEMENT_REDUIT = typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion: reduce)") : null;
export function peintVitrine(now: number): void {
  if (document.visibilityState === "hidden") return;
  if (!vitrineDebut) vitrineDebut = now;
  const reduit = MOUVEMENT_REDUIT?.matches ?? false;
  // Mouvement réduit : la scène se FIGE sur l'instant qui dit tout — la main
  // au-dessus du rouge, qui n'y touche pas.
  const e = etatVitrine(reduit ? 4300 : now - vitrineDebut);
  const ch = ECRITS[langue()];
  const cle = `${langue()}|${e.manche}|${e.badge}|${e.bleuPris}|${e.appui}`;
  if (cle !== vitrineCle) {
    vitrineCle = cle;
    $("vitConsigne").textContent = ch[e.demande === "bleu" ? "vitrine.bleu" : "vitrine.rouge"];
    const badge = $("vitBadge");
    badge.textContent = e.badge === "bien" ? ch["vitrine.bien"] : e.badge === "piege" ? ch["vitrine.piege"] : "";
    badge.className = `vitrine__badge${e.badge ? ` is-${e.badge}` : ""}`;
    $("vitBleu").classList.toggle("is-pris", e.bleuPris);
    $("vitMain").classList.toggle("is-appui", e.appui);
    $("vitrine").classList.toggle("is-piege", e.manche === 2);
  }
  $("vitChrono").style.transform = `scaleX(${e.chrono.toFixed(3)})`;
  $("vitMain").style.left = "0";
  $("vitMain").style.transform = `translate(${(e.main.x * 100).toFixed(2)}cqw, ${(e.main.y * 100).toFixed(2)}cqh)`;
}

/**
 * L'accueil : UN objet fendu en deux, et rien d'autre.
 *
 * Il portait quatre cartes de mode, un logo, 39 mots d'explication, la série,
 * les quêtes et le carnet. Mesuré sur mobile 375x812 : 1271 px de contenu,
 * première chose cliquable à y=465 — 57 % de l'écran à franchir avant de
 * pouvoir agir — et la série, les quêtes et le carnet entièrement sous la
 * ligne de flottaison, c'est-à-dire toute la mécanique de rétention invisible.
 *
 * L'état du run du jour reste ICI, sur le bouton SOLO. C'est le seul mode à un
 * essai par jour et le porteur de la série : le ranger d'un cran sans rien en
 * dire aurait été le seul vrai coût de ce découpage.
 */
export function renderHome(): void {
  rafraichitJour();
  const s = P.load();

  /*
   * LA LANGUE D'ABORD, LE RESTE ENSUITE.
   *
   * `appliqueLangue` appelle `poseLangue`, et tout ce qui suit lit `t()`. Posée
   * APRÈS les appels au HUD, elle les laissait peindre dans la langue
   * PRÉCÉDENTE : mesuré, l'intitulé du pied affichait « BEST » une fois passé
   * en français, et « RECORD » une fois passé en anglais — un cran de retard à
   * chaque bascule, qui ne se rattrapait qu'au repeint suivant.
   */
  const lang: Lang = estLang(s.lang) ? s.lang : "fr";
  appliqueLangue(document, lang);

  hud.setRule(null);
  hud.clearRound();
  hud.setMeta("");
  hud.setFooter(0, P.recordDeSonAllure(s), "—");

  /*
   * ⚠️ LE SALON HORS LIGNE SE DIT SUR SA CARTE, PLUS EN HAUT DE PAGE.
   *
   * L'ancien accueil affichait « SERVEUR DE SALONS HORS LIGNE » sous la moitié
   * MULTI de la faille, c'est-à-dire une panne annoncée à l'arrivée, à tout le
   * monde, y compris à qui n'a jamais joué. Le bouton reste désactivé — ça, ça
   * n'est pas négociable — mais l'information descend sur la carte, où elle
   * répond à quelqu'un qui vient de s'y intéresser.
   *
   * ⚠️ ET LA LIGNE « RUN DU JOUR : LE MENTEUR » A DISPARU AVEC LA FAILLE. Elle
   * nommait la règle du jour AVANT que le joueur ait cliqué quoi que ce soit :
   * la carte DU JOUR porte désormais le RECORD à battre, qui donne envie sans
   * rien brûler.
   */
  if (!multi.available) $("profMultiNote").textContent = TEXTES[lang].multiOff;
  $<HTMLButtonElement>("btnMulti").disabled = !multi.available;

  /*
   * L'accent va au multijoueur SEULEMENT si le run du jour est fait.
   *
   * Un écran a une action évidente, et elle ne peut pas être un bouton mort ;
   * mais elle ne peut pas non plus envoyer un nouveau venu vers le seul mode
   * irréversible du jeu. Tant qu'il reste quelque chose à faire en solo,
   * l'accent y va.
   */
  /*
   * L'OBJECTIF — le record à battre, donné avant le bouton.
   *
   * ⚠️ IL PREND LA PLACE DU CHAPO, il ne s'y ajoute pas. Mesuré : sur 375×812,
   * la faille finissait déjà à y=818 pour 812 de haut — six pixels, c'est-à-dire
   * pile à la limite. Un bloc AJOUTÉ coûtait 135 px et repoussait le bas de
   * MULTI à 142 px sous la ligne de flottaison. Même famille de faute que le
   * bandeau de mesure, qui a coûté 76 % d'entrées.
   */
  peintBut(monScoreDuJour(s), recordDuJour);
  /*
   * Le record du JOUR se charge après coup, et ne bloque rien.
   *
   * Il vient du classement, donc du réseau : l'accueil doit s'afficher sans
   * l'attendre. On peint d'abord avec ce qu'on a, on repeint quand il arrive —
   * et s'il ne répond jamais (comptes non configurés, réseau coupé, personne
   * n'a encore joué aujourd'hui), le repli d'entraînement reste à l'écran.
   */
  void rafraichitClassement();

  /*
   * ⚠️ LA FAILLE A QUITTÉ L'ACCUEIL.
   *
   * Elle désignait la porte à prendre en donnant l'accent à SOLO ou à MULTI
   * selon que le run du jour était fait. La rangée de profondeur ne fonctionne
   * pas ainsi : aucune de ses cinq cartes ne porte l'accent, parce qu'elles
   * viennent APRÈS le centre de gravité et n'ont pas le droit de disputer
   * l'attention à PLAY. La réponse par défaut est PLAY, toujours.
   */

  appliqueMotifs(s.daltonien);
  setEnabled(s.sound);
  setMusicEnabled(s.music);

  /*
   * Le bouton de compte n'apparaît QUE si des comptes existent réellement sur
   * ce déploiement. Un bouton qui mène à « indisponible » est pire que pas de
   * bouton : il annonce une fonctionnalité que le jeu ne tient pas.
   */
  peintBoutonProfil();

  /*
   * DEUX ACCUEILS, UN SEUL ÉCRAN.
   *
   * Un visiteur neuf voit la démo qui tourne et UN bouton : il n'a encore
   * rien à choisir, et chaque porte de plus était une raison de repartir
   * (74 % repartaient sans jouer). Dès qu'il a joué, l'accueil devient son
   * PARCOURS : ce qui vient ensuite, et tout ce qu'il a déjà gagné.
   */
  /*
   * ⚠️ DIRECTIVE DE PIERRE (30/09) : plus de premier accueil à UN bouton.
   * « Les gens arrivent sur le site et doivent faire le tuto avant de
   * débloquer tout le site, ça les rend très réticents. » Un nouveau venu
   * voit donc tout — parcours, modes, cartes — et le tutoriel se joue au
   * premier lancement d'une partie, quelle qu'elle soit (`openBrief`).
   *
   * Puis la maquette 1a (choisie par Pierre, 01/10) : un nouveau venu voit la
   * VITRINE du piège et un seul gros bouton à la place du parcours — mais la
   * barre du bas reste là, et avec elle chaque mode, sans verrou. C'est une
   * affiche, pas une porte.
   */
  const neuf = estNouveau();
  accueilNeuf = neuf;
  $("home").classList.toggle("is-neuf", neuf);
  $("bienvenue").classList.toggle("hidden", !neuf);
  $("parcours").classList.toggle("hidden", neuf);
  if (!neuf) renderParcours();
  appliqueSkin(s.boutique.porte);
}

/** L'accueil montre-t-il le visage NEUF (démo + un bouton) ? */
export let accueilNeuf = true;

/**
 * Le bloc RUN DU JOUR de l'accueil (maquette 7.1) : la date, les essais
 * restants en pastilles, un bouton qui dit ce qu'il reste à faire. Il mène à
 * l'écran SOLO comme `#profJour` — c'est là que vivent la série et les quêtes,
 * et c'est la seule porte de cet écran (voir son gestionnaire).
 */
export function peintAccJour(s: ReturnType<typeof P.load>): void {
  const vj = vueDuJour(s, jeu.day);
  const ch = ECRITS[langue()];
  const date = new Date().toLocaleDateString(langue() === "fr" ? "fr-FR" : "en-GB", { day: "numeric", month: "short" });
  $("accJourDate").textContent = `${ch["acc.jourEyebrow"]} · ${date.toUpperCase()}`;
  const pastilles = $("accJourEssais");
  pastilles.textContent = "";
  for (let i = 0; i < DAILY_ESSAIS; i++) {
    const p = document.createElement("i");
    if (i < vj.restants) p.className = "is-on";
    pastilles.appendChild(p);
  }
  $("btnAccJour").textContent =
    vj.etat === "termine"
      ? ch["acc.jourFini"]
      : vj.restants === 0
        ? ch["acc.jourEpuise"]
        : vj.restants === 1
          ? ch["acc.jourJouer1"]
          : ch["acc.jourJouerN"].replace("{n}", String(vj.restants));
  $("accMulti").classList.toggle("hidden", !multi.available);
}

/*
 * ⚠️ `regleQuiResiste` A ÉTÉ SUPPRIMÉE : elle ne servait qu'à l'ancien accueil.
 *
 * Le CARNET a sa propre désignation de « celle qui te résiste », calculée sur
 * place et avec un seuil à elle (deux runs, sans quoi une règle croisée une
 * fois passerait pour un échec). Garder la seconde aurait laissé deux formules
 * pour une même question — et ce dépôt a déjà payé trois fois la divergence de
 * deux formules dont une seule tournait.
 */

/*
 * ⚠️ `peintEtat` A ÉTÉ SUPPRIMÉE AVEC L'ANCIEN ACCUEIL.
 *
 * Elle peignait la colonne latérale du desktop : « TA COLLECTION 0 / 16 »,
 * « PAS ENCORE JOUÉ », « 0 J », « 0 / 3 QUÊTES », plus la carte à mater. Quatre
 * compteurs et une carte — c'est-à-dire, pour le seul public qui n'a encore
 * rien, un mur de zéros. C'était le défaut relevé en arrivant sur le site avec
 * une sauvegarde vide, et la maquette le remplace par la rangée de PROFONDEUR :
 * cinq portes qui disent ce qu'on peut FAIRE plutôt que ce qu'on n'a pas.
 *
 * Rien n'est perdu de ce qu'elle disait : la collection a son écran, la série
 * et les quêtes vivent sur SOLO et sur l'écran de fin, la carte à mater est sur
 * le carnet (`#resiste`), et le record du jour a rejoint la carte DU JOUR.
 */

/**
 * LE RECORD DU JOUR, SUR LA CARTE « DU JOUR ».
 *
 * ⚠️ **LE BLOC D'OBJECTIF A DISPARU AVEC L'ANCIEN ACCUEIL**, et son chiffre ne
 * devait pas disparaître avec lui. Il occupait le haut de la page et arbitrait
 * avec le chapo — arbitrage qui n'a plus lieu d'être : la nouvelle composition
 * montre le chapo ET les cinq portes, il n'y a plus de place à se disputer.
 *
 * Ce que le chiffre disait reste vrai et reste utile : un record du JOUR est
 * vérifié (`verifyRun` a rejoué le journal), vivant — il change chaque jour —
 * et bien plus atteignable qu'un record de tous les temps. Il se pose donc sur
 * la carte qui parle de ce mode, là où il répond à une question qu'on se pose
 * déjà : « ça vaut quoi, aujourd'hui ? »
 *
 * ⚠️ La carte GARDE sa note par défaut quand le classement se tait — sans
 * comptes configurés, `classementDuJour` rend `null` pour tout le monde et tous
 * les jours. Un « — » à la place d'un chiffre se lirait comme une panne.
 */
export function peintBut(sien: number | null, duJour: number | null): void {
  const but = vueBut({ jour: sien, entrainement: 0 }, duJour, "aucun");
  const chiffre = $("profJourChiffre");
  if (!but.cible) {
    chiffre.classList.add("hidden");
    return;
  }
  /*
   * ⚠️ UN CHIFFRE, PAS UNE PHRASE. Rapporté par Pierre : « certaines cartes
   * font un peu UI design, par exemple les blocs "du jour à battre
   * aujourd'hui : 5" restent de l'UI très classique ». La phrase en capitales
   * grises était une ligne de plus parmi d'autres ; le chiffre, gros, est
   * l'objet même — comme un score sur un tableau.
   */
  $("profJourChiffreN").textContent = String(but.cible.score);
  $("profJourChiffreQuoi").textContent = but.depasse ? t("profJourBattuCourt") : t("profJourABattre");
  chiffre.classList.toggle("is-battu", but.depasse);
  chiffre.classList.remove("hidden");
}

/*
 * ------------------------------------------------------------------
 * OÙ LE VISITEUR S'ARRÊTE — le premier geste, et lui seul.
 * ------------------------------------------------------------------
 *
 * Le chiffre qui domine toute la mesure : 74 % des nouveaux (118 sur 159)
 * repartent sans lancer une seule partie, médiane 6 secondes, la moitié en
 * moins de 5. On savait QUAND ils partaient, jamais D'OÙ — et « il n'a rien
 * trouvé à cliquer » se répare à l'opposé de « il a cliqué et s'est ravisé ».
 *
 * ⚠️ UN SEUL événement par visite, le PREMIER. Un accueil qui rapporte chaque
 * clic produit surtout du bruit de navigation, et la question posée ici tient
 * en un geste : celui qui suit l'arrivée. Croisé avec `visit_end`, il dit si
 * l'écran a échoué à proposer, ou à convaincre.
 *
 * Posé en CAPTURE sur `#home` : les boutons de l'accueil arrêtent leur clic
 * (`stopPropagation` dans la faille), et une écoute en bouillonnement en
 * manquerait une partie — c'est-à-dire précisément les portes du jeu.
 */
let premierClicFait = false;
$("home").addEventListener(
  "click",
  (e) => {
    if (premierClicFait) return;
    premierClicFait = true;
    const el = e.target as HTMLElement | null;
    const cible = el?.closest<HTMLElement>("button,a,[role=button]");
    track("accueil_premier_clic", {
      // L'identifiant quand il existe, la classe sinon : un clic dans le vide
      // est une information, pas une absence de donnée.
      quoi: cible?.id || cible?.className.split(" ")[0] || "(vide)",
      neuf: Object.keys(P.load().encountered).length === 0,
      // Depuis combien de temps la page est ouverte : une hésitation de dix
      // secondes et un clic immédiat ne se lisent pas pareil.
      ms: Math.round(performance.now()),
    });
  },
  true,
);

/*
 * « J'AI UN CODE DE SALON » — on arrive souvent sur le site parce qu'un ami
 * vient de dicter son code. Le lien mène droit à la saisie, sans tutoriel :
 * le multi n'a jamais été verrouillé, et on y joue avec quelqu'un qui explique.
 */
$("btnArriveeCode").addEventListener("click", () => {
  sfx.ui();
  $("btnMulti").dispatchEvent(new MouseEvent("click", { bubbles: true }));
});

$("btnPlay").addEventListener("click", () => {
  sfx.ui();
  joueLaSuite();
});

/* ------------------------------------------------------------------ *
 * LA PROFONDEUR — les cinq portes du bas de l'accueil
 *
 * ⚠️ ELLES REMPLACENT LA FAILLE, ET C'EST UN ÉLARGISSEMENT. L'objet fendu
 * n'offrait que SOLO et MULTI, et « SOLO » cachait derrière lui trois modes
 * qu'un nouveau venu ne pouvait pas deviner — mesuré au playtest : 538 runs
 * d'entraînement contre 13 du run du jour et 18 d'escalade. Les cinq modes se
 * nomment désormais eux-mêmes.
 *
 * ⚠️ AUCUNE NE PORTE L'ACCENT. Elles viennent APRÈS le centre de gravité et
 * n'ont pas le droit de lui disputer l'attention : PLAY reste la réponse par
 * défaut, elles sont des détours qu'on prend en connaissance de cause.
 * ------------------------------------------------------------------ */

$("profLibre").addEventListener("click", () => {
  sfx.ui();
  if (refuseSiFerme("libre")) return;
  openBrief("training");
});

$("profJour").addEventListener("click", () => {
  sfx.ui();
  if (refuseSiFerme("jour")) return;
  /*
   * ⚠️ ELLE OUVRE L'ÉCRAN SOLO, PAS DIRECTEMENT L'ANNONCE.
   *
   * Deux raisons, et la seconde est un bug évité de justesse. D'abord ce que
   * l'écran porte : combien d'essais il reste aujourd'hui, la série, les
   * quêtes — tout ce qu'on veut savoir AVANT de brûler un des trois essais.
   * Sauter au brief les cacherait au moment précis où ils comptent.
   *
   * Ensuite : depuis que l'accueil n'a plus de bouton SOLO, c'est la SEULE
   * porte vers cet écran. Le faire sauter le rendait inatteignable — un écran
   * entier orphelin, que seule son adresse `/solo` aurait encore ouvert.
   */
  renderSolo();
  show("solo");
});

$("btnAccJour").addEventListener("click", () => {
  $("profJour").dispatchEvent(new MouseEvent("click", { bubbles: true }));
});
$("btnAccCreer").addEventListener("click", () => {
  sfx.ui();
  multi.depuisAccueil("creer");
});
$("btnAccRapide").addEventListener("click", () => {
  sfx.ui();
  multi.depuisAccueil("rapide");
});
function rejoindreDepuisAccueil(): void {
  const champ = $<HTMLInputElement>("accCode");
  const code = champ.value.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const err = $("accCodeErr");
  if (code.length !== 4) {
    // L'erreur qui se voit SANS quitter l'accueil : la seule qu'on sache
    // juger ici. Un code inconnu se dit sur l'écran d'entrée, avec ses issues.
    sfx.fail();
    err.textContent = ECRITS[langue()]["acc.code4"];
    err.classList.remove("hidden");
    champ.classList.add("is-faux");
    champ.focus();
    return;
  }
  sfx.ui();
  err.classList.add("hidden");
  champ.classList.remove("is-faux");
  multi.depuisAccueil("rejoindre", code);
}
$("btnAccRejoindre").addEventListener("click", rejoindreDepuisAccueil);
$<HTMLInputElement>("accCode").addEventListener("input", (ev) => {
  const champ = ev.target as HTMLInputElement;
  const net = champ.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 4);
  if (champ.value !== net) champ.value = net;
  champ.classList.remove("is-faux");
  $("accCodeErr").classList.add("hidden");
  // Le bouton devient l'action évidente dès que le code est complet.
  $("btnAccRejoindre").classList.toggle("btn--primary", net.length === 4);
});
$<HTMLInputElement>("accCode").addEventListener("keydown", (ev) => {
  if (ev.key === "Enter") {
    ev.preventDefault();
    rejoindreDepuisAccueil();
  }
});

$("profClassement").addEventListener("click", () => {
  sfx.ui();
  renderClassement();
  show("classement");
});

$("profEscalade").addEventListener("click", () => {
  sfx.ui();
  if (refuseSiFerme("escalade")) return;
  openBrief("escalade");
});

$("profCartes").addEventListener("click", () => {
  sfx.ui();
  renderCodex();
});
