/**
 * LE DÉFI REÇU PAR LIEN, et le fantôme de celui qui l'envoie.
 */
import { ghostDone, ghostFinal, ghostLevelAt, ruleOfReplay } from "../game/replay";
import type { Replay } from "../game/replay";
import { briefDeRegle, nomDeRegle, t } from "../i18n";
import { sfx } from "../audio";
import { track } from "../analytics";
import { regleJouableIci, renderPace } from "./brief";
import { jeu } from "./etat";
import { show } from "./navigation";
import { $ } from "./socle";

export function updateGhost(runMs: number, mine: number): void {
  if (!jeu.challenge) return;
  const target = ghostFinal(jeu.challenge);
  const lvl = ghostLevelAt(jeu.challenge, runMs);
  const done = ghostDone(jeu.challenge, runMs);

  $("ghostNum").textContent = done ? `${lvl} ·` : String(lvl);
  const fill = $("ghostFill");
  fill.style.transform = `scaleX(${target ? Math.min(1, lvl / target) : 0})`;
  fill.style.opacity = done ? "0.4" : "1";

  // Un seul signal, au moment où il bascule devant : répété, il deviendrait
  // du bruit et ne dirait plus rien.
  if (!jeu.ghostLead && lvl > mine && !done) {
    jeu.ghostLead = true;
    sfx.ghostPass();
  } else if (lvl <= mine) {
    jeu.ghostLead = false;
  }
}

export function loadChallenge(r: Replay): void {
  // Un défi reçu sur téléphone alors que l'adversaire portait LA MAIN GAUCHE
  // était tout simplement impossible à lancer. La comparaison de scores perd
  // en rigueur avec une autre règle, mais un duel approximatif vaut mieux
  // qu'un bouton COMMENCER qui ne répond pas.
  const regleDuLien = ruleOfReplay(r)!;
  const rule = regleJouableIci(regleDuLien);
  if (!rule) return;
  // Le cran qui compte : quelqu'un est arrivé PAR un lien de défi. Émis après
  // le décodage, donc jamais sur un lien trafiqué — un lien mort mesure le
  // bruit, pas l'adhésion. Le `run_start` qui suit dira s'il a aussi joué.
  track("duel_opened", { rule: rule.id, target: ghostFinal(r) });
  jeu.challenge = r;
  jeu.pendingMode = "training";
  jeu.pendingRule = rule;
  $("briefEyebrow").textContent = r.who ? t("defiDe")(r.who.toUpperCase()) : t("defiRecu");
  $("briefName").textContent = nomDeRegle(rule.id, rule.name);
  $("briefText").textContent = briefDeRegle(rule.id, rule.brief);
  const warn = $("briefWarn");
  // ⚠️ Pas « MÊME PARTIE » : le lien ne porte ni l'allure ni l'appareil, et l'un
  // comme l'autre changent les manches.
  warn.textContent = t("defiATenu")(ghostFinal(r), rule.id === regleDuLien.id);
  warn.classList.remove("hidden");
  $("btnGo").textContent = rule.watchRelease === " " ? t("goMaintiens") : t("goDefi");
  // Le run du jour clos laissait COMMENCER verrouillé : un défi n'a pas d'essais.
  $<HTMLButtonElement>("btnGo").disabled = false;
  renderPace();
  show("brief");
}
