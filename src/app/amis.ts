/**
 * L'ÉCRAN DES AMIS.
 */
import { TOUCH_ONLY } from "../appareil";
import { estConnecte } from "../compte";
import { imageDeCarte } from "../render/carte";
import { ajouteAmi, annuleDemande, cercle, reponds, retireAmi } from "../compte/amis";
import type { Cercle, RefusAmi } from "../compte/amis";
import { glyphFromIndex, glyphSvg } from "../net/glyph";
import { CHAINES, langue, t } from "../i18n";
import { sfx } from "../audio";
import { track } from "../analytics";
import { codeAmiValide } from "../../shared/amis";
import type { Demandeur } from "../../shared/amis";
import { carteValide } from "../../shared/profil";
import { chargeFournisseurs, comptesPossibles, ouvreCompte } from "./compte";
import { jeu } from "./etat";
import { show } from "./navigation";
import { $ } from "./socle";

/*
 * LE CODE D'UN LIEN D'AMI (`/amis?code=XXXXXX`), lu À L'ÉVALUATION DU MODULE.
 *
 * ⚠️ Il était lu dans `ouvreAmis` — donc APRÈS `poseArrivee`, qui réécrit
 * l'adresse en `cheminDe(écran) + hash` et jette la requête. Le lien partagé
 * par ENVOYER MON CODE ne pré-remplissait donc JAMAIS rien : mesuré, saisie
 * vide et adresse réduite à `/amis`. Le test d'écran ouvrait `/amis` nu, il
 * ne pouvait pas le voir.
 *
 * Et il est GARDÉ en mémoire locale jusqu'à ce qu'un joueur connecté le voie :
 * quelqu'un qui reçoit le lien sans compte passe par la connexion, qui le
 * ramène ailleurs — sans ça, le code de son ami serait perdu en route.
 */
const CLE_LIEN_AMI = "oneRule.lienAmi";
let codeDuLienAmi: string | undefined = (() => {
  const lu = codeAmiValide(new URLSearchParams(location.search).get("code") ?? "");
  try {
    if (lu) localStorage.setItem(CLE_LIEN_AMI, lu);
    return lu ?? codeAmiValide(localStorage.getItem(CLE_LIEN_AMI) ?? "");
  } catch {
    return lu;
  }
})();

/** Ouvre l'écran des amis — depuis le mur, le profil, ou son adresse. */
export function ouvreAmis(): void {
  $("amisOk").classList.add("hidden");
  $("amisErr").classList.add("hidden");
  /*
   * UN LIEN D'AMI PRÉ-REMPLIT LA SAISIE. On ne DEMANDE pas à l'arrivée —
   * ouvrir un lien ne vaut pas geste ; le joueur voit le code, et appuie sur
   * DEMANDER. Consommé seulement par un joueur CONNECTÉ, qui peut s'en servir.
   */
  if (codeDuLienAmi) {
    $<HTMLInputElement>("amisSaisie").value = codeDuLienAmi;
    if (estConnecte()) {
      codeDuLienAmi = undefined;
      try {
        localStorage.removeItem(CLE_LIEN_AMI);
      } catch {
        /* stockage interdit : le code n'était gardé que pour cette page */
      }
    }
  }
  show("amis");
  peintAmis();
}

/**
 * LES AMIS, sous le podium du jour.
 *
 * Trois états, et le premier est le silence : un déploiement SANS comptes ne
 * montre rien du tout, comme le podium qui se tait plutôt que d'afficher un
 * cadre vide. Anonyme, une invitation à se connecter — jamais un préalable à
 * quoi que ce soit (décision n°12). Connecté, son code et son cercle.
 */
function peintAmis(): void {
  const boite = $("murAmis");
  void chargeFournisseurs().then(() => {
    if (jeu.screen !== "amis") return;
    const possible = comptesPossibles();
    $("amisIndispo").classList.toggle("hidden", possible);
    if (!possible) {
      boite.classList.add("hidden");
      return;
    }
    boite.classList.remove("hidden");
    const connecte = estConnecte();
    $("amisAnon").classList.toggle("hidden", connecte);
    $("amisConnecte").classList.toggle("hidden", !connecte);
    if (!connecte) return;
    // On peint ce qu'on sait (le cercle précédent), et on repeint à l'arrivée.
    if (jeu.cercleAmis) peintCercle(jeu.cercleAmis);
    void cercle().then((c) => {
      if (!c) return;
      jeu.cercleAmis = c;
      majPastilleAmis(c);
      if (jeu.screen === "amis") peintCercle(c);
    });
  });
}

/**
 * LA PASTILLE DES DEMANDES — sur le bouton PROFIL de la barre haute, et une
 * ligne sur l'écran profil. Une demande qu'on ne voit pas est une demande qui
 * pourrit : c'est tout ce qui la rend visible sans ouvrir l'écran des amis.
 */
export function majPastilleAmis(c: Cercle | null): void {
  const n = c?.recues.length ?? 0;
  $("btnTopCompte").classList.toggle("a-demandes", n > 0);
  $("btnTopCompte").dataset.demandes = n > 0 ? String(n) : "";
  $("profilAmisDit").textContent = n > 0 ? t("amisDemandes")(n) : tr1("amis.voir");
  $("btnProfilAmis").classList.toggle("a-demandes", n > 0);
}

/** Une chaîne statique, lue dans la langue courante. */
const tr1 = (cle: string): string => CHAINES[langue()][cle] ?? "";

/** Une ligne de demande : le visage, le nom, et ses boutons. */
function ligneDemande(d: Demandeur, boutons: HTMLButtonElement[]): HTMLLIElement {
  const li = document.createElement("li");
  li.className = "demande";
  const visage = document.createElement("span");
  visage.className = "ami__visage";
  const carte = carteValide(d.carte);
  const image = carte ? imageDeCarte(carte) : null;
  if (image) {
    visage.classList.add("a-vignette");
    visage.innerHTML = `<img class="ami__carte" src="${image}" width="40" height="40" alt="" loading="lazy" />`;
  }
  visage.insertAdjacentHTML("beforeend", `<i class="ami__signe">${glyphSvg(glyphFromIndex(d.glyphe), carte ? 14 : 22)}</i>`);
  const nom = document.createElement("b");
  nom.className = "demande__nom";
  // `textContent` : un pseudo vient d'un joueur.
  nom.textContent = d.pseudo || t("cptSansNom");
  const actes = document.createElement("span");
  actes.className = "demande__actes";
  actes.append(...boutons);
  li.append(visage, nom, actes);
  return li;
}

/** Un bouton d'action réseau : verrouillé pendant l'appel, rendu à la fin quoi qu'il arrive. */
function bouton(txt: string, cls: string, aria: string, fait: () => Promise<unknown>): HTMLButtonElement {
  const b = document.createElement("button");
  b.type = "button";
  b.className = cls;
  b.textContent = txt;
  b.setAttribute("aria-label", aria);
  b.addEventListener("click", () => {
    sfx.ui();
    b.disabled = true;
    void fait().finally(() => {
      b.disabled = false;
    });
  });
  return b;
}

/** Repeint après une action réseau, si l'on regarde encore l'écran — ou dit l'échec. */
function apres(n: Cercle | null, refus: RefusAmi = "reseau"): void {
  $("amisErr").classList.toggle("hidden", !!n);
  if (!n) {
    $("amisErr").textContent = t("amisErr")[refus];
    return;
  }
  jeu.cercleAmis = n;
  majPastilleAmis(n);
  if (jeu.screen === "amis") peintCercle(n);
}

function peintCercle(c: Cercle): void {
  $("amisCode").textContent = c.code;

  // LES DEMANDES REÇUES : accepter est l'action évidente, refuser se dit NON
  // et ne prévient personne (voir api/amis.ts).
  const recues = $("amisRecues");
  recues.replaceChildren();
  for (const d of c.recues) {
    const nom = d.pseudo || t("cptSansNom");
    recues.appendChild(
      ligneDemande(d, [
        bouton(t("amisAccepter"), "btn btn--primary btn--mini", t("ariaAccepterAmi")(nom), () =>
          reponds(d.code, true).then((r) => {
            if (!r.ok) return apres(null, r.refus);
            apres(r.cercle);
            montreOkAmis(t("amisLie")(nom));
          }),
        ),
        bouton(t("amisRefuser"), "btn btn--ghost btn--mini", t("ariaRefuserAmi")(nom), () =>
          reponds(d.code, false).then((r) => (r.ok ? apres(r.cercle) : apres(null, r.refus))),
        ),
      ]),
    );
  }
  $("amisRecuesBloc").classList.toggle("hidden", c.recues.length === 0);
  $("amisRecuesN").textContent = c.recues.length > 1 ? String(c.recues.length) : "";

  const envoyees = $("amisEnvoyees");
  envoyees.replaceChildren();
  for (const d of c.envoyees) {
    const nom = d.pseudo || t("cptSansNom");
    const li = ligneDemande(d, [
      bouton(t("amisAnnuler"), "btn btn--ghost btn--mini", `${t("amisAnnuler")} ${nom}`, () =>
        annuleDemande(d.code).then((n) => apres(n)),
      ),
    ]);
    const attente = document.createElement("span");
    attente.className = "demande__attente";
    attente.textContent = t("amisEnAttente");
    li.querySelector(".demande__nom")!.after(attente);
    envoyees.appendChild(li);
  }
  $("amisEnvoyeesBloc").classList.toggle("hidden", c.envoyees.length === 0);

  const liste = $("amisListe");
  liste.replaceChildren();
  // L'échelle de la semaine est COMMUNE au cercle : chacun se lit contre les
  // autres, pas contre son propre meilleur jour.
  const haut = Math.max(1, ...c.amis.flatMap((a) => a.semaine.map((v) => v ?? 0)));
  for (const a of c.amis) {
    const li = document.createElement("li");
    li.className = "ami" + (a.moi ? " is-moi" : "");
    li.innerHTML =
      `<span class="ami__rang"></span>` +
      `<span class="ami__visage"></span>` +
      `<span class="ami__qui"><b class="ami__nom"></b><span class="ami__meilleur"></span></span>` +
      `<span class="ami__semaine" role="img"></span>` +
      `<span class="ami__score"></span>`;
    li.querySelector<HTMLElement>(".ami__rang")!.textContent = a.rang ? t("rangEme")(a.rang) : "—";
    const visage = li.querySelector<HTMLElement>(".ami__visage")!;
    const carte = carteValide(a.carte);
    const image = carte ? imageDeCarte(carte) : null;
    if (image) {
      // La carte de visite en vignette ; le signe par-dessus, dans un coin,
      // pour que deux amis à la même carte se distinguent encore.
      visage.classList.add("a-vignette");
      visage.innerHTML = `<img class="ami__carte" src="${image}" width="40" height="40" alt="" loading="lazy" />`;
    }
    visage.insertAdjacentHTML("beforeend", `<i class="ami__signe">${glyphSvg(glyphFromIndex(a.glyphe), carte ? 14 : 22)}</i>`);
    // `textContent` et jamais `innerHTML` : un pseudo vient d'un joueur.
    const nom = a.pseudo || t("cptSansNom");
    li.querySelector<HTMLElement>(".ami__nom")!.textContent = nom;
    // La ligne du dessous dit ce qui compte AUJOURD'HUI : qu'il a joué, mais sur
    // l'autre appareil ; qu'il n'a pas encore joué — c'est ce qui donne envie de
    // relancer quelqu'un ; sinon le mois.
    li.querySelector<HTMLElement>(".ami__meilleur")!.textContent = a.aujourdhui
      ? a.meilleur !== null
        ? t("amisMeilleur")(a.meilleur)
        : ""
      : a.ailleurs != null
        ? t("amisAilleurs")(a.ailleurs, !TOUCH_ONLY)
        : t("amisPasJoue");
    const semaine = li.querySelector<HTMLElement>(".ami__semaine")!;
    semaine.setAttribute(
      "aria-label",
      t("ariaSemaine")(nom, a.semaine.map((v) => (v === null ? "—" : String(v))).join(", ")),
    );
    for (const v of a.semaine) {
      const barre = document.createElement("i");
      barre.className = "ami__jour" + (v === null ? " is-vide" : "");
      barre.style.transform = `scaleY(${v === null ? 0.08 : Math.max(0.08, v / haut).toFixed(3)})`;
      semaine.appendChild(barre);
    }
    const score = li.querySelector<HTMLElement>(".ami__score")!;
    score.textContent = a.aujourdhui ? String(a.aujourdhui.valeur) : "—";
    score.classList.toggle("is-absent", !a.aujourdhui);
    if (!a.moi) {
      const x = document.createElement("button");
      x.type = "button";
      x.className = "ami__retire";
      x.textContent = "×";
      x.setAttribute("aria-label", t("ariaRetirerAmi")(nom));
      x.addEventListener("click", () => {
        sfx.ui();
        void retireAmi(a.code).then((n) => apres(n));
      });
      li.appendChild(x);
    }
    liste.appendChild(li);
  }
  $("amisNote").textContent = c.amis.length > 1 ? t("amisNote") : t("amisSeul");
}

$("amisForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const saisie = $<HTMLInputElement>("amisSaisie");
  const err = $("amisErr");
  err.classList.add("hidden");
  $("amisOk").classList.add("hidden");
  const tape = codeAmiValide(saisie.value);
  void ajouteAmi(saisie.value).then((r) => {
    if (jeu.screen !== "amis") return;
    if (!r.ok) {
      err.textContent = t("amisErr")[r.refus];
      err.classList.remove("hidden");
      sfx.ui();
      return;
    }
    saisie.value = "";
    apres(r.cercle);
    // Le nom de l'autre se lit dans la réponse : une demande envoyée, ou une
    // amitié si les deux s'étaient demandés.
    const qui =
      [...r.cercle.envoyees, ...r.cercle.amis].find((x) => x.code === tape)?.pseudo ?? "";
    montreOkAmis(r.cercle.issue === "lie" ? t("amisLie")(qui) : t("amisDemandee")(qui));
    sfx.ui();
  });
});

function montreOkAmis(txt: string): void {
  const ok = $("amisOk");
  ok.textContent = txt;
  ok.classList.remove("hidden");
}

/*
 * ENVOYER MON CODE — le partage natif du téléphone (Messages, WhatsApp…),
 * avec un lien qui ouvre l'écran des amis code pré-rempli. Sans partage
 * natif (bureau), on copie : le geste reste le même, un appui.
 */
$("btnAmisPartager").addEventListener("click", () => {
  const code = jeu.cercleAmis?.code;
  if (!code) return;
  sfx.ui();
  const url = `${location.origin}/amis?code=${code}`;
  const nav = navigator as Navigator & { share?: (d: ShareData) => Promise<void> };
  if (typeof nav.share === "function") {
    void nav.share({ title: "The One Rule", text: t("amisPartageTexte")(code), url }).catch(() => {});
    track("amis_partage", {});
    return;
  }
  $("btnAmisCopier").click();
});

$("btnMurAmis").addEventListener("click", () => {
  sfx.ui();
  ouvreAmis();
});
$("btnProfilAmis").addEventListener("click", () => {
  sfx.ui();
  ouvreAmis();
});

$("btnAmisCopier").addEventListener("click", () => {
  const code = jeu.cercleAmis?.code;
  if (!code) return;
  void navigator.clipboard
    ?.writeText(code)
    .then(() => {
      // Le libellé est mémorisé À CET INSTANT, où l'on sait ce qu'il vaut —
      // la leçon du rebours qui gardait « 3 » pour toujours.
      const b = $("btnAmisCopier");
      const avant = b.textContent;
      if (avant === t("amisCopie")) return;
      b.textContent = t("amisCopie");
      setTimeout(() => (b.textContent = avant), 1500);
    })
    .catch(() => undefined);
});

$("btnAmisCompte").addEventListener("click", () => {
  sfx.ui();
  void ouvreCompte();
});
