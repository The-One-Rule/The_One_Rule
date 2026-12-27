import { scoresDuJour } from "../compte";
import { montrePastille } from "../render/micro";
import { adversaires, depasses, prochainPalier } from "../game/rival";
import type { Adversaire } from "../game/rival";
import { cercle } from "../compte/amis";
import { t } from "../i18n";
import { sfx } from "../audio";
import { jeu } from "./etat";

/* ------------------------------------------------------------------ *
 * LE RIVAL DU JOUR — voir `game/rival.ts`.
 *
 * Chargé à l'ouverture du brief du jour et JAMAIS attendu : le battement de
 * lecture dure une à trois secondes, largement de quoi répondre, et une
 * réponse en retard rend simplement le pied muet une manche de plus. Sans
 * compte, `cercle()` rend `null` sans appel réseau ; sans comptes au
 * déploiement, la répartition aussi. Le pied retombe alors sur « SUR 40 ».
 * Aucune décision de jeu n'en dépend (n°12) : c'est de l'affichage.
 * ------------------------------------------------------------------ */

export let rivaux: Adversaire[] = [];
export let scoresDuJourVus: number[] = [];
/** Le niveau déjà vu par le rival pendant ce run, pour annoncer UNE fois. */
let rivalVu = 0;
/** Un run commence : personne n'a encore été passé. */
export function oublieRival(): void {
  rivalVu = 0;
}

export function chargeRival(): void {
  const jour = jeu.day;
  void cercle().then((c) => {
    rivaux = c && c.jour === jour ? adversaires(c.amis) : [];
  });
  void scoresDuJour(jour).then((sc) => {
    scoresDuJourVus = sc ?? [];
  });
}

/** Un run du jour vient de gagner une manche : qui vient-on de passer ? */
export function annonceRival(niveau: number): void {
  if (niveau <= rivalVu) return;
  const avant = rivalVu;
  rivalVu = niveau;
  const passes = depasses(rivaux, avant, niveau);
  if (passes.length) {
    const dernier = passes[passes.length - 1]!;
    montrePastille(t("pastilleDepasse")(dernier.nom), t("pastilleDepasseSous")(dernier.valeur));
    sfx.success(3);
    return;
  }
  // Un palier anonyme franchi : le « prochain » d'avant n'est plus le même.
  const pAvant = prochainPalier(scoresDuJourVus, avant);
  const pApres = prochainPalier(scoresDuJourVus, niveau);
  if (pAvant && pAvant.top !== (pApres?.top ?? 0) && niveau >= pAvant.valeur) {
    montrePastille(t("pastilleTop")(pAvant.top), t("pastilleTopSous"));
  }
}
