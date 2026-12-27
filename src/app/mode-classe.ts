/**
 * LE MODE CLASSÉ, masqué tant que son stockage n'est pas durable.
 */
import { ONE_RULES } from "../engine/rules";
import { TOUCH_ONLY } from "../appareil";
import * as P from "../game/progress";
import type { LoggedInput } from "../engine/verify";
import { divisionOf } from "../ranked/elo";
import { findMatch, submitRun } from "../ranked/client";
import { briefDeRegle, nomDeRegle, t } from "../i18n";
import { CATALOGUE_SOLO } from "../engine/instructions";
import { sfx } from "../audio";
import { regleJouableIci, renderPace } from "./brief";
import { jeu } from "./etat";
import { show } from "./navigation";
import { $ } from "./socle";

let queueing = false;

export async function openRanked(): Promise<void> {
  if (queueing) return;
  const s = P.load();
  if (!s.ranked.name) {
    const asked = prompt(t("promptPseudo"), "")?.trim();
    if (!asked) return;
    P.mutate((st) => {
      st.ranked.name = asked.slice(0, 14).toUpperCase();
    });
  }

  queueing = true;
  const btn = $<HTMLButtonElement>("btnRanked");
  /*
   * ⚠️ L'ÉTAT S'ÉCRIT DANS SA FEUILLE, JAMAIS SUR LA CARTE.
   * `#btnRanked` porte trois `<span>` : `btn.textContent = …` les détruisait.
   * `tests/cartes.test.ts` cherchait l'écriture sur `$("btnRanked")` et ne
   * voyait pas celle qui passait par un alias.
   */
  const etat = $("cardRankedState");
  btn.disabled = true;
  etat.textContent = t("rankedRecherche");

  const me = P.load().ranked;
  const offer = await findMatch(s.anonId, me.name, 0);
  queueing = false;
  btn.disabled = false;
  etat.textContent = "";

  if (!offer) {
    // Le serveur est absent : on le dit et on n'enferme pas le joueur.
    etat.textContent = t("rankedIndispo");
    setTimeout(() => (etat.textContent = ""), 2200);
    return;
  }

  // Substitution sans risque ici : `sendRanked` transmet l'identifiant de la
  // règle RÉELLEMENT jouée, c'est donc elle que le serveur rejouera.
  // ⚠️ Le serveur peut nommer une règle absente de CE bundle (déploiements
  // séparés, §9) : le `!` plantait, et le joueur restait devant une file vide.
  const connue = ONE_RULES.find((r) => r.id === offer.ruleId);
  if (!connue) {
    etat.textContent = t("rankedIndispo");
    setTimeout(() => (etat.textContent = ""), 2200);
    return;
  }
  const rule = regleJouableIci(connue);

  jeu.ranked = { opponent: offer.opponent, seed: offer.seed, ruleId: offer.ruleId };
  jeu.challenge = offer.opponent
    ? { v: 1, seed: offer.seed, ruleId: offer.ruleId, splits: offer.opponent.splits, who: offer.opponent.name }
    : null;
  jeu.pendingMode = "ranked";
  jeu.pendingRule = rule;

  const div = offer.me.division ?? divisionOf(offer.me.rating);
  $("briefEyebrow").textContent = t("rankedEyebrow")(div.name, offer.me.rating);
  $("briefName").textContent = nomDeRegle(rule.id, rule.name);
  $("briefText").textContent = briefDeRegle(rule.id, rule.brief);
  const warn = $("briefWarn");
  warn.textContent = offer.opponent
    ? t("rankedContre")(offer.opponent.name, offer.opponent.rating, offer.opponent.score)
    : t("rankedEtalon");
  warn.classList.remove("hidden");
  $("btnGo").textContent = rule.watchRelease === " " ? t("goMaintiens") : t("goEntrer");
  renderPace();
  show("brief");
}

export async function sendRanked(seed: number, ruleId: string, log: LoggedInput[]): Promise<void> {
  const s = P.load();
  const box = $("rankResult");
  box.classList.remove("hidden");
  box.innerHTML = t("rankedEnvoi");

  const res = await submitRun({
    id: s.anonId,
    name: s.ranked.name,
    seed,
    ruleId,
    inputs: log,
    capacites: { clavier: !TOUCH_ONLY, maintien: !TOUCH_ONLY, encre: !P.load().daltonien, lettres: !TOUCH_ONLY },
    catalogue: CATALOGUE_SOLO,
    opponentRunId: jeu.ranked?.opponent?.runId,
  });

  if (!res) {
    box.innerHTML = t("rankedInjoignable");
    return;
  }
  if (res.rejected) {
    // On explique. Un joueur légitime injustement épinglé doit pouvoir
    // comprendre et signaler, pas se heurter à un mur.
    // ⚠️ `res.reasons` vient de `verifyRun` et reste FRANÇAIS : ce sont des
    // diagnostics d'anti-triche (« rejeu non convergent »), pas de l'interface.
    // Le mode classé est masqué en production, et le jour où il s'ouvrira ils
    // seront à structurer comme les motifs de mort.
    box.innerHTML =
      `<span class="rank__delta">${t("rankedControle")(res.verdict)}</span><br>` +
      (res.reasons ?? []).map((r) => `· ${r}`).join("<br>");
    return;
  }

  P.mutate((st) => {
    st.ranked.rating = res.me.rating;
    st.ranked.games = res.me.games;
  });

  const c = res.change;
  box.innerHTML = c
    ? `<span class="rank__delta">${c.delta >= 0 ? "+" : ""}${c.delta}</span>` +
      `<b>${res.me.rating}</b> · ${c.division.name}` +
      (c.promoted ? `<br>${t("rankedPromotion")}` : "") +
      (c.floored ? `<br>${t("rankedPlancher")}` : "")
    : `<span class="rank__delta">${res.score}</span>${t("rankedRunEtalon")(res.me.rating)}`;
  if (c?.promoted) sfx.win();
}
