/**
 * LE JOUR COURANT, et ce que le joueur en a déjà fait.
 */
import { dayIndex } from "../game/daily";
import * as P from "../game/progress";
import { ensureDay } from "../game/quests";
import { lancementRefuse, scoreDuJour, vueDuJour } from "../render/jour";
import { setAnalyticsDay } from "../analytics";
import { jeu } from "./etat";
import { mesurePrete, noteVisite } from "./mesure";

/**
 * `day` n'est plus une constante de session.
 *
 * Un onglet laissé ouvert après minuit UTC jouait encore la graine d'hier
 * et l'affichait comme aujourd'hui : `day = dayIndex()` ne courait qu'au
 * chargement. Chaque écran qui LIT le jour passe ici d'abord.
 *
 * ⚠️ PAS pendant une partie (`id === null`) NI sur l'écran de fin : le run
 * qui vient de se terminer appartient au jour de sa GRAINE, pas à l'horloge
 * du moment où on montre le score.
 */
export function rafraichitJour(): void {
  const hier = jeu.day;
  jeu.day = dayIndex();
  // Un onglet gardé d'un jour à l'autre est un RETOUR, et la mesure doit le
  // dater d'aujourd'hui : sinon la rétention ne voit que les rechargements.
  if (jeu.day !== hier && mesurePrete) {
    setAnalyticsDay(jeu.day);
    noteVisite();
  }
  const s = P.load();
  ensureDay(s, jeu.day);
  P.save(s);
}

/**
 * Le run du jour est-il épuisé, à l'instant du lancement ?
 *
 * ⚠️ LE GARDE APPARTIENT À `startRun` / `lanceRun`, PAS AUX BOUTONS.
 * `vueDuJour().verrouille` était posé sur COMMENCER et REJOUER, jamais
 * sur le lancement lui-même. Un bouton actif par erreur, un ESPACE, une
 * sync qui n'a pas encore recollé les essais : le quatrième run partait.
 */
export function jourDuRunClos(): boolean {
  if (jeu.pendingMode !== "daily") return false;
  rafraichitJour();
  return lancementRefuse({ mode: jeu.pendingMode, defi: !!jeu.challenge, classe: !!jeu.ranked, vue: vueDuJour(P.load(), jeu.day) });
}

/**
 * Ce que le joueur a fait AU RUN DU JOUR aujourd'hui, ou `null`.
 *
 * `s.daily.score` porte le meilleur des trois essais — c'est un MAXIMUM depuis
 * qu'un second essai raté effaçait un bon premier. Il ne vaut que pour la
 * journée en cours : au changement de jour, `s.daily.day` ne correspond plus et
 * le chiffre d'hier n'a plus rien à comparer.
 */
export function monScoreDuJour(s: P.Save): number | null {
  return scoreDuJour(s, jeu.day);
}
