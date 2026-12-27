import * as BQ from "../game/boutique";
import type { SkinId } from "../game/boutique";
import * as P from "../game/progress";
import { dessineApercu } from "../render/skins";
import { montreToast } from "../render/micro";
import { tp } from "../i18n";
import { sfx } from "../audio";
import { track } from "../analytics";
import { backHome, show } from "./navigation";
import { $, scene } from "./socle";

/* ------------------------------------------------------------------ *
 * LA BOUTIQUE
 * ------------------------------------------------------------------ */

/** Pose le style porté sur les deux renderers — le jeu et la démo. */
export function appliqueSkin(id: SkinId): void {
  scene.skin = id;
  /*
   * LE PLATEAU HABILLE TOUTE LA PAGE DE JEU, pas seulement le terrain.
   * Demandé par Pierre : « que les plateaux de la boutique s'appliquent
   * littéralement à toute la page de jeu ». La feuille lit `data-skin` sur la
   * racine, et ne l'applique qu'en partie (`.en-partie`, posée par `show`) :
   * les menus gardent l'identité du site, la partie prend celle du plateau.
   */
  document.documentElement.dataset.skin = id;
}

function renderBoutique(): void {
  const s = P.load();
  const T = tp();
  $("boutiquePieces").textContent = String(s.coins);
  const grille = $("skins");
  grille.innerHTML = "";
  for (const skin of BQ.SKINS) {
    const possede = s.boutique.possedes.includes(skin.id);
    const porte = s.boutique.porte === skin.id;
    const carte = document.createElement("div");
    carte.className = "skin" + (porte ? " is-porte" : "") + (possede ? " is-possede" : "");
    carte.innerHTML =
      `<canvas class="skin__apercu" width="240" height="120" aria-hidden="true"></canvas>` +
      `<div class="skin__corps"><b class="skin__nom"></b><span class="skin__desc"></span></div>` +
      `<button type="button" class="btn skin__btn"></button>`;
    carte.querySelector<HTMLElement>(".skin__nom")!.textContent = T.skinNom[skin.id] ?? skin.id;
    carte.querySelector<HTMLElement>(".skin__desc")!.textContent = T.skinDesc[skin.id] ?? "";
    dessineApercu(carte.querySelector("canvas")!, skin.id);
    const b = carte.querySelector<HTMLButtonElement>(".skin__btn")!;
    if (porte) {
      b.textContent = T.porte;
      b.disabled = true;
    } else if (possede) {
      b.textContent = T.porter;
      b.addEventListener("click", () => {
        sfx.ui();
        P.mutate((st) => {
          st.boutique = BQ.porte(st.boutique, skin.id);
        });
        appliqueSkin(skin.id);
        renderBoutique();
      });
    } else {
      const manque = skin.prix - s.coins;
      b.textContent = manque > 0 ? T.manque(manque) : T.acheter(skin.prix);
      b.classList.toggle("btn--primary", manque <= 0);
      b.disabled = manque > 0;
      b.addEventListener("click", () => {
        let ok = false;
        P.mutate((st) => {
          const r = BQ.achete(st.boutique, st.coins, skin.id);
          if (r.ok) {
            st.boutique = r.etat;
            st.coins = r.pieces;
            ok = true;
          }
        });
        if (!ok) return;
        sfx.win();
        appliqueSkin(skin.id);
        track("boutique_achat", { skin: skin.id, prix: skin.prix });
        montreToast(T.achete(T.skinNom[skin.id] ?? skin.id), "", 1800);
        renderBoutique();
      });
    }
    grille.appendChild(carte);
  }
}

export function ouvreBoutique(): void {
  renderBoutique();
  show("boutique");
}

$("btnBoutiqueRetour").addEventListener("click", () => {
  sfx.ui();
  backHome();
});
