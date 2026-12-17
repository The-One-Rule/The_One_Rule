/**
 * L'IDENTIFIANT DE MESURE — à part, et qui expire (RGPD, décision du
 * 17/12/2026).
 *
 * La mesure se passe de consentement préalable (le bandeau ne sert qu'à se
 * retirer). Le cadre qui le permet exige deux choses que l'`anonId` ne
 * tenait pas :
 *
 *   · un traceur dédié à la MESURE : l'`anonId` sert aussi au multijoueur
 *     (reprise de siège, profil classé, signe du joueur) — le même
 *     identifiant reliait donc la mesure à un autre traitement ;
 *   · une durée de vie LIMITÉE, de l'ordre de 13 mois, qui ne se prolonge
 *     PAS à chaque visite : l'`anonId` ne change jamais.
 *
 * D'où cet identifiant-ci : tiré au hasard, préfixé `m` (dans les données,
 * on le distingue d'un ancien `anonId` d'un coup d'œil), daté de son jour de
 * création, et RENOUVELÉ quand il a fait son temps — compté depuis sa
 * création, jamais depuis la dernière visite. L'`anonId` reste au
 * multijoueur, intact : y toucher ferait perdre au joueur son signe.
 */

/** 13 mois, comptés au plus court (13 × 30,4 = 395,2) : jamais au-delà. */
export const DUREE_ID_JOURS = 395;

/** La longueur que la collecte et la base acceptent : 16 au plus. */
const LONGUEUR = 12;

export interface EtatIdentifiant {
  /** L'identifiant de mesure, ou "" s'il n'a jamais été tiré. */
  id: string;
  /** Son jour de création (index de jour du jeu), ou -1. */
  idDepuis: number;
}

export interface Decision extends EtatIdentifiant {
  /** Un identifiant a fait son temps et vient d'être remplacé. */
  renouvele: boolean;
}

/** Un identifiant neuf : `m` + 12 caractères base 36, tirés par le hasard du navigateur. */
export function tireIdentifiant(octets: (n: number) => Uint8Array = (n) => crypto.getRandomValues(new Uint8Array(n))): string {
  const b = octets(LONGUEUR);
  let s = "m";
  for (let i = 0; i < LONGUEUR; i++) s += (b[i]! % 36).toString(36);
  return s;
}

const valide = (id: string): boolean => /^m[0-9a-z]{12}$/.test(id);

/**
 * L'identifiant à utiliser AUJOURD'HUI. Absent ou mal formé : on en tire un.
 * Plus vieux que `DUREE_ID_JOURS` : on le remplace — et `renouvele` dit à
 * l'appelant d'effacer aussi ce qui le reliait à l'ancien (le premier jour).
 */
export function identifiantDuJour(
  etat: EtatIdentifiant,
  jour: number,
  tire: () => string = tireIdentifiant,
): Decision {
  if (!valide(etat.id) || etat.idDepuis < 0 || etat.idDepuis > jour) {
    return { id: tire(), idDepuis: jour, renouvele: false };
  }
  if (jour - etat.idDepuis >= DUREE_ID_JOURS) {
    return { id: tire(), idDepuis: jour, renouvele: true };
  }
  return { id: etat.id, idDepuis: etat.idDepuis, renouvele: false };
}
