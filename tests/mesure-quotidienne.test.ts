/**
 * La MESURE QUOTIDIENNE (audit Data Engineer du 16/12/2026) : la sonde, la
 * lecture d'Upstash et le découpage des jours de l'archive — sans réseau.
 *
 * L'écriture dans la vraie table `evenement` est éprouvée dans
 * `tests/depot-contrat.test.ts` : ce contrat vide le schéma au démarrage, et
 * vitest lance les fichiers en parallèle.
 */
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import handler from "../api/collect";
import { JOURS_RELUS, joursARelire, rangee } from "../scripts/archive-evenements.mjs";
import { contientTemoin, corpsSonde, EV_SONDE } from "../scripts/sonde-mesure.mjs";
import { identifiantsUpstash, pipeline } from "../scripts/upstash.mjs";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

/** Un Upstash factice : enregistre ce que la collecte lui pousse. */
function upstash() {
  vi.stubEnv("KV_REST_API_URL", "https://redis.test");
  vi.stubEnv("KV_REST_API_TOKEN", "jeton");
  const pousses: string[] = [];
  vi.stubGlobal("fetch", (_url: string, init: RequestInit) => {
    const [push] = JSON.parse(String(init.body));
    pousses.push(...push.slice(2));
    return Promise.resolve(new Response("[]", { status: 200 }));
  });
  return pousses;
}

const post = (corps: unknown) =>
  new Request("https://exemple.test/api/collect", { method: "POST", body: JSON.stringify(corps) });

describe("la sonde traverse la vraie collecte", () => {
  it("le témoin est stocké, avec son jeton intact", async () => {
    const pousses = upstash();
    const jeton = "0123456789abcdef01234567";
    const res = await handler(post(corpsSonde(jeton, 1)));
    expect(res.status).toBe(204);
    expect(pousses).toHaveLength(1);
    expect(JSON.parse(pousses[0]!)).toMatchObject({ id: EV_SONDE, ev: EV_SONDE, jeton });
    expect(contientTemoin(pousses, jeton)).toBe(true);
  });

  it("un autre nom inconnu reste refusé : la porte ne s'ouvre que pour le témoin", async () => {
    const pousses = upstash();
    await handler(post({ id: "x", day: 0, batch: [{ ev: "sonde2", ts: 1 }, { ev: "SONDE", ts: 1 }] }));
    expect(pousses).toEqual([]);
  });

  it("le témoin ne se confond ni avec un autre jeton, ni avec un autre événement", () => {
    const l = JSON.stringify({ id: "sonde", ev: "sonde", jeton: "aaa" });
    expect(contientTemoin([l], "bbb")).toBe(false);
    expect(contientTemoin([JSON.stringify({ ev: "first_open", jeton: "aaa" })], "aaa")).toBe(false);
    expect(contientTemoin(["pas du json", l], "aaa")).toBe(true);
  });

  it("le rapport ne compte pas le témoin comme un joueur", () => {
    const lignes = [
      JSON.stringify({ id: "sonde", day: 0, ev: "sonde", at: 1, jeton: "x" }),
      JSON.stringify({ id: "vrai", day: 0, ev: "first_open", at: 1 }),
    ].join("\n");
    const sortie = execFileSync("node", [join(__dirname, "..", "scripts", "report.mjs")], { input: lignes, encoding: "utf8" });
    expect(sortie).toMatch(/joueurs uniques : 1\b/);
  });
});

describe("Upstash par REST", () => {
  it("lit les deux conventions de nommage", () => {
    expect(identifiantsUpstash({ KV_REST_API_URL: "u", KV_REST_API_TOKEN: "t" })).toEqual({ url: "u", jeton: "t" });
    expect(identifiantsUpstash({ UPSTASH_REDIS_REST_URL: "u2", UPSTASH_REDIS_REST_TOKEN: "t2" })).toEqual({ url: "u2", jeton: "t2" });
    expect(identifiantsUpstash({ KV_REST_API_URL: "u" })).toBeNull();
  });

  it("⚠️ un refus dans une réponse 200 LÈVE en se nommant — il ne devient pas une liste vide", async () => {
    vi.stubGlobal("fetch", () =>
      Promise.resolve(new Response(JSON.stringify([{ result: [] }, { error: "NOPERM no keys" }]), { status: 200 })),
    );
    await expect(pipeline({ url: "https://r.test", jeton: "j" }, [["LRANGE", "a", "0", "-1"], ["KEYS", "*"]])).rejects.toThrow(
      /refusé une commande : NOPERM no keys/,
    );
  });
});

describe("l'archive : quels jours, quelles lignes", () => {
  it("relit les jours ÉCOULÉS, jamais aujourd'hui, du plus ancien à la veille", () => {
    const jours = joursARelire(Date.UTC(2026, 11, 16, 5, 17));
    expect(jours).toHaveLength(JOURS_RELUS);
    expect(jours[0]).toBe("2026-11-01");
    expect(jours.at(-1)).toBe("2026-12-15");
    expect(jours).not.toContain("2026-12-16");
    expect(new Set(jours).size).toBe(JOURS_RELUS);
  });

  it("couvre TOUTE la vie d'une clé de la collecte (40 jours) : aucun jour ne meurt sans être relu", () => {
    // Une clé Redis expire d'un bloc, et une clé absente se relit en liste
    // vide : déborder ne coûte rien, s'arrêter avant fait perdre un jour.
    expect(JOURS_RELUS).toBeGreaterThan(40);
  });

  it("une ligne de la collecte devient une rangée, entière dans `donnees`", () => {
    const ligne = JSON.stringify({ id: "abc", day: 3, ev: "run_end", at: Date.UTC(2026, 11, 15, 10), score: 12 });
    expect(rangee("2026-12-15", 4, ligne)).toEqual({
      jour: "2026-12-15",
      rang: 4,
      recuLe: "2026-12-15T10:00:00.000Z",
      ev: "run_end",
      appareil: "abc",
      donnees: ligne,
    });
  });

  it("refuse ce que la collecte n'écrit jamais, plutôt que d'archiver une forme fausse", () => {
    expect(rangee("j", 0, "pas du json")).toBeNull();
    expect(rangee("j", 0, "[1,2]")).toBeNull();
    expect(rangee("j", 0, JSON.stringify({ id: "a", ev: "x" }))).toBeNull(); // sans `at`
    expect(rangee("j", 0, JSON.stringify({ ev: "x", at: 1 }))).toBeNull(); // sans appareil
    expect(rangee("j", 0, JSON.stringify({ id: "a".repeat(17), ev: "x", at: 1 }))).toBeNull();
  });
});
