/**
 * LES RÉGLAGES : langue, apparence, motifs, son, allure par défaut.
 */
import { fenetreAllure, PACE_CHOICES, PACE_LABELS, windowMs } from "../engine/difficulty";
import * as P from "../game/progress";
import { rankedAvailable } from "../ranked/client";
import { fillOptions } from "../render/option";
import { nomAllure, t } from "../i18n";
import type { Lang } from "../i18n";
import { setEnabled, setMusicEnabled, sfx } from "../audio";
import { oublieVitrine, renderHome } from "./accueil";
import { renderCodex } from "./cartes";
import { jeu } from "./etat";
import { refreshMetricsButton } from "./mesure";
import { backHome } from "./navigation";
import { multi } from "./salon";
import { $, appEl, scene } from "./socle";

function choisitLangue(lang: Lang): void {
  const s = P.load();
  if (s.lang === lang) return;
  s.lang = lang;
  P.save(s);
  sfx.ui();
  renderHome();
  // Le multi ne se repeint pas tout seul : ses ecrans attendent le serveur.
  multi.onLangue();
  if (jeu.screen === "codex") renderCodex();
  if (jeu.screen === "reglages") renderReglages();
  oublieVitrine();
}

/**
 * Les libellés des réglages.
 *
 * Ils étaient rafraîchis par `renderHome` du temps où ils vivaient dans son
 * pied. Depuis qu'ils ont leur écran, c'est lui qui les porte — sinon SON et
 * MUSIQUE affichent l'état d'avant le dernier changement, ce qui est
 * exactement le genre de mensonge qu'un bouton bascule ne pardonne pas.
 */
export function renderReglages(): void {
  const s = P.load();
  poseInter("btnSound", s.sound);
  poseInter("btnMusic", s.music);
  appliqueMotifs(s.daltonien);
  renderTheme();
  poseInter("btnPhotosAutres", s.photosAutres);
  refreshMetricsButton();
  renderAllureDefaut();
}

/*
 * ⚠️ UN INTERRUPTEUR NE S'ÉCRIT PAS EN `textContent`.
 *
 * Il porte deux `<i>` — la face ON et la face OFF, toutes deux visibles — et
 * une écriture les détruirait. C'est exactement le piège des cartes de
 * l'accueil (`tests/cartes.test.ts`), payé une fois de plus au même endroit :
 * un élément à enfants ne se met à jour que par sa CLASSE.
 *
 * Et il annonce son état aux lecteurs d'écran par `aria-checked`, que la
 * couleur ne dit pas.
 */
export function poseInter(id: string, on: boolean): void {
  const b = $(id);
  b.classList.toggle("is-on", on);
  b.setAttribute("aria-checked", String(on));
}

/**
 * L'allure par défaut de l'entraînement, réglée ICI.
 *
 * Elle n'existait que dans le brief, donc introuvable : un joueur qui trouve
 * le jeu trop rapide n'a aucune raison d'aller la chercher au moment précis
 * où il vient de choisir une règle. Le défaut du joueur est 2 (DÉBUT), et
 * c'est le chiffre que ce réglage sert à défaire.
 */
function renderAllureDefaut(): void {
  const current = P.load().trainingPace;
  const hote = $("rglAllure");
  // De la plus LENTE à la plus rapide : une jauge qui descend de gauche à
  // droite se lit à l'envers. `PACE_CHOICES` les donne dans l'autre sens.
  const lentesDabord = [...PACE_CHOICES].sort((a, b) => b - a);
  fillOptions(
    hote,
    lentesDabord.map((v, i) => ({
      value: String(v),
      label: nomAllure(v, PACE_LABELS[v] ?? String(v)),
      hint: `${Math.round(fenetreAllure(windowMs(10), v))} MS`,
      level: i + 1,
      steps: lentesDabord.length,
      icon: "bars" as const,
      selected: v === current,
      aria: `${nomAllure(v, PACE_LABELS[v] ?? String(v))} — ${Math.round(fenetreAllure(windowMs(10), v))} ms`,
    })),
  );
  for (const btn of Array.from(hote.children)) {
    btn.addEventListener("click", () => {
      sfx.ui();
      P.mutate((st) => {
        st.trainingPace = Number((btn as HTMLElement).dataset.value);
      });
      renderAllureDefaut();
    });
  }
}

/*
 * L'APPARENCE — AUTO, CLAIR ou SOMBRE.
 *
 * Le jeu se joue le soir, entre amis : c'est là qu'ont eu lieu tous les
 * playtests. Une page sable plein écran dans une pièce éteinte éblouit, et la
 * première identité du jeu était justement « Nocturne ». AUTO suit le système ;
 * les deux autres le forcent.
 *
 * ⚠️ Le CSS décide seul en AUTO (`prefers-color-scheme`), mais le CANVAS ne lit
 * pas de CSS : il faut lui dire si la page est sombre, et le lui redire quand
 * le système bascule en cours de partie. D'où l'écoute du `matchMedia`, posée
 * une fois.
 */
const nuitSysteme =
  typeof matchMedia === "function" ? matchMedia("(prefers-color-scheme: dark)") : null;

export function appliqueTheme(theme: P.Theme): void {
  const racine = document.documentElement;
  if (theme === "auto") delete racine.dataset.theme;
  else racine.dataset.theme = theme;
  scene.sombre = theme === "sombre" || (theme === "auto" && !!nuitSysteme?.matches);
}

nuitSysteme?.addEventListener?.("change", () => appliqueTheme(P.load().theme));

function renderTheme(): void {
  const courant = P.load().theme;
  const hote = $("rglTheme");
  fillOptions(
    hote,
    P.THEMES.map((v) => ({
      value: v,
      label: t("themeNom")(v),
      level: 0,
      steps: 0,
      icon: "dots" as const,
      selected: v === courant,
      compact: true,
    })),
  );
  for (const btn of Array.from(hote.children)) {
    btn.addEventListener("click", () => {
      sfx.ui();
      const st = P.mutate((x) => {
        x.theme = (btn as HTMLElement).dataset.value as P.Theme;
      });
      appliqueTheme(st.theme);
      renderTheme();
    });
  }
}

/**
 * Pose le second canal partout où il doit l'être.
 *
 * Trois surfaces, et trois seulement — le reste du jeu porte DÉJÀ un second
 * canal et n'a rien à changer : les plaques distinguent vivant et mort par un
 * remplissage plein contre un liseré, le verdict de fin porte le mot autant
 * que le filet, et l'état critique parle à l'oreille (`sfx.urgent`) au même
 * seuil qu'à l'œil.
 *
 * Restaient les pièces — la trame du canevas — et la frise de fin de run, qui
 * est une suite de carrés de couleur pure sans aucune autre marque. La classe
 * sur `#app` laisse la feuille de style traiter la seconde.
 */
export function appliqueMotifs(on: boolean): void {
  scene.daltonien = on;
  appEl.classList.toggle("is-motifs", on);
  poseInter("btnMotifs", on);
}
$("btnLangFr").addEventListener("click", () => choisitLangue("fr"));
$("btnLangEn").addEventListener("click", () => choisitLangue("en"));
$("btnReglagesBack").addEventListener("click", () => backHome());
$("btnSound").addEventListener("click", () => {
  const s = P.mutate((st) => {
    st.sound = !st.sound;
  });
  setEnabled(s.sound);
  $("btnRanked").classList.toggle("hidden", !rankedAvailable());
  poseInter("btnSound", s.sound);
  sfx.ui();
});

$("btnMusic").addEventListener("click", () => {
  const s = P.mutate((st) => {
    st.music = !st.music;
  });
  setMusicEnabled(s.music);
  poseInter("btnMusic", s.music);
  sfx.ui();
});

$("btnPhotosAutres").addEventListener("click", () => {
  const s = P.mutate((st) => {
    st.photosAutres = !st.photosAutres;
  });
  poseInter("btnPhotosAutres", s.photosAutres);
  sfx.ui();
});

$("btnMotifs").addEventListener("click", () => {
  const s = P.mutate((st) => {
    st.daltonien = !st.daltonien;
  });
  appliqueMotifs(s.daltonien);
  sfx.ui();
});
