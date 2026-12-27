/**
 * @vitest-environment jsdom
 *
 * LE CLIENT MULTIJOUEUR face à un serveur qui parle au mauvais moment.
 *
 * Chaque cas a été rejoué sur le code d'avant : écran figé, joueur arraché à sa
 * partie solo, nom de règle vide, exception pendant un verdict.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { attends, client, demandes, depart, FausseSocket, joueur, salon, socket } from "./helpers/fauxsalon";

const texte = (id: string): string => document.getElementById(id)?.textContent?.trim() ?? "";
const masque = (id: string): boolean => document.getElementById(id)!.classList.contains("hidden");
const table = [joueur("moi"), joueur("lea")];

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

/** Assis au salon ABCD, avec LÉA. */
async function auSalon() {
  const m = await client();
  m.multi.depuisAccueil("creer");
  await attends(40);
  socket().recoit(salon("ABCD", table));
  await attends();
  expect(m.ecran()).toBe("multi-lobby");
  return m;
}

async function enMatch(rules: Record<string, string> = { moi: "sang", lea: "gaucher" }) {
  const m = await auSalon();
  socket().recoit(salon("ABCD", table, true));
  socket().recoit(depart(rules));
  await attends();
  return m;
}

const manche = (idx: number, plus: object = {}) => ({
  t: "round",
  idx,
  startAt: Date.now(),
  deadline: Date.now() + 2000,
  ...plus,
});

describe("une coupure", () => {
  it("⚠️ match fini pendant la coupure : on revient au salon, pas sur un écran figé", async () => {
    const m = await enMatch();
    expect(m.multi.isPlayingMulti()).toBe(true);
    socket().coupe();
    await attends(60);
    socket().recoit(salon("ABCD", table, false));
    await attends();
    expect(m.multi.isPlayingMulti()).toBe(false);
    expect(m.ecran()).toBe("multi-lobby");
  });

  it("match toujours en cours : la reprise ne démonte rien", async () => {
    const m = await enMatch();
    socket().coupe();
    await attends(60);
    socket().recoit(salon("ABCD", table, true));
    await attends();
    expect(m.multi.isPlayingMulti()).toBe(true);
  });

  it("⚠️ quitter pendant la reprise l'annule : rien n'arrache à la partie solo", async () => {
    const m = await enMatch();
    FausseSocket.refuse = true;
    socket().coupe();
    await attends(50);
    expect(masque("coupure")).toBe(false);
    m.multi.exitToMenu();
    m.va(null); // une partie solo
    expect(masque("coupure")).toBe(true);
    await attends(30_000);
    expect(m.ecran()).toBeNull();
  });

  it("⚠️ reprise ratée : le salon est oublié, revenir sur l'onglet n'y ramène pas", async () => {
    const m = await auSalon();
    FausseSocket.refuse = true;
    socket().coupe();
    await attends(30_000);
    expect(m.ecran()).toBe("multi-join");
    expect((document.getElementById("multiCode") as HTMLInputElement).value).toBe("ABCD");
    expect(masque("multiJoinErr"), "l'échec doit se dire").toBe(false);
    m.va(null);
    FausseSocket.refuse = false;
    const avant = demandes("join");
    document.dispatchEvent(new Event("visibilitychange"));
    await attends(200);
    expect(demandes("join")).toBe(avant);
    expect(m.ecran()).toBeNull();
  });
});

describe("après QUITTER", () => {
  it("⚠️ un message encore en vol ne ramène pas à la table", async () => {
    const m = await auSalon();
    m.multi.exitToMenu();
    m.va("home");
    socket().recoit(salon("ABCD", table));
    socket().recoit(depart({ moi: "sang", lea: "gaucher" }));
    await attends();
    expect(m.ecran()).toBe("home");
    expect(m.multi.isPlayingMulti()).toBe(false);
  });

  it("et l'on entre normalement dans un autre salon", async () => {
    const m = await auSalon();
    m.multi.exitToMenu();
    m.va("home");
    m.multi.openFromInvite("WXYZ");
    await attends(40);
    socket().recoit(salon("WXYZ", table));
    await attends();
    expect(m.ecran()).toBe("multi-lobby");
  });
});

describe("une règle que ce paquet ne connaît pas", () => {
  it("⚠️ dès le départ : la manche dit de recharger, le salon ne reste pas figé", async () => {
    const m = await enMatch({ moi: "regle_de_demain", lea: "gaucher" });
    expect(m.multi.isPlayingMulti()).toBe(true);
    socket().recoit(manche(0));
    await attends();
    expect(m.multi.syncFrame()?.round).toBeNull();
    expect(texte("bandMeta")).toMatch(/RECHARGE|RELOAD/);
  });

  it("⚠️ en rotation : l'ancienne consigne et l'ancienne règle s'effacent", async () => {
    const m = await enMatch();
    socket().recoit(manche(0));
    await attends();
    m.multi.syncFrame();
    expect(texte("instr").length).toBeGreaterThan(1);
    const avant = texte("bandRule");
    socket().recoit(manche(1, { rules: { moi: "regle_de_demain", lea: "gaucher" } }));
    await attends(1600);
    m.multi.syncFrame();
    expect(texte("bandMeta")).toMatch(/RECHARGE|RELOAD/);
    expect(texte("bandRule")).not.toBe(avant);
  });

  it("arriver en pleine manche n'est PAS une manche illisible", async () => {
    const m = await enMatch();
    m.multi.syncFrame();
    expect(texte("bandMeta")).not.toMatch(/RECHARGE|RELOAD/);
  });
});

describe("les plaques et les verdicts", () => {
  it("⚠️ chaque plaque porte le nom de sa règle, tout de suite", async () => {
    await enMatch();
    const noms = Array.from(document.querySelectorAll(".plate__rule-text")).map((e) => e.textContent);
    expect(noms).toHaveLength(2);
    expect(noms.every((n) => !!n && n.length > 2), JSON.stringify(noms)).toBe(true);
  });

  const mort = (idx: number) => ({
    t: "verdict",
    idx,
    outcomes: { moi: { kind: "survive", trap: false }, lea: { kind: "death", reason: "LE TEMPS EST ÉCOULÉ" } },
    players: [joueur("moi"), joueur("lea", { lives: 2 })],
    nextRoundAt: Date.now() + 2400,
  });

  it("⚠️ un verdict reçu avant toute manche (arrivée en cours) ne lève pas", async () => {
    await enMatch();
    expect(() => socket().recoit(mort(4))).not.toThrow();
  });

  it("les pièces ne comptent que les manches JOUÉES, pas celles qu'on regarde", async () => {
    const m = await enMatch();
    const { recompenseDeMatch } = await lisRecompense(m, 40);
    expect(recompenseDeMatch).toBe(0);
  });

  /** Quarante verdicts où je ne fais que regarder, puis la fin : ce que j'ai gagné. */
  async function lisRecompense(m: Awaited<ReturnType<typeof client>>, n: number) {
    for (let i = 0; i < n; i++) {
      socket().recoit({
        t: "verdict",
        idx: i,
        outcomes: { moi: { kind: "idle" }, lea: { kind: "survive", trap: false } },
        players: [joueur("moi", { lives: 0 }), joueur("lea")],
        nextRoundAt: Date.now() + 500,
      });
    }
    const avant = m.P.load().coins;
    // Spectateur au classement : aucune place, donc aucune pièce de place non plus.
    socket().recoit({
      t: "match_end",
      winnerId: "lea",
      players: [joueur("lea"), joueur("moi", { spectator: true, lives: 0 })],
    });
    await attends();
    expect(m.P.load().multi.matches, "regarder n'est pas jouer").toBe(0);
    return { recompenseDeMatch: m.P.load().coins - avant };
  }
});

describe("les invitations", () => {
  it("⚠️ acceptée depuis l'écran de fin : la table de l'ami s'affiche", async () => {
    const m = await enMatch();
    socket().recoit({ t: "match_end", winnerId: "lea", players: table });
    await attends();
    expect(m.ecran()).toBe("multi-end");
    socket().recoit({ t: "invitation", de: "SAM", salon: "WXYZ" });
    document.getElementById("btnInvitamiOui")!.click();
    await attends();
    expect(demandes("leave")).toBe(1);
    socket().recoit(salon("WXYZ", [joueur("moi", { host: false }), joueur("sam", { host: true })]));
    await attends();
    expect(m.ecran()).toBe("multi-lobby");
  });

  it("⚠️ table complète : on le lit, au lieu de rester devant un salon mort", async () => {
    const m = await auSalon();
    socket().recoit({ t: "invitation", de: "SAM", salon: "WXYZ" });
    document.getElementById("btnInvitamiOui")!.click();
    await attends();
    socket().recoit({ t: "error", code: "room_full" });
    await attends();
    expect(m.ecran()).toBe("multi-join");
    expect(masque("multiJoinErr")).toBe(false);
  });

  it("⚠️ reçue pendant une partie solo : elle attend la sortie du terrain", async () => {
    const m = await auSalon();
    m.multi.exitToMenu();
    m.va(null);
    socket().recoit({ t: "invitation", de: "SAM", salon: "WXYZ" });
    expect(masque("invitationAmi")).toBe(true);
    m.va("over");
    expect(masque("invitationAmi")).toBe(false);
  });

  it("⚠️ lien d'ami, serveur injoignable, joueur sans nom : l'erreur se lit", async () => {
    const m = await client("");
    FausseSocket.refuse = true;
    m.multi.openFromInvite("WXYZ");
    await attends(9000);
    expect(m.ecran()).toBe("multi-join");
    expect((document.getElementById("multiCode") as HTMLInputElement).value).toBe("WXYZ");
    expect(masque("multiJoinErr")).toBe(false);
    expect(texte("multiJoinErr").length).toBeGreaterThan(3);
  });
});

describe("le signe choisi", () => {
  it("⚠️ connecté, c'est CE signe qui part au compte, pas son rang dans la liste", async () => {
    const m = await client();
    const { glyphIndex, glyphVariant } = await import("../src/net/glyph");
    m.P.mutate((s) => {
      s.compte.glyphe = 100; // un signe venu d'un autre appareil
    });
    m.multi.ouvreIdentite(() => {});
    const offerts = Array.from(document.querySelectorAll<HTMLElement>("#idGlyphs .glyphpick__opt"));
    offerts[3]!.click();
    document.getElementById("btnIdOk")!.click();
    expect(m.P.load().compte.glyphe).toBe(glyphIndex(glyphVariant(m.P.load().anonId, 3)));
  });

  it("changer de NOM seulement ne change pas de signe", async () => {
    const m = await client();
    const { glyphIndex, glyphVariant } = await import("../src/net/glyph");
    const offerts = Array.from({ length: 8 }, (_, n) => glyphIndex(glyphVariant(m.P.load().anonId, n)));
    const ailleurs = Array.from({ length: 144 }, (_, i) => i).find((i) => !offerts.includes(i))!;
    m.P.mutate((s) => {
      s.compte.glyphe = ailleurs;
    });
    m.multi.ouvreIdentite(() => {});
    (document.getElementById("idName") as HTMLInputElement).value = "NOUVEAU";
    document.getElementById("btnIdOk")!.click();
    expect(m.P.load().ranked.name).toBe("NOUVEAU");
    expect(m.P.load().compte.glyphe).toBe(ailleurs);
  });
});
