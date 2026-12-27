/**
 * LA COLLECTION : la grille des cartes, la fiche d'une règle, ce qu'un run fait avancer.
 */
import { PACE_DEFAULT } from "../engine/difficulty";
import type { OneRule } from "../engine/types";
import { ONE_RULES } from "../engine/rules";
import * as PC from "../game/parcours";
import { estMaitrisee } from "../game/maitrise";
import { etatCarte, imageDeCarte } from "../render/carte";
import type { EtatCarte } from "../render/carte";
import * as P from "../game/progress";
import { echelleMaitrise, franchies } from "../game/echelle";
import { familleDe, parFamille, tauxPiege } from "../game/famille";
import { briefDeRegle, CHAINES, langue, nomAllure, nomDeRegle, t, tp } from "../i18n";
import { sfx } from "../audio";
import { renderHome } from "./accueil";
import { openBrief } from "./brief";
import { jeu } from "./etat";
import { show } from "./navigation";
import { chapitreJouable, etoilesDuCarnet, lanceNiveau, modeOuvert, reglesConnues } from "./parcours";
import { $ } from "./socle";
import { renderSolo } from "./solo";
import { estNouveau, ouvreOnboarding } from "./tutoriel";

/** L'ancien bloc « ce que ce run a fait avancer » sur l'échelle à six cases. Éteint. */
const AVANCE_ECHELLE = false;

/** Les étoiles d'un chapitre, et son maximum — la seule jauge de maîtrise affichée. */
export const ETOILES_CHAPITRE = PC.NIVEAUX.length * PC.ETOILES_MAX;
export function etoilesDeRegle(rec: P.RuleRecord | undefined): number {
  return rec?.etoiles ? rec.etoiles.reduce((a, b) => a + b, 0) : 0;
}

/**
 * L'ÉTAT D'UNE CARTE, depuis le parcours.
 *
 * Verrouillée tant qu'elle n'est pas au carnet ; PARFAITE à quinze étoiles ;
 * MAÎTRISÉE quand le boss est battu (`estMaitrisee`, la seule définition) ;
 * EN COURS dès une étoile ; DÉCOUVERTE sinon.
 */
export function etatDeRegle(r: OneRule, rec: P.RuleRecord | undefined): EtatCarte {
  if (!rec) return "verrouillee";
  const et = rec.etoiles ? rec.etoiles.reduce((a, b) => a + b, 0) : 0;
  if (et >= PC.NIVEAUX.length * PC.ETOILES_MAX) return "parfaite";
  if (estMaitrisee(r, rec)) return "maitrisee";
  return et > 0 ? "encours" : "decouverte";
}

export function renderCodex(): void {
  const s = P.load();
  const list = $("codexList");
  list.innerHTML = "";

  /*
   * L'avancement, en tête du carnet.
   *
   * C'est la question qu'on vient y poser — « combien m'en reste-t-il ? » — et
   * il fallait compter les lignes soi-même. Les deux nombres existaient déjà :
   * l'accueil affiche le premier dans ses puces, et le second se lit dans le
   * même objet. Aucune donnée nouvelle, seulement dite à l'endroit où elle
   * répond à quelque chose.
   */
  const vues = ONE_RULES.filter((r) => !!s.encountered[r.id]).length;
  const maitrisees = ONE_RULES.filter((r) => estMaitrisee(r, s.encountered[r.id])).length;
  /*
   * DEUX ENTRÉES, UNE GRILLE. La maquette dessinait un écran TRAINING séparé.
   * Deux listes de règles se contrediraient : on change le CADRE, pas la
   * collection. CARTES lit « COLLECTION · 5 / 16 » ; TRAINING lit
   * « MAÎTRISE TES RÈGLES » et pose le filtre À MATER.
   */
  const stat = CHAINES[langue()];
  if (codexVue === "training") {
    $("codexEyebrow").textContent = stat["carte.training.titre"];
    $("codexTitre").textContent = t("salleTitre");
  } else {
    $("codexEyebrow").textContent = stat["carnet.collection"];
    $("codexTitre").textContent = `${vues} / ${ONE_RULES.length}`;
  }
  $("codexProgress").textContent = t("carnetProgres")(vues, ONE_RULES.length, maitrisees);

  /* ---------------------------------------------------------------- *
   * LA SALLE DE TRAVAIL — filtres, et la règle qui résiste
   * ---------------------------------------------------------------- */

  const rencontrees = ONE_RULES.filter((r) => !!s.encountered[r.id]);
  const aMater = rencontrees.filter((r) => !estMaitrisee(r, s.encountered[r.id]));

  /*
   * CELLE QUI TE RÉSISTE : la plus retentée parmi celles qui manquent.
   *
   * On départage sur les étoiles du chapitre — à runs égaux, celle dont on
   * est le plus loin. (C'étaient les cases de l'échelle à six, que plus aucun
   * écran ne montre : la note parlait d'une grandeur invisible.) C'est la seule ligne de l'écran qui DÉSIGNE un
   * exercice au lieu d'en proposer seize, et c'est ce qui évite au joueur
   * d'avoir à choisir avant de savoir quoi choisir.
   */
  const resiste = [...aMater].sort((x, y) => {
    const rx = s.encountered[x.id]?.runs ?? 0;
    const ry = s.encountered[y.id]?.runs ?? 0;
    if (rx !== ry) return ry - rx;
    return etoilesDeRegle(s.encountered[x.id]) - etoilesDeRegle(s.encountered[y.id]);
  })[0];

  // Elle ne paraît qu'au-delà d'un run : à zéro, « celle qui te résiste »
  // désignerait une règle qu'on vient de croiser une fois.
  const recResiste = resiste ? s.encountered[resiste.id] : undefined;
  const montreResiste = !!resiste && (recResiste?.runs ?? 0) >= 2;
  $("resiste").classList.toggle("hidden", !montreResiste);
  if (montreResiste && resiste) {
    $<HTMLImageElement>("resisteImg").src = imageDeCarte(resiste.id) ?? "";
    $("resisteNom").textContent = nomDeRegle(resiste.id, resiste.name);
    $("resisteNote").textContent = t("resisteNote")(
      recResiste?.runs ?? 0,
      etoilesDeRegle(recResiste),
      ETOILES_CHAPITRE,
    );
    $("btnResiste").textContent = t("resisteBouton");
    $("btnResiste").dataset.regle = resiste.id;
  }

  /*
   * Les filtres portent leur COMPTE : « À MATER · 3 » répond déjà à la question
   * qu'on venait poser, même sans cliquer.
   *
   * Ils n'apparaissent qu'à partir de deux règles rencontrées : à une seule,
   * trois boutons pour trier un élément se lisent comme une fonctionnalité qui
   * ne sert à rien.
   */
  /*
   * DEUX GROUPES DE FILTRES, et ils répondent à deux questions différentes :
   * « quel genre de règle ? » (la famille) et « où j'en suis ? » (l'avancement).
   *
   * Un seul filtre actif à la fois, quel que soit le groupe : deux filtres qui
   * se composent demanderaient au joueur de tenir un état en tête, sur un écran
   * qui existe justement pour lui éviter ça.
   */
  const fam = parFamille();
  const verrouillees = ONE_RULES.length - rencontrees.length;
  const hote = $("filtres");
  hote.classList.toggle("hidden", rencontrees.length < 2);
  hote.innerHTML = "";
  const groupes: ReadonlyArray<ReadonlyArray<readonly [Filtre, string]>> = [
    [
      ["toutes", t("filtreToutes")(ONE_RULES.length)],
      ["interdit", t("filtreInterdits")(fam.interdit.length)],
      ["deformation", t("filtreDeformations")(fam.deformation.length)],
      ["contrainte", t("filtreContraintes")(fam.contrainte.length)],
    ],
    [
      ["amater", t("filtreAMater")(aMater.length)],
      ["maitrisees", t("filtreMaitrisees")(maitrisees)],
      ["verrouillees", t("filtreVerrouillees")(verrouillees)],
    ],
  ];
  for (const groupe of groupes) {
    const g = document.createElement("div");
    g.className = "filtres__groupe";
    for (const [id, libelle] of groupe) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = `filtre${filtre === id ? " is-on" : ""}`;
      b.textContent = libelle;
      b.setAttribute("aria-pressed", String(filtre === id));
      b.addEventListener("click", () => {
        filtre = id;
        sfx.ui();
        renderCodex();
      });
      g.appendChild(b);
    }
    hote.appendChild(g);
  }

  // Ce que le joueur n'a pas encore vu — et qui ne s'obtient qu'en jouant.
  $("codexJamais").textContent = t("salleJamaisVues")(ONE_RULES.length - vues);
  $("codexJamais").classList.toggle("hidden", vues === 0);

  const visibles = ONE_RULES.filter((r) => passeFiltre(r, s, filtre));
  $("codexRien").textContent = t("filtreRien");
  $("codexRien").classList.toggle("hidden", visibles.length > 0 || filtre === "toutes");

  /*
   * LE CARNET EST DEVENU UNE COLLECTION.
   *
   * C'était une liste de lignes ; c'est une grille de cartes. Le changement
   * n'est pas décoratif : une liste se consulte, une collection se COMPLÈTE, et
   * c'est la seule chose que les joueurs ont réclamée qui manquait vraiment —
   * mesuré, les pièces ne s'achètent rien et 15 % seulement valident une quête.
   *
   * Le compteur compte désormais les MAÎTRISÉES et non les « tenues » : c'est
   * le même objectif que l'entraînement ciblé, donc le même nombre partout.
   */
  /*
   * LA BARRE LATÉRALE : le compte, et une case par règle.
   *
   * Seize cases colorées par leur état donnent l'avancement de toute la
   * collection d'un coup d'œil — c'est ce que le compteur textuel ne peut pas
   * faire. Elle n'apparaît qu'en large ; le CSS s'en charge, pas le JS.
   */
  $("codexbarTotal").innerHTML = "";
  const tot = document.createElement("span");
  $("codexbarTotal").append(String(vues), tot);
  tot.textContent = ` / ${ONE_RULES.length}`;
  const jauge = $("codexbarJauge");
  jauge.innerHTML = "";
  for (const r of ONE_RULES) {
    const i = document.createElement("i");
    const e = etatDeRegle(r, s.encountered[r.id]);
    if (e !== "verrouillee") i.className = `est-${e === "parfaite" ? "parfaite" : e === "maitrisee" ? "maitrisee" : "decouverte"}`;
    jauge.appendChild(i);
  }

  // Le mur de cartes verrouillées devient une invitation quand il est TOTAL.
  $("codexVide").textContent = t("codexVide");
  $("codexVideBox").classList.toggle("hidden", vues > 0);
  /* À zéro règle, le mur de seize barres se lit comme une fonctionnalité
     cassée. L'invitation suffit — une carte se débloque en jouant. */
  list.classList.toggle("hidden", vues === 0);

  for (const r of vues === 0 ? [] : visibles) {
    const rec = s.encountered[r.id];
    const etat = etatDeRegle(r, rec);
    const etoilesCarte = PC.etoilesChapitre(etoilesDuCarnet(s), r.id);
    const carte = document.createElement("article");
    // « NOUVELLE » est un badge TRANSITOIRE : la règle a été découverte au
    // dernier run. Il tombe dès qu'on rejoue, et c'est voulu — c'est un
    // événement, pas un état.
    const neuve = r.id === derniereDecouverte;
    carte.className = `carte is-${etat}${neuve ? " is-neuve" : ""}`;
    /*
     * L'ILLUSTRATION EST UNE IMAGE, et la carte VERROUILLÉE n'en charge aucune.
     *
     * La censure REMPLACE la scène, elle ne la couvre pas : un emblème caché
     * sous un voile se lirait en ouvrant l'inspecteur, et tout le catalogue
     * avec — la décision n°7 tenue jusque dans le HTML, et maintenant jusque
     * dans les requêtes réseau.
     */
    const verrou = etat === "verrouillee";
    const vue = verrou
      ? `<div class="carte__censure" aria-hidden="true"><span class="carte__interro">?</span></div>`
      : `<img class="carte__img" src="${imageDeCarte(r.id) ?? ""}" width="64" height="64" alt="" loading="lazy" decoding="async" />`;
    /*
     * TROIS ZONES, comme la maquette : la FAMILLE et l'avancement en bandeau,
     * la scène au milieu, le NOM et l'ÉTAT en pied. Le cadre entier prend la
     * couleur de l'état, donc une grille de seize se lit de loin sans lire un
     * seul mot.
     */
    carte.innerHTML =
      `<div class="carte__tete">` +
      `<span class="carte__famille"></span>` +
      `<span class="carte__cases"></span>` +
      `</div>` +
      `<div class="carte__vue">${vue}</div>` +
      `<div class="carte__pied">` +
      `<h3 class="carte__nom"></h3>` +
      `<p class="carte__etat"></p>` +
      `</div>`;
    carte.querySelector<HTMLElement>(".carte__famille")!.textContent = verrou
      ? "? ? ?"
      : NOM_FAMILLE[familleDe(r)]();
    carte.querySelector<HTMLElement>(".carte__cases")!.textContent = verrou ? "—" : `★ ${etoilesCarte}/15`;
    carte.querySelector<HTMLElement>(".carte__nom")!.textContent = verrou
      ? t("pickVerrouille")
      : nomDeRegle(r.id, r.name);
    carte.querySelector<HTMLElement>(".carte__etat")!.textContent = verrou
      ? t("carteVerrouillee")
      : neuve
        ? t("carteNouvelle")
        : ETIQUETTE_ETAT[etat]();
    /*
     * Une carte RENCONTRÉE s'ouvre ; une verrouillée ne bouge pas.
     *
     * Un bouton qui ne fait rien se lit comme un bug, et une fiche vide
     * brûlerait la surprise (décision n°7). On ne rend donc cliquable que ce
     * qui a quelque chose à raconter.
     */
    if (etat !== "verrouillee") {
      carte.classList.add("is-ouvrable");
      carte.setAttribute("role", "button");
      carte.setAttribute("tabindex", "0");
      carte.addEventListener("click", () => ouvreFiche(r));
      carte.addEventListener("keydown", (ev) => {
        const e = ev as KeyboardEvent;
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          ouvreFiche(r);
        }
      });
    }
    list.appendChild(carte);
  }
  show("codex");
}

/* ------------------------------------------------------------------ *
 * LA FICHE D'UNE CARTE — rendre la maîtrise ACTIONNABLE
 *
 * « 3 / 6 » dit où l'on en est ; « il te manque 4 manches à l'allure normale »
 * dit quoi faire. C'est toute la différence entre un thermomètre et une liste
 * de courses, et c'est pourquoi la jauge n'est pas un pourcentage.
 * ------------------------------------------------------------------ */

/** La règle dont la fiche est ouverte — pour que RETOUR sache d'où l'on vient. */
let ficheRegle: OneRule | null = null;

/**
 * Le filtre de la collection, qui en fait une SALLE DE TRAVAIL.
 *
 * ⚠️ Une seule grille, pas un filtre PLUS une grille. La maquette dessinait un
 * écran TRAINING séparé avec sa propre liste de règles — mais la collection en
 * a déjà une, et deux façons de répondre à « quelle règle travailler ? »
 * finissent par se contredire. Les filtres se posent donc SUR la grille
 * existante : c'est le même objet qu'on regarde autrement.
 */
type Filtre =
  /** Par FAMILLE — ce que la règle fait. */
  | "toutes"
  | "interdit"
  | "deformation"
  | "contrainte"
  /** Par AVANCEMENT — où j'en suis. */
  | "amater"
  | "maitrisees"
  | "verrouillees";
let filtre: Filtre = "toutes";

/**
 * D'où l'on ouvre la collection, et sous quel cadre.
 *
 * TRAINING et CARTES partagent la même grille (une seule liste de règles).
 * Le cadre change, le RETOUR aussi : depuis la barre on rentre à l'accueil,
 * depuis SOLO on y retourne. Un RETOUR unique mentirait une fois sur deux.
 */
type CodexVue = "collection" | "training";
let codexVue: CodexVue = "collection";
let codexDepuis: "nav" | "solo" = "nav";

export function ouvreCodex(vue: CodexVue, depuis: "nav" | "solo" = "nav"): void {
  codexVue = vue;
  codexDepuis = depuis;
  if (vue === "training") {
    const s = P.load();
    const aMater = ONE_RULES.filter(
      (r) => !!s.encountered[r.id] && !estMaitrisee(r, s.encountered[r.id]),
    );
    filtre = aMater.length ? "amater" : "toutes";
  } else {
    filtre = "toutes";
  }
  renderCodex();
}

/** Une règle passe-t-elle le filtre courant ? */
function passeFiltre(r: OneRule, s: P.Save, f: Filtre): boolean {
  const rec = s.encountered[r.id];
  switch (f) {
    case "toutes":
      return true;
    case "interdit":
    case "deformation":
    case "contrainte":
      return familleDe(r) === f;
    case "verrouillees":
      return !rec;
    case "maitrisees":
      return !!rec && estMaitrisee(r, rec);
    case "amater":
      return !!rec && !estMaitrisee(r, rec);
  }
}

/**
 * L'étiquette de chaque état de carte.
 *
 * Une TABLE et non des ternaires : cinq états qui se lisent en cascade se
 * comportent faux tôt ou tard, et `Record<EtatCarte, …>` refuse de compiler le
 * jour où un état s'ajoute sans son libellé.
 */
const ETIQUETTE_ETAT: Record<EtatCarte, () => string> = {
  verrouillee: () => t("carteVerrouillee"),
  decouverte: () => t("carteDecouverte"),
  encours: () => t("carteEnCours"),
  maitrisee: () => t("carteMaitrisee"),
  parfaite: () => t("carteParfaite"),
};

/**
 * La règle découverte au DERNIER run — pour le badge « NOUVELLE ».
 *
 * Transitoire par construction : elle vit en mémoire, pas dans la sauvegarde.
 * Un badge « nouvelle » qui survivrait à une session cesserait de dire
 * « regarde ça » pour dire « c'est son nom ».
 */
let derniereDecouverte: string | null = null;

const NOM_FAMILLE = {
  interdit: () => t("famInterdit"),
  deformation: () => t("famDeformation"),
  contrainte: () => t("famContrainte"),
} as const;

export function ouvreFiche(r: OneRule): void {
  const s = P.load();
  const rec = s.encountered[r.id];
  // Une règle jamais rencontrée n'a pas de fiche : elle n'a rien à raconter,
  // et tout ce qu'elle dirait brûlerait la surprise (décision n°7).
  if (!rec) return;
  ficheRegle = r;
  sfx.ui();

  const T = tp();
  $("ficheVue").innerHTML =
    `<img class="fiche__img" src="${imageDeCarte(r.id) ?? ""}" width="64" height="64" alt="" />`;
  const taux = tauxPiege(r);
  $("ficheFamille").textContent =
    NOM_FAMILLE[familleDe(r)]() + (taux !== null ? `  ·  ${t("ficheTaux")(`${taux.toFixed(1)} %`)}` : "");
  $("ficheNom").textContent = nomDeRegle(r.id, r.name);
  $("ficheBrief").textContent = briefDeRegle(r.id, r.brief);

  // Trois chiffres, et aucun n'est un jugement : ce sont des faits sur ce que
  // le joueur a déjà fait sous cette règle.
  const chiffres = $("ficheChiffres");
  chiffres.innerHTML = "";
  for (const [label, valeur] of [
    [t("ficheMeilleur"), String(rec.best)],
    [t("ficheSerie"), String(rec.serie ?? 0)],
    [t("fichePieges"), String(rec.pieges ?? 0)],
  ] as const) {
    const cel = document.createElement("div");
    cel.className = "fiche__cel";
    cel.innerHTML = `<b class="fiche__val"></b><span class="fiche__lab"></span>`;
    cel.querySelector<HTMLElement>(".fiche__val")!.textContent = valeur;
    cel.querySelector<HTMLElement>(".fiche__lab")!.textContent = label;
    chiffres.appendChild(cel);
  }

  /*
   * ⚠️ LA MAÎTRISE EST LE CHAPITRE DU PARCOURS — plus l'échelle à six cases.
   *
   * La fiche montrait une troisième jauge (six cases, trois allures) qui
   * contredisait le carnet et l'escalier. Elle montre maintenant les cinq
   * niveaux du chapitre, leurs étoiles, et UNE phrase : ce qui vient ensuite.
   */
  const e = etoilesDuCarnet(s);
  const ch = PC.CHAPITRES.indexOf(r.id);
  const et = PC.etoilesChapitre(e, r.id);
  $("ficheMaitrise").textContent = T.ficheChapitre(ch + 1, et);
  const liste = $("ficheCases");
  liste.innerHTML = "";
  for (const d of PC.NIVEAUX) {
    const n = PC.etoilesDe(e, r.id, d.n);
    const li = document.createElement("li");
    li.className = `cas${n > 0 ? " is-faite" : ""}`;
    li.innerHTML = `<span class="cas__puce" aria-hidden="true"></span><span class="cas__texte"></span><span class="cas__reste"></span>`;
    li.querySelector<HTMLElement>(".cas__texte")!.textContent = `${d.n} · ${T.niveau[d.id]}`;
    li.querySelector<HTMLElement>(".cas__reste")!.textContent = "★".repeat(n) + "☆".repeat(PC.ETOILES_MAX - n);
    liste.appendChild(li);
  }
  const ouvert = ch >= 0 && chapitreJouable(r.id) && PC.chapitreOuvert(e, ch, chapitreJouable, PC.CHAPITRES, reglesConnues());
  const suivant = PC.NIVEAUX.find((d) => PC.etoilesDe(e, r.id, d.n) === 0);
  const aParfaire = PC.NIVEAUX.find((d) => PC.etoilesDe(e, r.id, d.n) < PC.ETOILES_MAX);
  $("ficheManque").textContent = !ouvert
    ? T.ficheHorsParcours
    : suivant
      ? T.ficheProchain(suivant.n, T.niveau[suivant.id])
      : aParfaire
        ? T.ficheBoucle
        : T.ficheParfait;
  const cible = suivant ?? aParfaire ?? PC.NIVEAUX[0]!;
  const esc = $<HTMLButtonElement>("btnFicheEsc");
  esc.textContent = T.ficheJouer(ch + 1, cible.n);
  esc.classList.add("btn--primary");
  esc.classList.toggle("hidden", !ouvert);
  esc.dataset.niveau = String(cible.n);

  const btn = $<HTMLButtonElement>("btnFicheTrain");
  btn.textContent = T.ficheLibre;
  btn.classList.remove("btn--primary");
  btn.classList.toggle("hidden", !modeOuvert("libre", s));
  btn.dataset.allure = String(s.trainingPace);

  show("fiche");
}

/*
 * TRAVAILLER CELLE-LÀ — le raccourci qui évite de choisir.
 *
 * Il ouvre la FICHE plutôt que l'exercice : la fiche dit d'abord ce qui manque
 * et à quelle allure, et c'est elle qui lance. Sauter directement au brief
 * ferait perdre la seule explication du parcours.
 */
$("btnResiste").addEventListener("click", () => {
  const id = $("btnResiste").dataset.regle;
  const r = ONE_RULES.find((x) => x.id === id);
  if (r) ouvreFiche(r);
});

$("btnFicheTrain").addEventListener("click", () => {
  if (!ficheRegle) return;
  sfx.ui();
  const allure = Number($("btnFicheTrain").dataset.allure ?? PACE_DEFAULT);
  const id = ficheRegle.id;
  P.mutate((st) => {
    // On pose l'allure ET la règle : l'exercice doit être celui que la fiche
    // vient d'annoncer, sinon le bouton ment.
    st.trainingPace = allure;
    st.trainingRegle = id;
  });
  openBrief("training");
});

$("btnFicheEsc").addEventListener("click", () => {
  if (!ficheRegle) return;
  sfx.ui();
  const ch = PC.CHAPITRES.indexOf(ficheRegle.id);
  const n = Number($("btnFicheEsc").dataset.niveau ?? 1);
  jeu.chapitreVu = ch;
  lanceNiveau({ chapitre: ch, ruleId: ficheRegle.id, niveau: n });
});

$("btnFicheBack").addEventListener("click", () => {
  sfx.ui();
  renderCodex();
});

/**
 * LA VIGNETTE D'UNE CARTE — la même image que partout ailleurs.
 *
 * Cinq surfaces montrent déjà une carte (collection, fiche, gouttière, « celle
 * qui te résiste », l'état à mater) et chacune écrivait sa propre balise. Une
 * sixième et une septième arrivent avec l'écran de fin : autant écrire la
 * forme une fois. Le jour où les cartes changent de dossier ou de dimensions,
 * il n'y aura qu'un endroit à corriger.
 */
export function carteVignette(ruleId: string): string {
  /*
   * ⚠️ UNE PILE D'ESCALADE N'A PAS DE CARTE — et elle en demandait une.
   *
   * Rapporté en playtest : « dans l'escalade, lorsqu'il y a le récap, les
   * cartes qui s'affichent sont buguées à la fin ». `combineRules` fabrique
   * l'identifiant de la composée en collant les autres avec des `+`, donc
   * l'écran allait chercher `/cartes/azur+pointe+voyelle+colosse.png` : 404, et
   * un rectangle mort à la place de l'illustration.
   *
   * On ne rend RIEN plutôt qu'une image cassée. Le bloc qui l'entoure a déjà
   * son texte, et un cadre vide se lit comme un chargement raté — c'est
   * exactement pourquoi le podium se tait quand il n'a rien à montrer.
   */
  const image = imageDeCarte(ruleId);
  if (!image) return "";
  return `<img class="vignette" src="${image}" width="64" height="64" alt="" decoding="async" />`;
}

/**
 * CE QUE CE RUN A FAIT AVANCER.
 *
 * La question à laquelle l'écran de fin doit répondre est « qu'est-ce que je
 * viens de gagner ? ». Le score seul n'y répond pas : il dit ce qu'on a FAIT,
 * pas ce qu'on a ACQUIS — et c'est la différence entre « j'ai joué à TOR » et
 * « je suis en train de maîtriser TOR ».
 *
 * ⚠️ Il se TAIT quand le run n'a rien fait avancer. Un bloc qui annonce une
 * progression nulle est pire que pas de bloc : il transforme un run ordinaire
 * en échec.
 *
 * @param avant l'entrée de carnet AVANT ce run — `majCarnet` l'a remplacée
 * depuis, et sans cette photo il n'y a plus aucun moyen de savoir ce qui a bougé
 */
export function peintAvance(
  regle: OneRule,
  avant: P.RuleRecord | undefined,
  apres: P.Save,
  allure: number,
  score: number,
): { franchi: boolean; nom: string } {
  const rec = apres.encountered[regle.id];
  /*
   * UNE RÈGLE DÉCOUVERTE est un événement à part : c'est une carte de plus dans
   * la collection, et la seule chose du jeu qui ne se rejoue pas. On l'annonce
   * séparément, pas comme un progrès parmi d'autres.
   *
   * ⚠️ AVANT la sortie ci-dessous : placé après elle, ce bloc ne s'exécutait
   * plus depuis le retrait de l'échelle, et aucune découverte n'était annoncée.
   */
  const neuve = !avant && !!rec;
  derniereDecouverte = neuve ? regle.id : derniereDecouverte;
  const vues = ONE_RULES.filter((r) => !!apres.encountered[r.id]).length;
  $("decouverte").classList.toggle("hidden", !neuve);
  if (neuve) {
    $("decouverteCarte").innerHTML = carteVignette(regle.id);
    $("decouverteNom").textContent = nomDeRegle(regle.id, regle.name);
    $("decouverteNote").textContent = t("decouverteNote")(score, vues, ONE_RULES.length);
  }

  /*
   * ⚠️ L'ÉCHELLE À SIX CASES N'EST PLUS UNE MAÎTRISE — c'est le parcours qui
   * l'est. Annoncer « 3 cases sur 6 » après un run libre ferait revivre la
   * troisième jauge qu'on vient de retirer. Le bloc se tait ; la découverte
   * d'une règle, elle, garde son annonce.
   */
  if (!AVANCE_ECHELLE) {
    $("avance").classList.add("hidden");
    return { franchi: false, nom: nomDeRegle(regle.id, regle.name) };
  }
  const echelle = echelleMaitrise(regle, rec);
  const casesAvant = franchies(echelleMaitrise(regle, avant));
  const casesApres = franchies(echelle);
  /*
   * Le total vient de l'ECHELLE, jamais d'un 6 ecrit ici. Elle en produit six
   * aujourd'hui ; le jour ou elle en produira dix — l'escalier de maitrise est
   * au programme — cette jauge suivra sans qu'on y pense, et une jauge qui
   * ment sur son propre total est pire que pas de jauge.
   */
  const totalCases = echelle.length;

  // Ce qui a bougé, dans l'ordre où ça compte : une case franchie d'abord, les
  // pièges ensuite, le record d'allure en dernier.
  const piegesGagnes = (rec?.pieges ?? 0) - (avant?.pieges ?? 0);
  const cleAllure = String(allure);
  const allureAvant = avant?.parAllure?.[cleAllure] ?? 0;
  const allureApres = rec?.parAllure?.[cleAllure] ?? 0;
  const morceaux: string[] = [];
  if (casesApres > casesAvant) morceaux.push(t("avanceCase"));
  if (piegesGagnes > 0) morceaux.push(t("avancePieges")(piegesGagnes));
  if (allureApres > allureAvant) {
    morceaux.push(t("avanceManches")(allureApres, nomAllure(allure, String(allure))));
  }

  // Une règle NEUVE a déjà son annonce : répéter « une case de plus » sous
  // elle dirait deux fois la même chose.
  const montre = morceaux.length > 0 && !neuve;
  const bloc = $("avance");
  bloc.classList.toggle("hidden", !montre);
  /*
   * ⚠️ LA CARTE A CHANGÉ D'ÉTAT — l'aboutissement de la boucle longue.
   *
   * Franchir une case est un progrès parmi d'autres. Passer de EN COURS à
   * MAÎTRISÉE, ou de MAÎTRISÉE à PARFAITE, est autre chose : c'est le moment
   * où « je me suis fait avoir par cette règle » devient « je la tiens ». Le
   * bloc le dit alors AVANT le reste, et prend l'accent.
   *
   * Le même bloc, pas un second : deux annonces empilées sur l'écran de fin
   * diraient deux fois qu'on a progressé, et la seconde volerait la première.
   */
  const etatAvant = etatCarte(casesAvant);
  const etatApres = etatCarte(casesApres);
  const franchi =
    etatApres !== etatAvant && (etatApres === "maitrisee" || etatApres === "parfaite");
  bloc.classList.toggle("is-franchi", montre && franchi);
  const nom = nomDeRegle(regle.id, regle.name);
  if (!montre) return { franchi: false, nom };
  $("avanceCarte").innerHTML = carteVignette(regle.id);
  /*
   * LES SIX CASES, ET CELLES QUE CE RUN VIENT DE FAIRE TOMBER.
   *
   * Le bloc disait « MAÎTRISE 3 / 6 » en toutes lettres ; la maquette le montre.
   * Une case NEUVE se distingue d'une case déjà acquise — c'est la seule chose
   * que cet écran ait à célébrer, et un compteur qui passe de 2 à 3 ne la
   * montre pas.
   */
  const jauge = $("avanceJauge");
  jauge.innerHTML = "";
  for (let i = 0; i < totalCases; i++) {
    const c = document.createElement("i");
    /*
     * Trois etats, et une CLASSE pour chacun — pas deux classes et un implicite.
     * Une case acquise et une case vide sont toutes deux « sans est-neuve » :
     * les distinguer par leur rang en CSS (`nth-child`) marcherait aujourd'hui
     * et se tromperait le jour ou l'echelle change de longueur.
     */
    if (i >= casesApres) c.className = "est-vide";
    else if (i >= casesAvant) c.className = "est-neuve";
    else c.className = "est-faite";
    jauge.appendChild(c);
  }
  $("avanceRegle").textContent = franchi
    ? t(etatApres === "parfaite" ? "avanceParfaite" : "avanceMaitrisee")(nom)
    : t("avanceRegle")(nom, casesApres);
  $("avanceQuoi").textContent = morceaux.join(" ");
  const btn = $("btnAvanceTrain");
  btn.textContent = t("avanceTravailler")(nom);
  btn.dataset.regle = regle.id;
  return { franchi, nom };
}

$("btnAvanceTrain").addEventListener("click", () => {
  const id = $("btnAvanceTrain").dataset.regle;
  const r = ONE_RULES.find((x) => x.id === id);
  // On ouvre la FICHE : elle dit ce qui manque et à quelle allure, et c'est
  // elle qui lance. Le même chemin que « celle qui te résiste ».
  if (r) ouvreFiche(r);
});
$("btnCodexVide").addEventListener("click", () => {
  sfx.ui();
  if (estNouveau()) {
    ouvreOnboarding();
    return;
  }
  openBrief("training");
});
$("btnCodexBack").addEventListener("click", () => {
  sfx.ui();
  if (codexDepuis === "solo") {
    renderSolo();
    show("solo");
    return;
  }
  renderHome();
  show("home");
});
