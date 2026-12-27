/**
 * L'AMBIANCE : la chaleur de la manche et le cœur qui monte avec la partie.
 */
import { eclatBattement, palierTension, periodeCoeur } from "../render/tension";
import { sfx } from "../audio";
import { appEl, scene } from "./socle";

/* ------------------------------------------------------------------ *
 * La chaleur
 *
 * Une seule grandeur, publiée sur `#app`, que toute la couche d'ambiance
 * consomme en CSS. Elle n'invente rien : elle agrège le temps consommé de la
 * manche en cours et l'avancement de la partie, deux valeurs qui existaient
 * déjà. Le jeu n'en dépend à aucun moment — c'est de la mise en scène.
 *
 * Écrite par crans de 5 % et jamais deux fois de suite à l'identique : écrire
 * une propriété personnalisée invalide le style de tout ce qui l'utilise, et
 * le faire soixante fois par seconde sur une machine modeste coûte plus cher
 * que l'effet ne rapporte.
 * ------------------------------------------------------------------ */
let heatShown = -1;
let criticalShown = false;

export function setHeat(value: number, critical: boolean): void {
  const cran = Math.round(Math.min(1, Math.max(0, value)) * 20) / 20;
  if (cran !== heatShown) {
    heatShown = cran;
    appEl.style.setProperty("--heat", String(cran));
  }
  if (critical !== criticalShown) {
    criticalShown = critical;
    appEl.classList.toggle("is-critical", critical);
  }
}

/* ------------------------------------------------------------------ *
 * La montée — voir `render/tension.ts`
 *
 * Un cœur qui bat de plus en plus vite à mesure que la PARTIE avance, qu'on
 * entend (`sfx.coeur`) et qu'on voit sur le pourtour du terrain, au même
 * instant. Le battement est porté par CETTE boucle, pas par une minuterie :
 * même doctrine que le battement de lecture — un onglet qui ne compose pas
 * ne doit rien jouer, et un filet qui déroule des images doit tout voir.
 * ------------------------------------------------------------------ */
/** Le palier déjà montré ; `-1` = pas encore observé (rien à fêter). */
let palierVu = -1;
let coeurDebut = 0;

export function poseTension(
  manche: number | null,
  grace: number,
  enManche: boolean,
  critique: boolean,
  now: number,
): void {
  if (manche === null) {
    palierVu = -1;
    scene.pression = { voile: 0, eclat: 0 };
    return;
  }
  const p = palierTension(manche, grace);
  if (p.n > palierVu) {
    // Le premier palier observé ne se fête pas : c'est l'état de départ
    // (une reconnexion en pleine partie, un salon qui démarre).
    if (palierVu >= 0) {
      scene.sursaut(now);
      sfx.palier(p.n);
      try {
        navigator.vibrate?.(40);
      } catch {
        /* un appareil sans vibreur joue quand même */
      }
    }
    palierVu = p.n;
  }
  const periode = enManche ? periodeCoeur(p, critique) : 0;
  if (periode && now - coeurDebut >= periode) {
    coeurDebut = now;
    sfx.coeur(p.coeur * (critique ? 1.15 : 1));
  }
  scene.pression = {
    voile: p.voile,
    eclat: periode ? eclatBattement(now - coeurDebut, periode) : 0,
  };
}

/**
 * Chaleur d'une manche en cours.
 *
 * Deux termes : le temps qui se referme ici et maintenant — c'est lui qu'on
 * ressent — et la partie qui avance, qui donne une montée de fond sur toute
 * la durée du run. Le premier pèse le double du second.
 */
export const heatOf = (ratio: number, level: number): number =>
  Math.min(1, ratio * 0.66 + Math.min(1, level / 30) * 0.34);
