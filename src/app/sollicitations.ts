/**
 * CE QUE L'ÉCRAN DE FIN PEUT DEMANDER : un avis, l'installation, la mesure. Une seule
 * demande par écran.
 */
import * as P from "../game/progress";
import { doitDemanderAvis, nettoieAvis } from "../game/avis";
import type { NoteAvis } from "../game/avis";
import { estSafariIos, installAProposer } from "../game/installer";
import type { Plateforme } from "../game/installer";
import { CHAINES, langue, t } from "../i18n";
import { sfx } from "../audio";
import { track } from "../analytics";
import { ENDPOINT_MESURE } from "./mesure";
import { $ } from "./socle";

/** La note choisie, tant que l'avis de cet écran n'est pas clos. */
let avisNote: NoteAvis | null = null;

/** L'avis, une fois dans la vie du joueur — voir `game/avis.ts`. */
export function proposeAvis(mesureDemandee: boolean): boolean {
  const s = P.load();
  const boite = $("avis");
  const montrer = doitDemanderAvis({
    runsAcheves: s.recent.length,
    dejaVu: !!s.avisVu,
    mesureOn: s.metrics.on,
    mesureDemandee,
    collecte: !!ENDPOINT_MESURE,
  });
  if (!montrer) {
    boite.classList.add("hidden");
    return false;
  }
  // Vu dès qu'il paraît : répondu ou non, il ne reviendra pas.
  P.mutate((st) => {
    st.avisVu = true;
  });
  avisNote = null;
  boite.classList.remove("hidden");
  $("avisPlus").classList.add("hidden");
  $("avisMerci").classList.add("hidden");
  boite.querySelector(".avis__notes")!.classList.remove("hidden");
  $<HTMLTextAreaElement>("avisTexte").value = "";
  return true;
}

/*
 * L'INVITATION À INSTALLER — voir `game/installer.ts`.
 *
 * Chrome prête son invite une fois par chargement, et seulement si le site
 * est installable : on la GARDE, sans l'afficher — c'est notre écran de fin,
 * après trois parties, qui la déclenchera sur un geste du joueur.
 */
type InviteInstall = Event & { prompt(): Promise<void>; userChoice: Promise<{ outcome: string }> };
let inviteInstall: InviteInstall | null = null;
window.addEventListener("beforeinstallprompt", (ev) => {
  ev.preventDefault();
  inviteInstall = ev as InviteInstall;
});
const installeDeja = (): boolean =>
  (typeof matchMedia !== "undefined" &&
    (matchMedia("(display-mode: standalone)").matches || matchMedia("(display-mode: fullscreen)").matches)) ||
  (navigator as Navigator & { standalone?: boolean }).standalone === true;
let plateformeInstall: Plateforme | null = null;

export function proposeInstall(autreDemande: boolean): boolean {
  const s = P.load();
  const boite = $("installer");
  plateformeInstall = installAProposer({
    runsAcheves: s.recent.length,
    dejaVu: !!s.installVu,
    installe: installeDeja(),
    autreDemande,
    inviteAndroid: !!inviteInstall,
    safariIos: estSafariIos(navigator.userAgent, navigator.maxTouchPoints || 0),
  });
  if (!plateformeInstall) {
    boite.classList.add("hidden");
    return false;
  }
  P.mutate((st) => {
    st.installVu = true;
  });
  const ios = plateformeInstall === "ios";
  $("installerQuoi").textContent = ios ? t("installerIos") : t("installerAndroid");
  // Sur iPhone il n'y a rien à cliquer : on dit le geste, et on le range.
  $("btnInstaller").classList.toggle("hidden", ios);
  $("btnInstallerNon").textContent = ios ? t("installerCompris") : (CHAINES[langue()]["installer.non"] ?? "");
  boite.classList.remove("hidden");
  track("installer", { plateforme: plateformeInstall, issue: "propose" });
  return true;
}

$("btnInstaller").addEventListener("click", () => {
  sfx.ui();
  const inv = inviteInstall;
  inviteInstall = null;
  $("installer").classList.add("hidden");
  if (!inv) return;
  void inv
    .prompt()
    .then(() => inv.userChoice)
    .then((c) => track("installer", { plateforme: "android", issue: c.outcome === "accepted" ? "accepte" : "refuse" }))
    .catch(() => {});
});
$("btnInstallerNon").addEventListener("click", () => {
  sfx.ui();
  $("installer").classList.add("hidden");
  if (plateformeInstall) track("installer", { plateforme: plateformeInstall, issue: "plus_tard" });
});

function closAvis(): void {
  avisNote = null;
  $("avisPlus").classList.add("hidden");
  $("avis").querySelector(".avis__notes")!.classList.add("hidden");
  $("avisMerci").classList.remove("hidden");
}

for (const b of Array.from(document.querySelectorAll<HTMLButtonElement>(".avis__note"))) {
  b.addEventListener("click", () => {
    const note = Number(b.dataset.note) as NoteAvis;
    sfx.ui();
    // La note part TOUT DE SUITE : un joueur qui ferme l'onglet après son tap
    // a quand même répondu.
    track("avis", { note });
    avisNote = note;
    for (const autre of Array.from(document.querySelectorAll(".avis__note"))) {
      autre.classList.toggle("is-on", autre === b);
    }
    $("avisPlus").classList.remove("hidden");
  });
}
$("btnAvisEnvoyer").addEventListener("click", () => {
  const texte = nettoieAvis($<HTMLTextAreaElement>("avisTexte").value);
  if (texte && avisNote !== null) track("avis_mot", { note: avisNote, texte });
  sfx.ui();
  closAvis();
});
$("btnAvisNon").addEventListener("click", () => {
  sfx.ui();
  closAvis();
});

/**
 * LA MESURE SE DEMANDE APRÈS LA PREMIÈRE PARTIE, PLUS À L'ARRIVÉE.
 *
 * Ce que ça change pour la collecte : RIEN. `metrics.on` vaut déjà `true` par
 * défaut et le bandeau ne conditionnait aucune collecte — il informait, et
 * offrait un refus. Les deux restent vrais, une minute plus tard, sur un écran
 * où le joueur n'a plus rien à faire d'autre. Le réglage MESURE des réglages
 * n'a pas bougé non plus : le refus reste accessible en permanence.
 *
 * ⚠️ L'arbitrage JURIDIQUE reste celui de Pierre. Ce qui est mesuré ici est un
 * fait de produit — 76 % des joueurs n'ont jamais lancé une partie, et cet
 * objet couvrait 27 % de l'écran devant les deux portes du jeu.
 *
 * Une seule sollicitation par écran : quand le bandeau paraît, l'invitation au
 * compte attend le run suivant. Deux demandes empilées sur l'écran de fin, ce
 * serait exactement le mur qu'on vient de retirer de l'accueil.
 */
export function proposeMesure(): boolean {
  const s = P.load();
  if (s.metrics.asked || !ENDPOINT_MESURE) return false;
  $("notice").classList.remove("hidden");
  return true;
}
