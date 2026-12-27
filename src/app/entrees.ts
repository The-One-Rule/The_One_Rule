/**
 * LES ENTRÉES : le doigt, la souris et le clavier.
 */
import { colorHex } from "../render/scene";
import type { GesteAffiche } from "../render/scene";
import { unlock } from "../audio";
import { annonceSuite, fermeAnnonce } from "./annonce";
import { jeu } from "./etat";
import { backHome } from "./navigation";
import { abandon, replay, send, sendOrMulti, startRun } from "./partie";
import { pieceTouchee } from "./reactions";
import { fermeInvite, relanceBilan, relanceUnGeste, relanceVisible } from "./relance";
import { multi } from "./salon";
import { $, isTyping, scene } from "./socle";
import { finitOnboarding, premierCoup, quittePremierCoup, rejoueTempsTuto, tuto, tutoClic } from "./tutoriel";

export let spaceDown = false;

/** Le geste en cours, complété de la position du doigt pour un glisser. */
export function gesteAffiche(): GesteAffiche | null {
  const g = jeu.session ? jeu.session.geste(performance.now()) : multi.geste();
  if (!g) return null;
  if (g.kind === "hold") return g;
  return { kind: "drag", idx: g.idx, x: doigt?.x ?? null, y: doigt?.y ?? null };
}

/** Où est le doigt pendant un appui, en coordonnées de champ — pour GLISSER. */
let doigt: { x: number; y: number } | null = null;

$("cv").addEventListener("pointerdown", (ev) => {
  const e = ev as PointerEvent;
  e.preventDefault();
  unlock();

  // Le tutoriel d'abord : pendant ses deux temps joués, aucune session
  // n'existe et c'est lui qui juge.
  if (tuto?.manche) {
    const { x, y } = scene.toField(e.clientX, e.clientY);
    scene.flash(x, y, performance.now());
    const ent = scene.hit(tuto.manche.round.ents, x, y);
    pieceTouchee(tuto.manche.round, ent);
    if (ent) scene.burst(x, y, colorHex(ent.color), 10, 190);
    tutoClic(ent ? ent.idx : null);
    return;
  }

  if (jeu.session?.phase === "playing") {
    const { x, y } = scene.toField(e.clientX, e.clientY);
    scene.flash(x, y, performance.now());
    const ent = scene.hit(jeu.session.round.ents, x, y);
    pieceTouchee(jeu.session.round, ent);
    jeu.lastClick = { x, y, color: ent ? colorHex(ent.color) : "#EFEAE0", r: ent ? scene.rayon(ent) : 34, t: performance.now() };
    captureDoigt(e);
    doigt = { x, y };
    send({ kind: "click", ent, x, y });
    return;
  }

  if (multi.isPlayingMulti()) {
    const round = multi.peekRound();
    if (!round) return;
    const { x, y } = scene.toField(e.clientX, e.clientY);
    scene.flash(x, y, performance.now());
    const ent = scene.hit(round.ents, x, y);
    pieceTouchee(round, ent);
    jeu.lastClick = { x, y, color: ent ? colorHex(ent.color) : "#EFEAE0", r: ent ? scene.rayon(ent) : 34, t: performance.now() };
    captureDoigt(e);
    doigt = { x, y };
    sendOrMulti({ kind: "click", ent, x, y });
  }
});

/**
 * LE LEVER — MAINTENIR et GLISSER se concluent là. `multi.trySendMultiAction`
 * ne l'envoie que s'il répond à quelque chose ; ailleurs, il ne coûte rien.
 */
function leve(ev: Event): void {
  doigt = null;
  const round =
    jeu.session?.phase === "playing" ? jeu.session.round : multi.isPlayingMulti() ? multi.peekRound() : null;
  if (!round) return;
  const e = ev as PointerEvent;
  const { x, y } = scene.toField(e.clientX, e.clientY);
  const ent = scene.hit(round.ents, x, y);
  jeu.lastClick = { x, y, color: ent ? colorHex(ent.color) : "#EFEAE0", r: ent ? scene.rayon(ent) : 34, t: performance.now() };
  sendOrMulti({ kind: "lift", ent, x, y });
}

/**
 * ⚠️ LA CAPTURE : un glisser qui sort du canvas doit encore LEVER sur lui.
 * Sans elle, le `pointerup` tombe sur un autre élément, le lever n'est jamais
 * envoyé, et la manche expire sur « séquence inachevée ».
 */
function captureDoigt(e: PointerEvent): void {
  try {
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
  } catch {
    /* un navigateur sans capture joue quand même */
  }
}
$("cv").addEventListener("pointerup", leve);
$("cv").addEventListener("pointercancel", leve);

$("cv").addEventListener("pointermove", (ev) => {
  const solo = jeu.session?.phase === "playing";
  if (!solo && !multi.isPlayingMulti()) return;
  const { x, y } = scene.toField((ev as PointerEvent).clientX, (ev as PointerEvent).clientY);
  if (doigt) doigt = { x, y };
  if (!solo) multi.sendCursor(x, y);
});

window.addEventListener("keydown", (e) => {
  if (isTyping(e.target)) {
    if (e.key === "Escape") {
      e.preventDefault();
      multi.blurChat();
    }
    return;
  }
  /*
   * ⚠️ UN RACCOURCI N'EST PAS UNE RÉPONSE. Ctrl+C en pleine partie tuait sur
   * « mauvaise touche », et Ctrl+R sur la carte de relance relançait un run au
   * lieu de recharger la page.
   */
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === "Enter" && multi.chatAvailable()) {
    e.preventDefault();
    multi.focusChat();
    return;
  }
  if (e.key === " ") {
    /*
     * Sur un écran de menu, ESPACE appuie sur le bouton qui a le focus, comme
     * partout ailleurs. Le brief garde la sienne (elle lance), et l'écran de
     * jeu aussi (elle se tient).
     */
    const surBouton =
      jeu.screen !== null && jeu.screen !== "brief" && e.target instanceof Element && !!e.target.closest("button, summary");
    if (!surBouton) e.preventDefault();
    spaceDown = true;
  }
  unlock();

  // La carte « Raté » du tutoriel ne répondait qu'au pointeur.
  if (tuto?.rate && (e.key === "Enter" || e.key === " ") && !e.repeat) {
    e.preventDefault();
    rejoueTempsTuto();
    return;
  }

  // L'annonce de fin d'échauffement se referme aussi à ENTRÉE — jamais à
  // ESPACE, qu'une règle à maintien fait tenir enfoncée et dont la répétition
  // la refermerait sans qu'on l'ait lue.
  // L'invitation ouverte : ÉCHAP la referme, et aucun raccourci n'agit sur
  // l'écran qu'elle couvre (R relancerait un run derrière elle).
  if (!$("invite").classList.contains("hidden")) {
    if (e.key === "Escape") {
      e.preventDefault();
      fermeInvite();
    }
    return;
  }

  if (annonceSuite) {
    if (e.key === "Enter" && !e.repeat) {
      e.preventDefault();
      fermeAnnonce();
    }
    return;
  }

  if (jeu.screen === "brief") {
    // Le clavier respecte l'état du bouton, comme R le fait pour `btnAgain` :
    // sans cette garde, ESPACE relançait un run du jour dont les trois essais
    // étaient consommés, en contournant le verrou posé sur COMMENCER.
    if ((e.key === " " || e.key === "Enter") && !$<HTMLButtonElement>("btnGo").disabled) {
      startRun();
    }
    if (e.key === "Escape") backHome();
    return;
  }
  if (jeu.screen === null && relanceVisible()) {
    if (e.key === " " || e.key === "Enter" || e.key.toLowerCase() === "r") {
      e.preventDefault();
      relanceUnGeste();
    }
    if (e.key === "Escape") relanceBilan();
    return;
  }
  if (jeu.screen === "over") {
    if (e.key.toLowerCase() === "r" && !$<HTMLButtonElement>("btnAgain").disabled) replay();
    if (e.key === "Escape") backHome();
    return;
  }
  if (jeu.screen !== null) {
    if (e.key === "Escape") backHome();
    return;
  }

  if (multi.observeTouche(e.key)) {
    e.preventDefault();
    return;
  }

  if (e.key === " ") return; // espace = touche de maintien, jamais une réponse
  if (tuto) {
    // Pendant LE PREMIER COUP, ÉCHAP fait ce que fait MENU : il ne « passe »
    // pas un tutoriel que le visiteur n'a pas demandé.
    if (e.key === "Escape") {
      if (premierCoup) quittePremierCoup();
      else finitOnboarding(true);
    }
    return;
  }
  if (e.key === "Escape") {
    abandon();
    return;
  }
  if (e.repeat) {
    // Une touche restée enfoncée répondrait à la manche SUIVANTE.
    if (e.key.startsWith("Arrow")) e.preventDefault();
    return;
  }
  if (e.key.length === 1 && /[a-zA-Z]/.test(e.key)) {
    sendOrMulti({ kind: "key", key: e.key.toUpperCase() });
  } else if (e.key.startsWith("Arrow")) {
    e.preventDefault();
    sendOrMulti({ kind: "key", key: e.key });
  }
});

window.addEventListener("keyup", (e) => {
  if (isTyping(e.target)) return;
  if (e.key !== " ") return;
  spaceDown = false;
  if (jeu.session?.phase === "playing") send({ kind: "release", key: " " });
  else if (multi.isPlayingMulti()) sendOrMulti({ kind: "release", key: " " });
});
/*
 * ⚠️ QUITTER LA FENETRE RELACHE LA BARRE — et il faut le DIRE au run.
 *
 * On remettait le drapeau a faux sans envoyer d'action : la barre etait donc
 * levee pour de bon, et comme aucun `keyup` ne surviendrait plus jamais, LA
 * MAIN GAUCHE devenait inerte pour le reste du run. Meme trou que l'echauffement
 * qui pardonnait, par un autre chemin.
 *
 * ⚠️ Ce n'est PAS la decision n°4 (« une coupure n'est pas une defaite ») : elle
 * protege le joueur d'un incident RESEAU, pas de sa propre main. Changer
 * d'onglet en pleine manche, c'est cesser de jouer — la manche serait perdue au
 * chrono de toute facon. Et l'action part dans le journal, donc `verifyRun`
 * juge exactement ce que l'ecran a montre.
 */
window.addEventListener("blur", () => {
  const tenait = spaceDown;
  spaceDown = false;
  if (!tenait) return;
  if (jeu.session?.phase === "playing") send({ kind: "release", key: " " });
  else if (multi.isPlayingMulti()) sendOrMulti({ kind: "release", key: " " });
});
