/**
 * CE QUE LE JEU RÉPOND à un verdict : son, vibration, éclats.
 */
import { FIELD_H, FIELD_W } from "../engine/types";
import type { Entity, Outcome, Round } from "../engine/types";
import { TOUCH_ONLY } from "../appareil";
import { t, tp } from "../i18n";
import { musicApi, sfx } from "../audio";
import { jeu } from "./etat";
import { $, hud, scene } from "./socle";

/**
 * LE PIÈGE DÉJOUÉ — DU SON ET UNE VIBRATION, PLUS UN PANNEAU.
 *
 * Il y avait ici une annonce écrite : « TU N'AS RIEN FAIT · PIÈGE DÉJOUÉ », la
 * consigne qui piégeait, et l'avancement de la carte. Elle a d'abord été
 * déplacée hors du terrain parce qu'elle le recouvrait, puis retirée : demandé
 * après essai, « juste un petit retour haptique suffit ».
 *
 * C'est le bon arbitrage, et il tient en une phrase : le joueur qui vient de
 * NE RIEN FAIRE sait déjà pourquoi. Lui expliquer son propre geste au moment où
 * la manche suivante s'ouvre, c'est occuper les deux secondes pendant
 * lesquelles il doit lire autre chose. Le retour doit se sentir, pas se lire.
 *
 * Restent trois canaux, tous instantanés et tous hors du chemin de lecture :
 * `sfx.trapAvoided()` (le seul son de félicitation du jeu), le flash violet et
 * la secousse du canvas, et cette vibration.
 */

/**
 * Vibration courte, si l'appareil sait le faire.
 *
 * ⚠️ Silencieuse en cas d'échec, et jamais conditionnée à autre chose que la
 * présence de l'API : `navigator.vibrate` n'existe pas sur iOS et lève sur
 * certains navigateurs de bureau quand la page n'a pas encore reçu de geste.
 * Un retour d'agrément ne doit jamais pouvoir interrompre une manche.
 *
 * Deux impulsions brèves séparées d'une pause, comme les deux notes montantes
 * du son : c'est le même événement, dit deux fois au même rythme.
 */
function vibrePiegeDejoue(): void {
  vibre([18, 40, 26]);
}

/**
 * LA PIÈCE TOUCHÉE répond au doigt, avant le verdict : elle se gonfle, un
 * anneau de sa couleur s'en détache (`scene.touche`) et, au doigt, une
 * vibration de 8 ms. Rien ne s'il n'y a pas de pièce sous le doigt — l'onde
 * du point de clic suffit à dire « le jeu t'a entendu ».
 *
 * Elle ne dit RIEN du verdict : une pièce interdite répond comme une autre.
 * Répondre autrement trahirait le piège avant la mort (§6 n°5).
 */
export function pieceTouchee(round: object, ent: Entity | null): void {
  if (!ent) return;
  scene.touche(round, ent, performance.now());
  if (TOUCH_ONLY) vibre(8);
}

/** Une vibration, jamais une erreur : voir `vibrePiegeDejoue`. */
export function vibre(motif: number | number[]): void {
  try {
    navigator.vibrate?.(motif);
  } catch {
    /* appareil sans vibreur, ou geste utilisateur pas encore reçu */
  }
}

/**
 * Le point de la faute, pour la rupture : le dernier clic s'il date de cette
 * manche (une mauvaise pièce, un vide), sinon le centre du terrain (le temps
 * écoulé n'a pas de point).
 */
export function pointDeFaute(depuis: number): { x: number; y: number } {
  return jeu.lastClick.t >= depuis ? { x: jeu.lastClick.x, y: jeu.lastClick.y } : { x: FIELD_W / 2, y: FIELD_H / 2 };
}

/**
 * Réaction sonore et visuelle à un verdict. Les deux origines possibles
 * (une action du joueur, ou l'expiration de la fenêtre) passent par ici :
 * sinon on double le son de mort, ce qui s'entend immédiatement.
 */
export function react(outcome: Outcome, comboBefore: number, manche: Round): void {
  if (!jeu.session) return;
  /*
   * Un pas intermédiaire ne renvoyait RIEN — ni son, ni particule.
   *
   * Une consigne en plusieurs temps (séquence, ou n'importe quelle consigne
   * portée par LE JUMEAU, qui double toutes les étapes) laissait donc le
   * joueur sans le moindre accusé de réception après son premier geste. Dans
   * une fenêtre d'une seconde et demie, on ne distingue pas « c'est pris » de
   * « le jeu ne m'a pas entendu » : on en conclut que la consigne ne se valide
   * pas alors qu'on la respecte.
   */
  if (outcome.kind === "pending") {
    sfx.step();
    scene.burst(jeu.lastClick.x, jeu.lastClick.y, jeu.lastClick.color, 4, 110);
    return;
  }
  if (outcome.kind === "survive") {
    jeu.serie++;
    if (outcome.trap) {
      const t = performance.now();
      sfx.trapAvoided();
      scene.burstScreen("#CFC9F2");
      scene.flashViolet(t);
      scene.kick(t, 0.45);
      vibrePiegeDejoue();
    } else {
      sfx.success(comboBefore);
      scene.impact(jeu.lastClick.x, jeu.lastClick.y, jeu.lastClick.color, jeu.serie, performance.now(), jeu.lastClick.r);
    }
    // Le score SAUTE à chaque manche tenue : la réussite se sent sur le
    // chiffre qu'on regarde, pas seulement à l'oreille.
    const sc = $("fScore");
    sc.classList.remove("a-monte");
    void sc.offsetWidth;
    sc.classList.add("a-monte");
    return;
  }
  if (outcome.kind !== "death") return;

  // encore en échauffement : la manche est perdue mais le run continue
  if (jeu.session.phase === "playing") {
    /*
     * LE PARCOURS : une vie vient de tomber. Ça doit se SENTIR — le son de la
     * faute, une secousse franche, le cœur qui s'éteint dans le bandeau et le
     * mot au centre — sans rien arrêter : la manche suivante est déjà là.
     */
    jeu.serie = 0;
    if (jeu.session.vieJustePerdue) {
      jeu.session.vieJustePerdue = false;
      sfx.fail();
      const t = performance.now();
      scene.kick(t, 0.7);
      const p = pointDeFaute(t - manche.durationMs);
      scene.burst(p.x, p.y, "#F74058", 18, 320);
      hud.setVies(jeu.session.vies, jeu.session.viesMax);
      hud.announce(tp().vieperdue);
      vibre(60);
      return;
    }
    sfx.grace();
    return;
  }
  jeu.serie = 0;
  sfx.fail();
  musicApi.cut();
  {
    // LA RUPTURE : la mort casse le terrain — voir `render/intensite.ts`.
    const t = performance.now();
    const p = pointDeFaute(t - manche.durationMs);
    scene.rompt(p.x, p.y, t);
    scene.kick(t, outcome.cause === "macro" ? 1.4 : 1.1);
    vibre([70, 50, 160]);
  }
  hud.showStamp(
    outcome.cause === "macro"
      ? t("tamponInfraction")
      : outcome.cause === "timeout"
        ? t("tamponLent")
        : t("tamponRate"),
  );
}
