/**
 * Le pied est un TABLEAU DE BORD, pas une phrase : trois grandeurs
 * qu'on consulte d'un coup d'œil sans quitter la scène. La valeur
 * domine, l'intitulé la nomme en dessous.
 */
import { asset } from "../assets";

export function Foot() {
  return (
    <footer id="foot">
      {/*
         « SAM A CRAQUÉ » (maquette 9.2) : la chute d'un AUTRE, posée sur le
         pied, hors du terrain. Absolue : le pied ne grandit pas (n°17).
      */}
      <p className="craque hidden" id="craque" aria-live="polite" />
      {/*
         LE PREMIER COUP (carte « Accueil jouable ») : un nouveau venu arrive
         DANS la première manche. Le tableau de bord ne lui dit rien (MANCHE 0,
         RECORD 0) ; à sa place, le nom du jeu et la porte du site. Dans le
         flux du pied, jamais plus haut que lui : le pied ne grandit pas (n°17).
      */}
      <div className="pcoup hidden" id="premierCoup">
        <span className="pcoup__marque">
          <img className="pcoup__signe" src={asset("favicon.svg")} alt="" width="22" height="22" />
          <span className="pcoup__nom">THE ONE RULE</span>
        </span>
        <button type="button" className="pcoup__menu" id="btnPremierCoupMenu" data-i18n="pcoup.menu">
          MENU
        </button>
      </div>
      <div className="foot__cell">
        <b className="foot__value" id="fScore">0</b>
        {" "}
        {/*
           ⚠️ L'INTITULE EST DYNAMIQUE DEPUIS QU'IL Y A LE COOP.
           En solo et en classique ce chiffre est bien un nombre de manches
           tenues. En COOP c'est le SCORE DU GROUPE — des pieces nettoyees —
           et l'appeler MANCHE en faisait un chiffre faux. `data-i18n` reste
           la source du mot par defaut : le HUD le relit dans la meme table
           plutot que d'en garder une seconde copie.
        */}
        {" "}
        <span className="foot__label" id="fScoreLabel" data-i18n="hud.manche">ROUND</span>
      </div>
      <div className="foot__cell foot__cell--mid">
        <b className="foot__value" id="fBest">0</b>
        {" "}
        <span className="foot__label" id="fMidLabel">BEST</span>
      </div>
      <div className="foot__cell foot__cell--mode">
        <b className="foot__value foot__value--mode" id="fMode">—</b>
        {" "}
        <span className="foot__label" data-i18n="hud.mode">MODE</span>
      </div>
    </footer>
  );
}

export function Tier() {
  return (
    <div id="tier" className="tier" aria-live="polite" />
  );
}

export function Stamp() {
  return (
    <div id="stamp" aria-hidden="true">
      <span id="stampText">BREACH</span>
    </div>
  );
}
