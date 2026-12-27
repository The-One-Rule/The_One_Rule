/**
 * L'ÉCRAN SOLO et les quêtes du jour.
 */
import { DAILY_LENGTH } from "../engine/difficulty";
import { ONE_RULES } from "../engine/rules";
import { ruleOfDay, tomorrowRule } from "../game/daily";
import * as P from "../game/progress";
import { viewQuests } from "../game/quests";
import { divisionOf } from "../ranked/elo";
import { rankedAvailable } from "../ranked/client";
import { vueDuJour } from "../render/jour";
import { accrocheDuJour, jetons, libelleQuete, nomDeRegle, t } from "../i18n";
import { sfx } from "../audio";
import { openBrief } from "./brief";
import { ETOILES_CHAPITRE, etoilesDeRegle, ouvreCodex, ouvreFiche } from "./cartes";
import { renderClassement } from "./classement";
import { jeu } from "./etat";
import { rafraichitJour } from "./jour";
import { openRanked } from "./mode-classe";
import { show } from "./navigation";
import { $ } from "./socle";

/**
 * L'écran SOLO : les trois modes, et ce qui les entoure.
 *
 * Tout ce qui vivait sous la ligne de flottaison de l'accueil est ici — série,
 * quêtes, carnet — là où il a la place d'exister et où on vient le chercher.
 */
export function renderSolo(): void {
  rafraichitJour();
  const s = P.load();

  const rule = ruleOfDay(jeu.day);

  const strip = $("homeStreak");
  strip.innerHTML = "";
  const chip = (html: string, hot = false): void => {
    const el = document.createElement("span");
    el.className = "chip" + (hot ? " chip--hot" : "");
    el.innerHTML = html;
    strip.appendChild(el);
  };
  const j = jetons();
  // Une pastille à ZÉRO se tait : « SÉRIE 0 · PIÈCES 0 » ne dit rien à lire.
  const serie = P.serieVivante(s, jeu.day);
  if (serie > 0) chip(`${j.serie} <b>${serie}</b>`, serie >= 3);
  if (s.coins > 0) chip(`${j.pieces} <b>${s.coins}</b>`);
  chip(`${j.regles} <b>${Object.keys(s.encountered).length}/${ONE_RULES.length}</b>`);
  // Le nom de la règle ne se traduit pas : « LE SANG » est un nom, et son
  // identifiant est la clé du carnet et de la comparabilité.
  // « FAIT » dès que le run est TERMINÉ, sans attendre l'épuisement des
  // essais : c'est l'accomplissement qu'on annonce, pas la consommation.
  const vj = vueDuJour(s, jeu.day);
  if (vj.acquis || vj.verrouille) chip(`${j.jourFait(jeu.day)} <b>${t("faitMaj")}</b>`);
  else chip(`${j.aujourdhui} <b>${nomDeRegle(rule.id, rule.name)}</b>`);

  renderQuests("homeQuests");

  const neuf = s.recent.length === 0;
  /*
   * La PRIORITÉ des quatre états vit dans `render/jour.ts`, pur et testé.
   *
   * Elle était écrite ici, en ternaires, et elle s'est trompée : en passant à
   * trois essais, tout dépendait de « combien il en reste » et l'état TERMINÉ
   * avait disparu — un joueur qui finissait les quarante manches lisait
   * « 2 ESSAIS RESTANTS ». La même famille que `plate.ts`, un cran plus loin.
   */
  const vue = vueDuJour(s, jeu.day);
  $<HTMLButtonElement>("btnDaily").disabled = vue.verrouille;

  /*
   * L'état va dans `.card__state`, jamais dans le textContent de la carte :
   * l'écrire sur le bouton effacerait son titre et sa description.
   */
  $("cardDailyDesc").textContent =
    vue.etat === "vierge" || vue.etat === "reste"
      ? accrocheDuJour(rule.id, jeu.day)
      : t("dailyFait");
  $("cardDailyState").textContent =
    vue.etat === "termine"
      ? t("dailyTermine")(s.daily.score)
      : vue.etat === "epuise"
        ? t("dailyEpuise")(s.daily.score)
        : vue.etat === "vierge"
          ? t("dailyUnEssai")
          : t("dailyEssaisRestants")(vue.restants);

  /*
   * CE QUI RESTE À FAIRE AUJOURD'HUI.
   *
   * Un joueur qui a bouclé son run du jour lisait « FAIT » et rien d'autre :
   * un cul-de-sac, sur l'écran même qui existe pour donner envie de rejouer.
   *
   * ⚠️ Le bloc ne PARAÎT que quand la journée est close — sinon il dirait ce
   * qu'il reste à faire à quelqu'un qui n'a rien fait, ce qui est le contraire
   * d'un accomplissement.
   *
   * ⚠️ Et il ne répète PAS les cartes : escalade et entraînement sont trois
   * centimètres plus haut. Il ne porte que ce qu'aucune carte ne dit — QUELLE
   * règle travailler, et ce qui vient demain.
   */
  const journeeClose = vue.acquis || vue.verrouille;
  $("soloReste").classList.toggle("hidden", !journeeClose);
  if (journeeClose) {
    $("soloResteFait").textContent = vue.acquis
      ? t("resteFait")(s.daily.score, DAILY_LENGTH)
      : t("resteEpuise")(s.daily.score);

    /*
     * TRAVAILLER LA RÈGLE DU JOUR — la seule ligne de l'écran qui DÉSIGNE un
     * exercice. Elle ouvre la FICHE et non l'exercice : la fiche dit ce qui
     * manque, et c'est elle qui lance. Même geste que « celle qui te résiste ».
     *
     * ⚠️ Elle se tait si la règle n'est pas au carnet : `ouvreFiche` refuse une
     * règle jamais rencontrée (décision n°7), donc un bouton mort. Le cas est
     * réel — on peut épuiser ses essais sans jamais finir une manche.
     */
    const auCarnet = !!s.encountered[rule.id];
    const b = $("btnResteTravailler");
    b.classList.toggle("hidden", !auCarnet);
    if (auCarnet) {
      b.textContent = t("resteTravailler")(
        nomDeRegle(rule.id, rule.name),
        etoilesDeRegle(s.encountered[rule.id]),
        ETOILES_CHAPITRE,
      );
    }

    // DEMAIN : le même geste que l'écran de fin, qui l'annonce déjà.
    const demain = tomorrowRule(jeu.day);
    $("soloDemain").textContent = nomDeRegle(demain.id, demain.name);
  }

  $("cardEscaladeState").textContent = t("escaladeEtat");
  $("cardTrainingState").textContent = neuf
    ? t("trainingNeuf")
    : t("trainingRecord")(P.recordDeSonAllure(s));

  /*
   * Un nouveau venu ne doit PAS voir le run du jour comme action évidente.
   *
   * C'est le seul mode irréversible du jeu — un essai par jour — et il suppose
   * de connaître la mécanique. Le mettre en avant à quelqu'un qui arrive, c'est
   * lui tendre un piège : constaté sur un vrai testeur, qui l'a brûlé en
   * quinze secondes sans avoir compris la règle unique.
   *
   * L'accent va donc à l'entraînement, qui pardonne et qui enseigne.
   */
  const suivant =
    neuf || vue.etat === "termine" || vue.etat === "epuise" ? "btnTraining" : "btnDaily";
  for (const id of ["btnDaily", "btnTraining", "btnEscalade"]) {
    $(id).classList.toggle("card--primary", id === suivant);
  }

  $("btnRanked").classList.toggle("hidden", !rankedAvailable());
  $("cardRankedState").textContent = `${divisionOf(s.ranked.rating).name} · ${s.ranked.rating}`;
}

/**
 * Liste des quêtes du jour, dans le conteneur demandé.
 *
 * Deux écrans l'affichent : l'accueil, où elle dit ce qu'il reste à faire, et
 * la fin de run, où elle dit ce que le run vient de faire bouger. `fresh`
 * porte les quêtes validées à l'instant — sans elles, « QUÊTES VALIDÉES ·
 * +30 PIÈCES » ne désigne rien.
 */
export function renderQuests(hostId: string, fresh: readonly string[] = []): void {
  const s = P.load();
  const list = $(hostId);
  list.innerHTML = "";
  for (const q of viewQuests(s, jeu.day)) {
    const row = document.createElement("div");
    row.className =
      "quest" + (q.done ? " is-done" : "") + (fresh.includes(q.id) ? " is-fresh" : "");
    row.innerHTML =
      `<span class="quest__box"></span><span class="quest__label"></span>` +
      `<span class="quest__val">${Math.min(q.value, q.target)}/${q.target} · +${q.reward}</span>`;
    // Le libellé est recomposé depuis l'identifiant : `q.label` est le
    // français canonique du moteur de quêtes, qui ignore les langues.
    row.querySelector<HTMLElement>(".quest__label")!.textContent = libelleQuete(
      q.id,
      q.target,
      q.label,
    );
    list.appendChild(row);
  }
}

$("btnDaily").addEventListener("click", () => {
  sfx.ui();
  openBrief("daily");
});
$("btnTraining").addEventListener("click", () => {
  sfx.ui();
  openBrief("training");
});
$("btnEscalade").addEventListener("click", () => {
  sfx.ui();
  openBrief("escalade");
});
$("btnRanked").addEventListener("click", () => {
  sfx.ui();
  void openRanked();
});

$("btnResteTravailler").addEventListener("click", () => {
  // La FICHE, pas l'exercice : elle dit ce qui manque, et c'est elle qui lance.
  ouvreFiche(ruleOfDay(jeu.day));
});

$("btnCodex").addEventListener("click", () => ouvreCodex("collection", "solo"));

/*
 * LE MUR s'ouvre depuis SOLO — c'est-a-dire la ou l'on decide de jouer.
 *
 * Le podium ne paraissait que sur l'ecran de FIN, apres un run du jour : 106
 * joueurs sur 139 n'ont jamais lance une partie, donc ne l'ont jamais vu. Ce
 * sont eux qu'un record a battre concerne.
 */
$("btnMur").addEventListener("click", () => {
  sfx.ui();
  renderClassement();
  show("classement");
});
