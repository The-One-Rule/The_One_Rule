import { FIELD_W } from "../engine/types";
import type { Round } from "../engine/types";
import { TOUCH_ONLY } from "../appareil";
import * as P from "../game/progress";
import { colorHex } from "../render/scene";
import { cacheMicro, cachePastille, cacheToast } from "../render/micro";
import { estPresque, RELANCE_GARDE_MS, vueRelance } from "../render/relance";
import { ligneRival } from "../game/rival";
import { briefCourtDeRegle, composePhrase, langue, t } from "../i18n";
import { MOTIFS, MOTIFS_REGLE } from "../engine/motifs";
import { miniatureSvg, preuveDeMort } from "../render/preuve";
import { ECRITS } from "../i18n-parcours";
import { sfx } from "../audio";
import { track } from "../analytics";
import { jeu } from "./etat";
import { backHome, show } from "./navigation";
import { replay, startRun } from "./partie";
import { rivaux, scoresDuJourVus } from "./rival";
import { multi } from "./salon";
import { $, scene } from "./socle";

/* ------------------------------------------------------------------ *
 * LA CARTE DE RELANCE — voir `render/relance.ts`.
 * ------------------------------------------------------------------ */

/** L'instant où la carte a paru, pour la garde. `0` quand elle est cachée. */
let relanceDepuis = 0;

export function montreRelance(o: {
  score: number;
  ancien: number;
  pile: boolean;
  jour: boolean;
  essaisRestants: number;
  motif: string;
  /** La manche fatale — absente, la carte reste celle d'avant. */
  preuve?: { round: Round; ruleId: string; reason: string };
}): void {
  peintPreuve(o.preuve);
  const v = vueRelance(o.score, o.ancien);
  const boite = $("relance");
  // La carte ne passe pas par `show` : ce qu'il nettoie à chaque changement
  // d'écran resterait peint dessous — mesuré, « À TOI DE JOUER » sous la carte.
  cacheMicro();
  cachePastille();
  cacheToast();
  boite.dataset.vue = v.id;
  $("relanceMotif").textContent = o.motif;
  $("relanceScore").textContent = String(o.score);
  $("relanceUnite").textContent = t("relanceUnite")(o.score, o.pile);
  $("relanceEcart").textContent =
    v.id === "record"
      ? t("relanceRecord")(v.ecart, o.jour)
      : v.id === "egale"
        ? t("relanceEgale")(o.jour)
        : v.id === "presque"
          ? t("relancePresque")(v.ecart, v.ancien, o.jour)
          : v.id === "loin"
            ? t("relanceLoin")(v.ancien, o.jour)
            : t("relancePremier");
  const lr = o.jour
    ? ligneRival(rivaux, scoresDuJourVus, Math.max(0, o.ancien), o.score, (m, v) => estPresque(m, v))
    : null;
  $("relanceRival").textContent = !lr
    ? ""
    : lr.kind === "depasse"
      ? t("rivalDepasse")(lr.noms)
      : lr.kind === "presque"
        ? t("rivalPresque")(lr.nom, lr.manque)
        : t("rivalPart")(lr.part);
  $("relanceEssais").textContent = o.jour ? t("relanceEssais")(o.essaisRestants) : "";
  $("btnRelance").textContent = t("relanceGo")(TOUCH_ONLY);
  boite.classList.remove("hidden");
  boite.classList.add("is-garde");
  relanceDepuis = performance.now();
  setTimeout(() => {
    if (relanceDepuis) boite.classList.remove("is-garde");
  }, RELANCE_GARDE_MS);
  if (v.id === "record") sfx.win();
}

/**
 * LA PREUVE (lot C) : la manche fatale en miniature, la pièce fautive
 * entourée, la consigne, et ce qu'il fallait faire — une phrase.
 */
function peintPreuve(p: { round: Round; ruleId: string; reason: string } | undefined): void {
  const boite = $("relancePreuve");
  if (!p || p.round.ents.length === 0) {
    boite.classList.add("hidden");
    return;
  }
  const ch = ECRITS[langue()];
  const pr = preuveDeMort(
    p.round,
    { x: jeu.lastClick.x, y: jeu.lastClick.y, frais: performance.now() - jeu.lastClick.t < 4000 },
    {
      temps: p.reason === MOTIFS.temps || p.reason === MOTIFS.sequence,
      regle: MOTIFS_REGLE.includes(p.reason),
    },
  );
  // Vue comme À L'ÉCRAN : debout au téléphone, couchée ailleurs (n°16).
  const f = scene.fieldRect();
  const vue = {
    w: f.w,
    h: f.h,
    k: Math.max(f.w, f.h) / FIELD_W,
    ou: (x: number, y: number) => {
      const e = scene.versEcran(x, y);
      return { x: e.x - f.x, y: e.y - f.y };
    },
  };
  $("relanceMini").innerHTML = miniatureSvg(p.round.ents, pr, colorHex, f.w > 0 && f.h > 0 ? vue : undefined);
  $("relancePreuve").classList.toggle("is-debout", f.debout);
  const consigne = composePhrase(p.round.phrase, p.round.text);
  $("relanceConsigne").textContent = consigne;
  $("relanceFallait").textContent =
    pr.fallait === "rien"
      ? ch["preuve.rien"]
      : pr.fallait === "plusVite"
        ? ch["preuve.plusVite"].replace("{c}", consigne)
        : pr.fallait === "sansTaRegle"
          ? ch["preuve.sansTaRegle"].replace("{r}", briefCourtDeRegle(p.ruleId, "").replace(/[.\s]+$/, ""))
          : consigne;
  boite.classList.remove("hidden");
}

export function cacheRelance(): void {
  relanceDepuis = 0;
  $("relance").classList.add("hidden");
}

export const relanceVisible = (): boolean => relanceDepuis > 0;

/** Un appui : on relance, par le brief et son battement de lecture. */
export function relanceUnGeste(): void {
  if (!relanceVisible() || performance.now() - relanceDepuis < RELANCE_GARDE_MS) return;
  sfx.ui();
  track("relance_rejoue", { mode: jeu.pendingMode });
  cacheRelance();
  replay();
  /*
   * ⚠️ LE BRIEF N'EST PAS SAUTÉ, il se lit PENDANT le battement. Enchaîner
   * sans revoir sa règle unique est un bug déjà payé (§8, jour 2). Le
   * battement fait les deux : la règle est à l'écran, et la partie part seule.
   * Si le brief refuse (plus d'essai, tutoriel), on s'arrête sur lui.
   */
  if (jeu.screen === "brief" && !$<HTMLButtonElement>("btnGo").disabled) startRun();
}

/**
 * L'INVITATION APRÈS LA PREMIÈRE PARTIE (maquette, lot B) : TOR est un jeu de
 * soirée, et le moment où l'on vient de comprendre est celui où l'on a envie
 * de le montrer. Une fois, jamais sur un duel ni un classé, jamais sans
 * serveur de salons — et jamais pour un habitué : le drapeau se pose aussi
 * quand on décide de ne PAS la montrer.
 */
export function inviteSiPremiere(manches: number): void {
  if (jeu.challenge || jeu.ranked) return;
  let montrer = false;
  P.mutate((st) => {
    if (st.inviteVue) return;
    st.inviteVue = true;
    montrer = multi.available && st.recent.length <= 2;
  });
  if (!montrer) return;
  $("inviteEyebrow").textContent = ECRITS[langue()]["invite.eyebrow"].replace("{n}", String(manches));
  $("invite").classList.remove("hidden");
  track("invite_vue", { manches });
  $("btnInviteCreer").focus({ preventScroll: true });
}
export function fermeInvite(): void {
  $("invite").classList.add("hidden");
}
$("btnInviteCreer").addEventListener("click", () => {
  sfx.ui();
  fermeInvite();
  track("invite_salon", {});
  multi.depuisAccueil("creer");
});
$("btnInviteSeul").addEventListener("click", () => {
  sfx.ui();
  fermeInvite();
});
$("btnInviteModes").addEventListener("click", () => {
  sfx.ui();
  fermeInvite();
  backHome();
});

export function relanceBilan(): void {
  if (!relanceVisible()) return;
  sfx.ui();
  track("relance_bilan", { mode: jeu.pendingMode });
  show("over");
}

$("relance").addEventListener("click", () => relanceUnGeste());
$("btnRelanceBilan").addEventListener("click", (e) => {
  e.stopPropagation();
  relanceBilan();
});
