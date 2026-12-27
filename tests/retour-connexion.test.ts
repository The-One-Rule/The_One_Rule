// @vitest-environment jsdom
/**
 * LE RETOUR DE CONNEXION, côté client (`litRetourConnexion`).
 *
 * Deux défauts trouvés à l'audit de décembre 2026, et aucun ne se voyait en
 * jouant :
 *
 *   · n'importe quel lien `#compte=<jeton>` CONNECTAIT celui qui l'ouvrait au
 *     compte de quelqu'un d'autre, et sa progression y montait. Il suffisait
 *     de s'envoyer un jeton à soi-même puis de coller le lien à un ami ;
 *   · `#compte=%` faisait lever `decodeURIComponent` au chargement du module,
 *     donc le jeu ne démarrait pas : une page morte derrière un lien.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { compte, litRetourConnexion, reinitialise } from "../src/compte/index";
import { signeJeton } from "../server/jeton";
import { TEMOIN_CONNEXION } from "../shared/jeton";

const SECRET = "secret-de-test-assez-long-pour-ne-pas-etre-ridicule";
const jetonDe = (sub: string): string =>
  signeJeton({ sub, psd: "MALLORY", gly: 3, vj: 0 }, SECRET, Date.now());
const VICTIME = "11111111-1111-4111-8111-111111111111";
const ATTAQUANT = "22222222-2222-4222-8222-222222222222";

const pose = (temoin: string): void => {
  document.cookie = `${TEMOIN_CONNEXION}=${temoin}; Path=/; Secure; SameSite=Lax`;
};

beforeEach(() => {
  localStorage.clear();
  document.cookie = `${TEMOIN_CONNEXION}=; Max-Age=0; Path=/; Secure; SameSite=Lax`;
  history.replaceState(null, "", "/");
  reinitialise();
});

describe("le retour de connexion", () => {
  it("connecte quand le témoin est celui que CE navigateur a reçu au départ", () => {
    pose("alea-du-depart");
    location.hash = `#compte=${encodeURIComponent(jetonDe(VICTIME))}&cn=alea-du-depart`;
    const r = litRetourConnexion();
    expect(r.quoi).toBe("connecte");
    expect(compte()?.id).toBe(VICTIME);
    // Rien ne reste dans la barre d'adresse, et le témoin ne sert qu'une fois.
    expect(location.hash).toBe("");
    expect(document.cookie).not.toContain(TEMOIN_CONNEXION);
  });

  it("⚠️ REFUSE un jeton collé dans un lien : personne n'est parti d'ici", () => {
    for (const suite of ["", "&cn=", "&cn=invente"]) {
      location.hash = `#compte=${encodeURIComponent(jetonDe(ATTAQUANT))}${suite}`;
      expect(litRetourConnexion(), suite).toEqual({ quoi: "refus", code: "etat_invalide" });
      expect(compte()).toBeNull();
      expect(localStorage.length).toBe(0);
    }
  });

  it("⚠️ refuse aussi quand une connexion est en cours, si le témoin n'est pas le sien", () => {
    pose("alea-de-la-victime");
    location.hash = `#compte=${encodeURIComponent(jetonDe(ATTAQUANT))}&cn=alea-de-l-attaquant`;
    expect(litRetourConnexion().quoi).toBe("refus");
    expect(compte()).toBeNull();
  });

  it("⚠️ un lien piégé ne remplace pas la session de quelqu'un de connecté", () => {
    pose("a");
    location.hash = `#compte=${encodeURIComponent(jetonDe(VICTIME))}&cn=a`;
    litRetourConnexion();
    location.hash = `#compte=${encodeURIComponent(jetonDe(ATTAQUANT))}&cn=a`;
    expect(litRetourConnexion().quoi).toBe("refus");
    expect(compte()?.id).toBe(VICTIME);
  });

  it("⚠️ un fragment illisible ne lève pas : le jeu doit démarrer", () => {
    for (const casse of ["#compte=%", "#compte=%E0%A4%A", "#compte=a&cn=%"]) {
      location.hash = casse;
      expect(() => litRetourConnexion(), casse).not.toThrow();
      expect(compte()).toBeNull();
    }
  });

  it("un refus du fournisseur garde son motif", () => {
    location.hash = "#compte=annule";
    expect(litRetourConnexion()).toEqual({ quoi: "refus", code: "annule" });
  });

  it("n'avale pas une invitation qui cohabite", () => {
    pose("z");
    location.hash = `#compte=${encodeURIComponent(jetonDe(VICTIME))}&cn=z&j=ABCD`;
    litRetourConnexion();
    expect(location.hash).toBe("#j=ABCD");
  });
});
