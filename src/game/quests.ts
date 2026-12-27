import { mulberry32, rPick } from "../engine/rng";
import { recentAverage } from "./progress";
import type { Save } from "./progress";

export type Metric =
  | "runs"
  | "traps"
  | "best"
  /** Le run du jour a ete JOUE — quel qu'ait ete le score. */
  | "dailyPlayed"
  /** Le run du jour a ete mene jusqu'a la 40e manche. Rare, et c'est voulu. */
  | "dailyCleared"
  | "rounds"
  | "noKey";

export interface Quest {
  id: string;
  label: string;
  metric: Metric;
  target: number;
  reward: number;
}

export interface QuestView extends Quest {
  value: number;
  done: boolean;
  claimed: boolean;
}

/* --- quête 1 : présence. Toujours faisable, quel que soit le niveau. --- */
/*
 * ⚠️ « TERMINE LE RUN DU JOUR » N'AVAIT RIEN D'UNE QUÊTE DE PRÉSENCE.
 *
 * Rapporté en playtest, deux fois : « encore la run du jour qui ne se valide pas
 * dans la to-do list ». Elle se validait pourtant exactement comme écrit —
 * `dailyCleared` ne monte que sur un run TERMINÉ, c'est-à-dire quarante manches
 * d'affilée. Or la médiane du premier run d'un joueur est de QUATRE manches.
 *
 * La faute n'est donc pas dans le câblage mais dans le rangement : cette liste
 * promet « toujours faisable, quel que soit le niveau », et celle-là ne l'était
 * pour presque personne. La présence, c'est d'AVOIR JOUÉ. Terminer les quarante
 * manches est un exploit, et il a rejoint la liste EXPLORATION, où il est payé
 * à son prix.
 */
const PRESENCE: Array<(rng: () => number) => Quest> = [
  () => ({ id: "p_daily", label: "Fais ton run du jour", metric: "dailyPlayed", target: 1, reward: 10 }),
  () => ({ id: "p_runs3", label: "Joue 3 parties", metric: "runs", target: 3, reward: 10 }),
  () => ({ id: "p_rounds40", label: "Survis à 40 manches en tout", metric: "rounds", target: 40, reward: 10 }),
];

/* --- quête 2 : exploration. Pousse hors du confort. --- */
const EXPLORATION: Array<(rng: () => number) => Quest> = [
  () => ({ id: "e_traps3", label: "Déjoue 3 pièges", metric: "traps", target: 3, reward: 15 }),
  () => ({ id: "e_traps6", label: "Déjoue 6 pièges", metric: "traps", target: 6, reward: 20 }),
  () => ({ id: "e_nokey", label: "Atteins la manche 8 sans toucher au clavier", metric: "noKey", target: 8, reward: 15 }),
  () => ({ id: "e_rounds80", label: "Survis à 80 manches en tout", metric: "rounds", target: 80, reward: 15 }),
  // Quarante manches d'affilée sur la graine du jour : c'est le seul exploit
  // du lot, et la seule quête qui ne dépende pas du nombre de parties jouées.
  () => ({ id: "e_dailyClear", label: "Termine le run du jour (40 manches)", metric: "dailyCleared", target: 1, reward: 25 }),
];

/**
 * Quête 3 : performance, calée sur le joueur.
 *
 * Un seuil fixe ("atteindre 30") est un mur infranchissable pour un débutant
 * et une formalité de 70 secondes pour un bon joueur. Le seuil suit donc la
 * moyenne des 5 derniers runs : toujours à portée, jamais offert.
 *
 * ⚠️ ELLE SE FIGE AU MATIN (`ensureDay`). Recalculée à chaque lecture, elle
 * suivait le run qu'on venait de finir : « Dépasse 5 » affiché, 12 manches
 * tenues, et la cible passait à 14 avant qu'on la compare. Au premier run d'un
 * joueur, AUCUN score ne pouvait la valider.
 */
const cibleDuJour = (s: Save): number => Math.max(5, Math.round(recentAverage(s) * 1.12) + 1);

function performanceQuest(s: Save): Quest {
  const target = s.quests.cible ?? cibleDuJour(s);
  return {
    id: "x_beat",
    label: `Dépasse ${target} manches dans une partie`,
    metric: "best",
    target,
    reward: 20,
  };
}

export function questsOfDay(day: number, s: Save): Quest[] {
  const rng = mulberry32(day * 97 + 5);
  return [rPick(rng, PRESENCE)(rng), rPick(rng, EXPLORATION)(rng), performanceQuest(s)];
}

/** Remet les compteurs à zéro au changement de jour. */
export function ensureDay(s: Save, day: number): void {
  if (s.quests.day !== day) {
    s.quests = { day, state: {}, claimed: [] };
  }
  s.quests.cible ??= cibleDuJour(s);
  if (s.daily.day !== day) {
    s.daily = { day, played: false, score: 0, cleared: false, essais: 0 };
  }
}

export function viewQuests(s: Save, day: number): QuestView[] {
  return questsOfDay(day, s).map((q) => {
    const value = s.quests.state[q.metric] ?? 0;
    const claimed = s.quests.claimed.includes(q.id);
    return { ...q, value, done: claimed || value >= q.target, claimed };
  });
}

export function bump(s: Save, metric: Metric, value: number, mode: "add" | "max" = "add"): void {
  const cur = s.quests.state[metric] ?? 0;
  s.quests.state[metric] = mode === "add" ? cur + value : Math.max(cur, value);
}

/** Retourne les pièces gagnées et marque les quêtes comme encaissées. */
export function claimAll(s: Save, day: number): number {
  let gained = 0;
  for (const q of viewQuests(s, day)) {
    if (q.done && !q.claimed) {
      gained += q.reward;
      s.quests.claimed.push(q.id);
    }
  }
  s.coins += gained;
  return gained;
}
