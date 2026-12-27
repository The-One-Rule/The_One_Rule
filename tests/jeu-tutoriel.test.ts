/**
 * @vitest-environment jsdom
 *
 * Quitter le TUTORIEL par le bouton PRÉCÉDENT le quitte vraiment.
 *
 * Rien ne l'éteignait : la boucle continuait de le jouer derrière l'accueil,
 * et sa manche suivante ramenait le joueur de force en partie, sans un geste.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { appuie, cache, clic, ecran, monte, pompe, precedent, touche } from "./helpers/jeu";

beforeAll(async () => {
  monte();
  await import("../src/main.ts");
  // Un nouveau venu arrive DANS la première manche (LE PREMIER COUP), qui
  // attend sans chrono. Ce fichier éprouve le tutoriel ouvert par JOUER : le
  // visiteur passe donc d'abord au site par MENU, comme il le ferait.
  clic("btnPremierCoupMenu");
});

describe("le tutoriel, quitté en route", () => {
  it("la carte « Raté » se referme aussi au clavier", () => {
    clic("btnPlay");
    pompe(100);
    expect(ecran()).toBe("partie");
    expect(cache("tuto")).toBe(false);
    pompe(9500); // le chrono de la première manche
    expect(cache("tutoRate"), "la manche ratée au temps doit ouvrir sa carte").toBe(false);
    touche("Enter");
    expect(cache("tutoRate")).toBe(true);
    expect(cache("tuto"), "la même manche se rejoue").toBe(false);
  });

  it("⚠️ PRÉCÉDENT le ferme, et rien ne ramène en partie", async () => {
    await precedent();
    expect(ecran()).toBe("home");
    expect(cache("tuto")).toBe(true);
    pompe(20_000);
    expect(ecran(), "ramené de force en partie").toBe("home");
    expect(cache("tutoRate"), "une carte ouverte derrière l'accueil").toBe(true);
  });

  it("et il se relance normalement ensuite", () => {
    clic("btnPlay");
    pompe(100);
    expect(cache("tuto")).toBe(false);
    appuie("btnTutoPasser");
    expect(cache("tuto")).toBe(true);
    expect(ecran()).toBe("home");
  });
});
