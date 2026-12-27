/**
 * LA MESURE : son démarrage, la visite en cours, et le choix du joueur.
 *
 * Quatre chiffres, et rien d'autre : D1, D7, durée médiane de session, taux de
 * partage. Ce sont eux qui décident si le projet continue.
 */
import * as P from "../game/progress";
import { cleanEnv } from "../env";
import { sfx } from "../audio";
import { flush, initAnalytics, setAnalyticsEnabled, track } from "../analytics";
import { identifiantDuJour } from "../analytics/identifiant";
import { jeu } from "./etat";
import { poseInter } from "./reglages";
import { $ } from "./socle";

/** `setupAnalytics` est passé : avant lui, il n'y a rien à redater. */
export let mesurePrete = false;

/**
 * L'endpoint de mesure, lu UNE fois.
 *
 * Hissé au niveau du module parce que deux endroits en dépendent désormais :
 * l'initialisation, et la décision de proposer le bandeau après la première
 * partie. `cleanEnv` reste indispensable — un BOM devant l'URL rend chaque
 * envoi silencieusement 404 (piège déjà payé, voir `setupAnalytics`).
 */
export const ENDPOINT_MESURE = cleanEnv(import.meta.env.VITE_COLLECT_URL as string | undefined);

let visitStart = performance.now();

/** Première ouverture, ou retour un autre jour. */
export function noteVisite(): void {
  P.mutate((st) => {
    if (st.metrics.firstDay < 0) {
      st.metrics.firstDay = jeu.day;
      track("first_open", {});
    } else if (st.metrics.lastDay !== jeu.day) {
      // sinceFirst permet de reconstruire la courbe de rétention côté rapport
      track("day_return", {
        sinceFirst: jeu.day - st.metrics.firstDay,
        streak: st.streak.count,
      });
    }
    st.metrics.lastDay = jeu.day;
  });
}

export function setupAnalytics(): void {
  const s = P.load();
  /*
   * L'URL est NETTOYÉE avant usage.
   *
   * Une variable d'environnement traverse des mains et des shells : elle
   * arrive avec un espace, un retour ligne, ou — vécu en production — un BOM
   * UTF-8 collé devant, parce que Windows PowerShell en ajoute un quand il
   * encode une valeur passée par un tube. Le résultat est indétectable :
   * l'endpoint devient "﻿/api/collect", chaque envoi part en 404, le jeu
   * tourne parfaitement et la mesure ne collecte rien pendant des jours.
   *
   * Le bon endroit pour s'en protéger est ici, une fois, plutôt que dans
   * chaque procédure de déploiement.
   */
  const endpoint = ENDPOINT_MESURE;

  /*
   * L'identifiant de MESURE, pas l'`anonId` (RGPD, 17/12/2026) : celui-ci
   * sert aussi au multijoueur, et ne change jamais. Celui-là est à part, et
   * renouvelé tous les 13 mois — compté depuis sa création, pas depuis la
   * dernière visite. Renouvelé, on efface aussi le premier jour : rien ne
   * doit relier le nouvel identifiant à l'ancien (le prochain événement est
   * un `first_open`, comme pour un inconnu). À sa toute première adoption,
   * le premier jour est GARDÉ : `sinceFirst` continue, la rétention aussi.
   */
  const m = P.mutate((st) => {
    const d = identifiantDuJour({ id: st.metrics.id, idDepuis: st.metrics.idDepuis }, jeu.day);
    st.metrics.id = d.id;
    st.metrics.idDepuis = d.idDepuis;
    if (d.renouvele) {
      st.metrics.firstDay = -1;
      st.metrics.lastDay = -1;
    }
  }).metrics;

  initAnalytics({
    id: m.id,
    day: jeu.day,
    endpoint,
    enabled: s.metrics.on,
  });

  mesurePrete = true;
  noteVisite();

  // pagehide plutôt que unload : c'est le seul événement fiable sur mobile.
  // ⚠️ Il peut tomber PLUSIEURS FOIS pour une même page (retour par le bouton
  // précédent) : chaque visite compte son propre temps, pas le cumul.
  window.addEventListener("pagehide", () => {
    track("visit_end", { ms: Math.round(performance.now() - visitStart) });
    visitStart = performance.now();
    flush();
  });
  window.addEventListener("pageshow", (e) => {
    if (e.persisted) visitStart = performance.now();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flush();
  });

  /*
   * ⚠️ LE BANDEAU NE S'AFFICHE PLUS À L'ARRIVÉE. Voir `proposeMesure()`.
   *
   * Il s'affichait ici, donc avant la première partie. Mesuré sur 139 joueurs
   * réels : 106 — soit 76 % — n'ont JAMAIS lancé une partie. Et mesuré sur un
   * 375×812, le bandeau fait 223 px, soit 27 % de l'écran ; `elementFromPoint`
   * au centre de la faille rend le BANDEAU et non le bouton, donc les deux
   * portes SOLO et MULTI sont inertes tant qu'il est là.
   *
   * Ce n'est pas une preuve de causalité, mais c'est le seul objet qui se
   * tient entre l'arrivée et le jeu, et il tue la seule chose qu'un inconnu
   * regarde en premier.
   */
  refreshMetricsButton();
}

export function refreshMetricsButton(): void {
  poseInter("btnMetrics", P.load().metrics.on);
}

function decideMetrics(on: boolean): void {
  const s = P.mutate((st) => {
    st.metrics.on = on;
    st.metrics.asked = true;
  });
  if (!on) track("optout", {});
  flush();
  setAnalyticsEnabled(on);
  $("notice").classList.add("hidden");
  refreshMetricsButton();
  void s;
}

$("btnMetricsOk").addEventListener("click", () => decideMetrics(true));
$("btnMetricsOff").addEventListener("click", () => decideMetrics(false));
$("btnMetrics").addEventListener("click", () => {
  decideMetrics(!P.load().metrics.on);
  sfx.ui();
});
