/**
 * PARTAGER : la carte en image, le texte, le lien de défi.
 */
import { DAILY_LENGTH } from "../engine/difficulty";
import { dessineCarte, donneesCarte } from "../render/partage";
import { TOUCH_ONLY } from "../appareil";
import { challengeUrl } from "../game/replay";
import { montreToast } from "../render/micro";
import { nomDeRegle, t } from "../i18n";
import { sfx } from "../audio";
import { track } from "../analytics";
import { jeu } from "./etat";
import { avanceDuRun, marksToString } from "./fin";
import { $ } from "./socle";

$("btnDuel").addEventListener("click", async () => {
  if (!jeu.lastRun) return;
  // Ouvert depuis un fichier local, il n'y a pas d'origine partageable :
  // mieux vaut le dire que produire un lien mort.
  if (location.protocol === "file:") {
    $("btnDuel").textContent = t("defierHorsLigne");
    setTimeout(() => ($("btnDuel").textContent = t("defierAmi")), 2200);
    return;
  }
  const url = challengeUrl({
    v: 1,
    seed: jeu.lastRun.seed,
    ruleId: jeu.lastRun.rule.id,
    splits: jeu.lastRun.end.splits,
  });
  const text = t("partageTexte")(jeu.lastRun.end.score, nomDeRegle(jeu.lastRun.rule.id, jeu.lastRun.rule.name), url);
  try {
    if (TOUCH_ONLY && navigator.share) await navigator.share({ text });
    else await navigator.clipboard.writeText(text);
    // Après le partage, jamais avant : un `navigator.share` annulé lève, et
    // compter l'intention comme un envoi gonflerait le haut de l'entonnoir
    // exactement là où on cherche à savoir si le bas se remplit.
    track("duel_sent", { rule: jeu.lastRun.rule.id, score: jeu.lastRun.end.score });
    montreToast(t("toastLien"), url);
  } catch {
    /* partage annulé */
  }
});

/* ------------------------------------------------------------------ *
 * LA CARTE DE PARTAGE
 *
 * ⚠️ **LE PARTAGE TEXTE EST À 0 % SUR TROIS RELEVÉS ET 203 JOUEURS** — jour 2
 * (14 joueurs), jour 3 (50), jours 238-245 (139). Le bouton existait à chaque
 * fois. Ce n'est donc pas un creux : c'est une fonctionnalité que personne
 * n'utilise, et la répéter plus fort ne changerait rien.
 *
 * L'hypothèse qu'on teste ici : ce qui manquait n'est pas le bouton mais
 * l'OBJET. Trois lignes de texte et quatre carrés d'emoji, collés dans une
 * conversation, ne se distinguent d'aucun autre message. Une image se
 * reconnaît, et surtout elle porte l'adresse du jeu sur elle — ce que le texte
 * ne faisait que sur le lien de DÉFI, jamais sur le partage de score.
 *
 * ⚠️ **LE BOUTON TEXTE RESTE.** Il coûte une ligne, il marche partout, et
 * remplacer une chose à 0 % par une autre sans garder la première rendrait la
 * comparaison impossible : `share` et `share_carte` sont deux événements, et
 * c'est le rapport qui tranchera.
 * ------------------------------------------------------------------ */

/**
 * Fabrique l'image et la propose.
 *
 * Trois issues, dans cet ordre : le partage natif avec le FICHIER quand le
 * navigateur l'accepte (le seul chemin qui envoie vraiment l'image), le
 * téléchargement sinon, et un message honnête si même ça échoue. On ne retombe
 * PAS sur le partage texte : le joueur a demandé une carte, lui envoyer trois
 * lignes à la place serait un refus déguisé en succès.
 */
async function partageCarte(): Promise<void> {
  if (!jeu.lastRun) return;
  const btn = $<HTMLButtonElement>("btnShareCarte");
  const rendre = (cle: "finCartePrete" | "finCarteRatee"): void => {
    btn.textContent = t(cle);
    setTimeout(() => (btn.textContent = t("finCarte")), 1800);
  };

  const { end, rule, mode, pace } = jeu.lastRun;
  const d = donneesCarte({
    mode: mode === "escalade" || mode === "ranked" || mode === "daily" ? mode : "training",
    jour: jeu.day,
    regle: nomDeRegle(rule.id, rule.name),
    score: end.score,
    cleared: end.cleared,
    marks: end.marks,
    // Celle du RUN : le réglage a pu changer depuis, et un duel se joue à ×1.
    allure: pace,
    avance: avanceDuRun,
    url: location.protocol === "file:" ? "theonerule.party" : location.origin,
  });

  try {
    /*
     * ⚠️ ON ATTEND LES POLICES.
     *
     * Un canvas qui dessine avant que « Inter » et « JetBrains Mono » soient
     * prêtes retombe sur la police système SANS ERREUR — l'image part, et elle
     * est hors marque. C'est la même famille que les emoji écartés des
     * pictogrammes de l'accueil : un rendu qui change d'un appareil à l'autre
     * n'est pas un effet, c'est un bug.
     */
    await document.fonts?.ready;
    const cvs = document.createElement("canvas");
    dessineCarte(cvs, d);
    const blob = await new Promise<Blob | null>((res) => cvs.toBlob(res, "image/png"));
    if (!blob) {
      rendre("finCarteRatee");
      return;
    }
    const fichier = new File([blob], `the-one-rule-${end.score}.png`, { type: "image/png" });

    /*
     * ⚠️ **SUR ORDINATEUR, ON COPIE — ON N'OUVRE PAS LE PANNEAU DE WINDOWS.**
     *
     * Rapporté : « le bouton partager et carte à partager ouvrent des trucs sur
     * Windows alors qu'il faut que ça soit juste copier-coller ». C'est exact et
     * c'est le bon reproche : `navigator.share` ouvre la feuille système, qui
     * demande de CHOISIR une application avant même de savoir ce qu'on partage.
     * Sur un téléphone c'est le geste naturel — c'est comme ça qu'on envoie
     * quoi que ce soit. Sur un ordinateur, c'est une boîte de dialogue de plus
     * entre le joueur et son ami.
     *
     * Le partage natif est donc réservé au TACTILE. Ailleurs, l'image va dans
     * le presse-papiers, et il n'y a plus qu'à coller.
     */
    if (TOUCH_ONLY && navigator.canShare?.({ files: [fichier] }) && navigator.share) {
      await navigator.share({ files: [fichier], text: `${d.slogan} · ${d.url}` });
      // Après coup, jamais avant : un partage annulé lève, et compter
      // l'intention comme un envoi gonflerait exactement le chiffre qu'on
      // cherche à lire.
      track("share_carte", { mode, rule: rule.id, score: end.score, voie: "natif" });
      rendre("finCartePrete");
      return;
    }

    /*
     * L'IMAGE DANS LE PRESSE-PAPIERS. `ClipboardItem` accepte un blob PNG, et
     * c'est exactement ce que le joueur veut : coller dans une conversation.
     *
     * ⚠️ Le téléchargement reste le REPLI, pas le chemin normal : il n'est
     * atteint que si le navigateur refuse l'écriture d'image (Firefox, ou une
     * page sans interaction récente). Un fichier dans « Téléchargements » est
     * mieux que rien, mais c'est un détour.
     */
    try {
      await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
      track("share_carte", { mode, rule: rule.id, score: end.score, voie: "presse-papiers" });
      rendre("finCartePrete");
      return;
    } catch {
      /* le navigateur refuse l'image : on tombe sur le fichier */
    }
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = fichier.name;
    a.click();
    // L'objet URL est retenu par le navigateur tant qu'on ne le révoque pas ;
    // à 1080×1080 ça finit par peser sur un onglet qui reste ouvert.
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    track("share_carte", { mode, rule: rule.id, score: end.score, voie: "fichier" });
    rendre("finCartePrete");
  } catch {
    /*
     * Un partage ANNULÉ passe par ici comme un échec de rendu, et c'est
     * volontairement indiscernable : dans les deux cas le joueur n'a rien
     * envoyé, et lui afficher « CARTE IMPOSSIBLE » après une annulation
     * volontaire est moins grave que de compter l'annulation comme un envoi.
     */
    rendre("finCarteRatee");
  }
}

$("btnShareCarte").addEventListener("click", () => {
  sfx.ui();
  void partageCarte();
});

$("btnShare").addEventListener("click", async () => {
  if (!jeu.lastRun) return;
  const { end, rule, mode } = jeu.lastRun;
  const head =
    mode === "daily"
      ? t("partageTitreJour")(jeu.day)
      : mode === "escalade"
        ? `THE ONE RULE · ${t("modeEscalade")}`
        : t("partageTitreEntrainement");
  const tail = end.cleared ? t("partageTenu")(DAILY_LENGTH) : t("partageRompu")(end.score);
  const text = `${head}\n${nomDeRegle(rule.id, rule.name)}\n${marksToString(end.marks)}\n${tail}`;
  try {
    // Même règle que la carte : le panneau système sur téléphone, le
    // presse-papiers partout ailleurs.
    if (TOUCH_ONLY && navigator.share) await navigator.share({ text });
    else await navigator.clipboard.writeText(text);
    track("share", { mode, rule: rule.id, score: end.score });
    montreToast(t("toastLien"), text.split("\n")[0] ?? "");
  } catch {
    /* partage annulé */
  }
});
