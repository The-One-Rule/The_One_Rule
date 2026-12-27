/**
 * ⚠️ CROCHET DE VÉRIFICATION — DEV SEULEMENT, jamais dans le bundle livré
 * (`import.meta.env.DEV` est remplacé par `false` à la compilation, et Vite
 * élimine le bloc). Il joue la bonne réponse de la manche en cours, pour que
 * les captures d'écran de l'écran de NIVEAU RÉUSSI se fassent sans pilote
 * humain. Il ne touche pas au moteur : il passe par `send`, comme un clic.
 */
import type { Round } from "../engine/types";
import { colorHex } from "../render/scene";
import { dernierMultiDraw, mancheVue } from "./boucle";
import { jeu } from "./etat";
import { send, sendOrMulti } from "./partie";
import { multi } from "./salon";
import { cv, scene } from "./socle";
import { tuto } from "./tutoriel";

if (import.meta.env.DEV) {
  /** Le crochet touche la pièce comme un doigt : le retour part de là. */
  const vise = (e: Round["ents"][number]): void => {
    jeu.lastClick = { x: e.x, y: e.y, color: colorHex(e.color), r: e.r, t: performance.now() };
  };
  (window as unknown as { __tor: unknown }).__tor = {
    get intensite(): number {
      return scene.intensite;
    },
    get serie(): number {
      return jeu.serie;
    },
    joue(): string {
      if (!jeu.session || jeu.session.phase !== "playing") return "idle";
      const r = jeu.session.round;
      if (r.steps.length === 0) return "wait";
      const juge = (e: Round["ents"][number]): boolean =>
        jeu.session!.rule.judge({ kind: "click", ent: e, x: e.x, y: e.y }, { round: r } as never) === null;
      for (const step of r.steps) {
        if (step.kind === "key") send({ kind: "key", key: step.key });
        else if (step.kind === "hold") {
          // MAINTENIR : l'appui maintenant, le lever une fois le temps tenu.
          const e = r.ents[step.idx]!;
          send({ kind: "click", ent: e, x: e.x, y: e.y });
          setTimeout(() => send({ kind: "lift", ent: e, x: e.x, y: e.y }), step.ms + 40);
          return "hold";
        } else if (step.kind === "drop") {
          const e = r.ents[step.idx]!;
          send({ kind: "lift", ent: e, x: e.x, y: e.y });
        } else {
          const e =
            step.kind === "click"
              ? r.ents[step.idx]
              : r.ents.find((x) => juge(x) && (step.kind !== "clickAnyExcept" || x.color !== step.color));
          if (e) {
            vise(e);
            send({ kind: "click", ent: e, x: e.x, y: e.y });
          }
        }
      }
      return "played";
    },
    get phase(): string {
      return jeu.session?.phase ?? "none";
    },
    /** Joue la bonne réponse de la manche MULTI en cours (dev seulement). */
    joueMulti(): string {
      const d = dernierMultiDraw;
      if (!d?.round || !d.rule || !multi.isPlayingMulti()) return "idle";
      const r = d.round;
      if (r.steps.length === 0) return "wait";
      // Une fois par manche, et pas avant 460 ms (LA SECONDE interdit 400).
      const vu = mancheVue.get(r);
      const maintenant = performance.now();
      if (vu === undefined) {
        mancheVue.set(r, maintenant);
        return "vu";
      }
      if (vu < 0) return "joue";
      if (maintenant - vu < 460) return "attend";
      mancheVue.set(r, -1);
      const regle = d.rule;
      const permis = (e: Round["ents"][number]): boolean =>
        regle.judge({ kind: "click", ent: e, x: e.x, y: e.y }, { round: r, elapsedMs: 9999 } as never) === null;
      for (const step of r.steps) {
        if (step.kind === "key") continue;
        if (step.kind === "hold") {
          const e = r.ents[step.idx]!;
          sendOrMulti({ kind: "click", ent: e, x: e.x, y: e.y });
          setTimeout(() => sendOrMulti({ kind: "lift", ent: e, x: e.x, y: e.y }), step.ms + 60);
          return "hold";
        }
        if (step.kind === "drop") {
          const e = r.ents[step.idx]!;
          sendOrMulti({ kind: "lift", ent: e, x: e.x, y: e.y });
          continue;
        }
        const e =
          step.kind === "click"
            ? r.ents[step.idx]
            : r.ents.find((x) => permis(x) && (step.kind !== "clickAnyExcept" || x.color !== step.color));
        if (e) {
          vise(e);
          sendOrMulti({ kind: "click", ent: e, x: e.x, y: e.y });
        }
      }
      return "played";
    },
    /** Le champ en coordonnées de PAGE — pour mesurer un recouvrement. */
    /** Les pièces du tutoriel en coordonnées de PAGE, et laquelle est la cible. */
    tutoPieces(): { x: number; y: number; color: string; cible: boolean }[] {
      const m = tuto?.manche;
      if (!m) return [];
      const r = cv.getBoundingClientRect();
      return m.round.ents.map((e) => {
        const p = scene.versEcran(e.x, e.y);
        return { x: r.x + p.x, y: r.y + p.y, color: e.color, cible: m.cible !== null && m.round.ents[m.cible] === e };
      });
    },
    champ(): { x: number; y: number; w: number; h: number } {
      const f = scene.fieldRect();
      const r = cv.getBoundingClientRect();
      return { x: r.x + f.x, y: r.y + f.y, w: f.w, h: f.h };
    },
  };
}
