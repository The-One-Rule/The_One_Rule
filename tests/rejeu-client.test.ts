/**
 * LE SCORE AFFICHÉ EST LE SCORE REJOUÉ.
 *
 * `verify-entrees` rejoue des journaux écrits à la main ; ici c'est la vraie
 * `Session`, avec ce qu'un appareil lui inflige : des images irrégulières, des
 * clics entre deux images, un onglet masqué en pleine manche. Avant le
 * 27/12/2026, 2 à 9 % des runs du jour simulés rendaient au serveur un score
 * plus bas que celui de l'écran — cinq manches de moins en moyenne.
 *
 * Le joueur simulé est honnête mais humain : lent par moments, parfois hors
 * délai, parfois à côté. Tout son hasard est graîné, donc le test est stable.
 */
import { describe, expect, it } from "vitest";
import { CATALOGUE_SOLO } from "../src/engine/instructions";
import { mulberry32 } from "../src/engine/rng";
import type { Action } from "../src/engine/types";
import { verifyRun } from "../src/engine/verify";
import { dailySeed, ruleOfDay } from "../src/game/daily";
import { Session } from "../src/game/session";

interface Conditions {
  /** Durée d'une image, en ms (plus ou moins la moitié). */
  image: number;
  /** Temps de réaction moyen. */
  reaction: number;
  /** Onglet masqué `ms` pendant cette manche. */
  trou?: { manche: number; ms: number };
}

interface Geste {
  at: number;
  action: Action;
}

/** Les gestes d'un joueur qui répond juste, à partir de `at`. */
function gestesDe(s: Session, at: number, hasard: () => number): Geste[] {
  const r = s.round;
  const permis = (e: (typeof r.ents)[number]): boolean =>
    s.rule.judge({ kind: "click", ent: e, x: e.x, y: e.y }, { round: r, elapsedMs: 9999 }) === null;
  const plan: Geste[] = [];
  for (const st of r.steps) {
    if (st.kind === "key") plan.push({ at, action: { kind: "key", key: st.key } });
    else {
      const e =
        st.kind === "click" || st.kind === "hold" || st.kind === "drop"
          ? r.ents[st.idx]!
          : r.ents.find((x) => permis(x) && (st.kind !== "clickAnyExcept" || x.color !== st.color));
      if (!e) break;
      plan.push({ at, action: { kind: st.kind === "drop" ? "lift" : "click", ent: e, x: e.x, y: e.y } });
      if (st.kind === "hold") {
        at += st.ms + 40 * hasard();
        plan.push({ at, action: { kind: "lift", ent: e, x: e.x, y: e.y } });
      }
    }
    at += 180 + 160 * hasard();
  }
  return plan;
}

function joue(jour: number, c: Conditions): { ecran: number; serveur: number; splits: number; enRetard: number } {
  const hasard = mulberry32(jour * 7919 + Math.round(c.image * 10) + c.reaction);
  const rule = ruleOfDay(jour);
  const seed = dailySeed(jour);
  let t = 1000 + hasard();
  const s = new Session({ mode: "daily", rule, rng: mulberry32(seed), now: t, seed });
  let image = t + hasard() * c.image;
  let vue = -1;
  let plan: Geste[] = [];
  let enRetard = 0;
  let masque = false;
  while (s.phase !== "over") {
    if (s.phase === "playing" && s.level !== vue) {
      vue = s.level;
      plan = gestesDe(s, t + Math.max(420, c.reaction * (0.5 + hasard())), hasard);
    }
    if (c.trou && !masque && s.level === c.trou.manche) {
      masque = true;
      image += c.trou.ms;
      plan = plan.map((g) => ({ ...g, at: g.at + c.trou!.ms }));
    }
    const g = plan[0];
    if (g && g.at < image && s.phase === "playing") {
      plan.shift();
      t = g.at;
      if (s.elapsed(t) >= s.round.durationMs) enRetard++;
      s.input(g.action, t);
    } else {
      t = image;
      s.tick(t);
      image += c.image * (0.5 + hasard());
    }
  }
  const v = verifyRun({ seed, ruleId: rule.id, mode: "daily", inputs: s.log, catalogue: CATALOGUE_SOLO });
  return { ecran: s.end!.score, serveur: v.ok ? v.score : -1, splits: s.splits.length, enRetard };
}

/** Les jours où la règle se tient au clavier demanderaient de simuler ESPACE. */
const JOURS = Array.from({ length: 400 }, (_, i) => i).filter((j) => ruleOfDay(j).id !== "mainGauche");

describe("le run du jour, à l'écran et au rejeu", () => {
  const cas: Array<[string, Conditions]> = [
    ["un écran à 60 images par seconde", { image: 16.7, reaction: 900 }],
    ["un téléphone à 30 images par seconde", { image: 33.3, reaction: 900 }],
    ["un appareil qui rame", { image: 140, reaction: 700 }],
  ];
  for (const [nom, c] of cas) {
    it(`⚠️ rend le même score — ${nom}`, () => {
      let enRetard = 0;
      let loin = 0;
      for (const jour of JOURS) {
        const r = joue(jour, c);
        expect(r.serveur, `jour ${jour}`).toBe(r.ecran);
        enRetard += r.enRetard;
        loin += r.ecran > 8 ? 1 : 0;
      }
      // Sans clic hors délai ni run un peu long, l'égalité ne prouverait rien.
      expect(enRetard).toBeGreaterThan(0);
      expect(loin).toBeGreaterThan(JOURS.length / 5);
    });
  }

  it("⚠️ un onglet masqué en pleine manche ne décale pas la suite", () => {
    let passes = 0;
    for (const jour of JOURS.slice(0, 120)) {
      for (const manche of [3, 5, 9]) {
        const r = joue(jour, { image: 16.7, reaction: 500, trou: { manche, ms: 8000 } });
        expect(r.serveur, `jour ${jour}, manche ${manche}`).toBe(r.ecran);
        if (r.ecran > manche + 1) passes++;
      }
    }
    // Les manches qu'on tient en s'abstenant : elles survivent au trou.
    expect(passes).toBeGreaterThan(20);
  });

  it("chaque manche franchie a son temps de passage, échauffement raté compris", () => {
    // Un défi compte ses manches dans `splits` : une de moins, et il annonce
    // une cible que le joueur n'a pas faite.
    for (const jour of JOURS.slice(0, 60)) {
      const r = joue(jour, { image: 16.7, reaction: 1500 });
      expect(r.splits, `jour ${jour}`).toBe(r.ecran);
    }
  });
});
