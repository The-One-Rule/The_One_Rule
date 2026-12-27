/**
 * L'ÉTAT PARTAGÉ de l'application : l'écran, la partie, ce qui l'a lancée.
 */
import type { OneRule } from "../engine/types";
import { dayIndex } from "../game/daily";
import * as ESC from "../game/escalier";
import * as PC from "../game/parcours";
import type { Position } from "../game/parcours";
import type { RetourConnexion } from "../compte";
import { Session } from "../game/session";
import type { Mode } from "../game/session";
import type { Replay } from "../game/replay";
import type { Opponent } from "../ranked/client";
import type { Cercle } from "../compte/amis";

export const SCREENS = [
  "home",
  "niveau",
  "boutique",
  "fiche",
  "solo",
  "brief",
  "over",
  "codex",
  "compte",
  "classement",
  "amis",
  "reglages",
  "multi-id",
  "multi-join",
  "multi-lobby",
  "multi-end",
] as const;
export type ScreenId = (typeof SCREENS)[number] | null;

/** Lu et écrit par plusieurs écrans. Ce qu'un seul module écrit reste chez lui. */
export const jeu = {
  screen: "home" as ScreenId,
  session: null as Session | null,
  pendingRule: null as OneRule | null,
  pendingMode: "daily" as Mode,
  /*
   * LE PARCOURS — `niveauDemande` est un ARMEMENT à usage unique, consommé par
   * `openBrief`, qui pose `niveauEnCours`. Tout autre lancement le remet à
   * `null` sans qu'aucune porte ait à y penser : c'est la leçon du REJOUER muet,
   * le garde-fou appartient au point de passage COMMUN.
   */
  niveauEnCours: null as Position | null,
  niveauDemande: null as Position | null,
  /** Dernier run terminé : la session est libérée dès la fin, mais l'écran
   *  de fin et le partage doivent encore pouvoir s'y référer. */
  lastRun: null as {
    end: NonNullable<Session["end"]>;
    rule: OneRule;
    mode: Mode;
    /** L'allure du run, pas celle du réglage. */
    pace: number;
    seed: number;
  } | null,
  /** Défi reçu par lien : on rejoue exactement la même partie contre ce run. */
  challenge: null as Replay | null,
  ghostLead: false,
  /** Match classé en cours : adversaire servi par le serveur, ou null si file vide. */
  ranked: null as { opponent: Opponent | null; seed: number; ruleId: string } | null,
  /** Dernier point cliqué : sert d'origine aux particules de réussite. */
  lastClick: { x: 500, y: 210, color: "#EFEAE0", r: 34, t: -1e9 },
  /**
   * LA SÉRIE — manches tenues d'affilée depuis la dernière faute, solo comme
   * multi. Elle fait monter l'intensité (`render/intensite.ts`) : c'est ce qui
   * la rend GAGNÉE, et une faute la fait retomber.
   */
  serie: 0,
  day: dayIndex(),
  /**
   * Le boot du compte. On n'attend PAS ça pour afficher ni pour rejoindre
   * un salon (décision n°12). On l'attend AVANT de lancer un run du jour
   * quand on est connecté : sinon un navigateur neuf joue trois essais
   * pendant que la sync n'a pas encore recollé le « 0 / 3 » de l'autre
   * appareil.
   */
  compteBootFini: false,
  /** L'attente en cours (son numéro), ou 0 : tout changement d'écran l'annule. */
  attenteCompte: 0,
  bootCompte: null as Promise<void> | null,
  /** Le chapitre que le héros montre. `null` = celui du prochain niveau. */
  chapitreVu: null as number | null,
  /** Ce que le retour du fournisseur a donné, gardé pour l'écran de compte. */
  retourCompte: { quoi: "aucun" } as RetourConnexion,
  /** Le dernier cercle d'amis reçu : on le repeint en attendant le suivant. */
  cercleAmis: null as Cercle | null,
  /** L'annonce du piège est-elle posée sur la consigne ? Écrite au changement seulement. */
  piegeAffiche: false,
  /** Vrai dès que la fin de l'échauffement a été annoncée, pour ce run-là. */
  finEchauffementDite: false,
  /** L'instant où une partie a été suspendue par l'annonce, ou `null`. */
  annoncePause: null as number | null,
  /** La partie que le joueur avait choisie quand le tutoriel l'a précédée. */
  modeApresTuto: null as Mode | null,
  /** La manche déjà peinte dans le bandeau ; vide, un run commence. */
  lastRoundKey: "",
  /** La pastille de dépassement ne flash qu'une fois par run. */
  pastilleDite: false,
};

/**
 * Le palier que le run en cours joue : celui d'un niveau du parcours, ou rien.
 * Un seul endroit décide, et toute la plomberie des runs bornés (longueur,
 * allure, cadence, annonce) le lit.
 */
export const niveauDemandeOuEnCours = (): boolean => jeu.niveauEnCours !== null;

export function palierDuRun(): ESC.Palier | undefined {
  if (jeu.niveauEnCours) {
    const d = PC.niveauN(jeu.niveauEnCours.niveau);
    return d ? PC.palierDeNiveau(jeu.niveauEnCours.chapitre, d) : undefined;
  }
  return undefined;
}
