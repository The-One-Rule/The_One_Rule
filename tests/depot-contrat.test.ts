/**
 * LE CONTRAT DU DÉPÔT — la même suite, sur les DEUX dépôts.
 *
 * Avant Prisma, la production tournait sur des fonctions SQL et les tests sur
 * `DepotMemoire`, qui en recopiait la loi : « les tests passent sur le dépôt
 * qui ne tourne pas » (CLAUDE.md §9, payé deux fois). Ici chaque scénario est
 * écrit UNE fois et passe sur les deux : une divergence fait tomber l'un des
 * deux, et c'est le seul filet qui le voie.
 *
 * `DepotPrisma` tourne contre un VRAI PostgreSQL quand `TOR_BASE_TEST_URL` est
 * posée. ⚠️ CETTE BASE EST EFFACÉE : le schéma `public` est détruit puis
 * reconstruit depuis `prisma/migrations/`, dans l'ordre — ce que
 * `prisma migrate deploy` ferait sur une base neuve. Dans le flux de
 * VÉRIFICATION, `TOR_BASE_EXIGEE=1` la rend obligatoire (un service PostgreSQL
 * y est fourni) : sans elle, la moitié qui compte ne tournerait pas, et le
 * vert mentirait. Le flux qui déploie les SALONS, lui, ne touche pas la base
 * et ne l'exige pas.
 *
 * Les tests de CONCURRENCE ne tournent que sur PostgreSQL : le dépôt en
 * mémoire est atomique par construction (aucun `await` entre lire et écrire),
 * il ne prouve rien sur les verrous.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import pg from "pg";
// Dans l'ordre où PRISMA les applique (localeCompare), pas celui d'un .sort().
import { trieCommePrisma } from "../scripts/migrations-ordre.mjs";
import { CONSERVATION, purge } from "../scripts/purge-evenements.mjs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { DepotMemoire, utilisateurNeuf } from "../api/_depot";
import { DepotPrisma, clientPour } from "../api/_depot-prisma";
import type { Depot, Perf } from "../api/_depot";
import { agregatsVides } from "../shared/compte";
import type { Agregats } from "../shared/compte";
import { FICHIER, ecrisModule, litCatalogue } from "../scripts/catalogue.mjs";
import { JOURS_RELUS, archive } from "../scripts/archive-evenements.mjs";
import { lignesArchivees, litArguments } from "../scripts/pull-base.mjs";
import { bilan, erreurs, reconcilie } from "../scripts/reconciliation.mjs";
import { MAX_IMPORT_PIECES } from "../shared/boutique";
import { estSaturation } from "../api/_panne";

const URL_BASE = process.env.TOR_BASE_TEST_URL?.trim() || null;

if (process.env.TOR_BASE_EXIGEE === "1" && !URL_BASE) {
  throw new Error("TOR_BASE_TEST_URL manquante alors que TOR_BASE_EXIGEE=1 : le contrat ne tournerait que sur le dépôt en mémoire");
}

const MIGRATIONS = join(__dirname, "..", "prisma", "migrations");
/**
 * `TOR_BASE_JUSQUA=<migration>` arrête la reconstruction APRÈS elle : c'est
 * ainsi qu'on prouve que le code tourne sur la base d'AVANT une migration
 * (l'ordre « code d'abord, puis migration » du déploiement, docs §8).
 */
const JUSQUA = process.env.TOR_BASE_JUSQUA?.trim() || null;

/** Reconstruit la base depuis les migrations, comme `migrate deploy` sur une base neuve. */
async function reconstruit(url: string): Promise<void> {
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  try {
    await c.query("drop schema if exists public cascade; create schema public;");
    for (const d of trieCommePrisma(readdirSync(MIGRATIONS, { withFileTypes: true }).filter((x) => x.isDirectory()).map((x) => x.name))) {
      await c.query(readFileSync(join(MIGRATIONS, d, "migration.sql"), "utf8"));
      if (d === JUSQUA) break;
    }
  } finally {
    await c.end();
  }
}

/** Vide ce qui appartient aux joueurs ; le catalogue reste. */
async function vide(url: string): Promise<void> {
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  try {
    await c.query(`truncate utilisateur, lien_plateforme, performance, statistique, meilleur_score, amitie,
      demande_ami, skin_utilisateur, achat, mouvement_pieces, carte_utilisateur, progression_chapitre cascade`);
  } finally {
    await c.end();
  }
}

async function sql<T = Record<string, unknown>>(texte: string, valeurs: unknown[] = []): Promise<T[]> {
  const c = new pg.Client({ connectionString: URL_BASE! });
  await c.connect();
  try {
    return (await c.query(texte, valeurs)).rows as T[];
  } finally {
    await c.end();
  }
}

/**
 * LE DÉPÔT TOURNE SOUS `tor_app` (migration 6), pas en propriétaire : c'est
 * le rôle des fonctions Vercel. Un droit ou une politique RLS qui manque fait
 * donc tomber le contrat lui-même — et un rôle sans politique ne lèverait
 * même pas : il verrait ZÉRO ligne, des comptes « absents ». Les aides de
 * test (`vide`, `sql`) restent en propriétaire : elles font ce que l'API ne
 * peut pas faire. Sur une base d'AVANT la migration 6 (`TOR_BASE_JUSQUA`),
 * le rôle n'existe pas : le dépôt reprend l'adresse du propriétaire.
 */
const MDP_APP = "tor_app_contrat";
let urlDepot: string | null = null;

async function urlApp(url: string): Promise<string> {
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  try {
    // Les rôles sont GLOBAUX au serveur : ils survivent à la reconstruction du
    // schéma. La question n'est donc pas « le rôle existe-t-il ? » mais « la
    // migration 6 lui a-t-elle donné ses droits dans CETTE base ? » (mesuré :
    // la première forme faisait tomber 26 tests sous `TOR_BASE_JUSQUA`).
    const r = await c.query(`select exists (select 1 from pg_roles where rolname = 'tor_app')
      and has_table_privilege('tor_app', 'public.utilisateur'::regclass, 'update') as pret`);
    if (!r.rows[0].pret) return url;
    await c.query(`alter role tor_app login password '${MDP_APP}'`);
  } finally {
    await c.end();
  }
  const u = new URL(url);
  u.username = "tor_app";
  u.password = MDP_APP;
  return u.toString();
}

type Fabrique = () => Promise<Depot>;
const FABRIQUES: Array<[string, Fabrique]> = [["mémoire", async () => new DepotMemoire()]];
if (URL_BASE) {
  FABRIQUES.push(["postgres", async () => {
    await vide(URL_BASE);
    return new DepotPrisma(clientPour(urlDepot!));
  }]);
  beforeAll(async () => {
    await reconstruit(URL_BASE);
    urlDepot = await urlApp(URL_BASE);
  }, 60_000);
  afterAll(() => clientPour(urlDepot ?? URL_BASE).$disconnect());
}

const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const C = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const D = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const lien = (x: string) => ({ fournisseur: "google", idExterne: `g-${x}` });
const cle = (n: number) => `0000000${n}-0000-4000-8000-000000000000`;

const perf = (u: string, valeur: number, valeur2: number, extra: Partial<Perf> = {}): Perf => ({
  utilisateurId: u,
  mode: "daily",
  cle: "daily|v|j:300",
  versionContenu: "v",
  jour: 300,
  graine: 7,
  regle: "sang",
  valeur,
  valeur2,
  verdictBot: "humain",
  creeLe: 0,
  ...extra,
});

const carnet = (c: Agregats["carnet"]): Agregats => ({ ...agregatsVides(), carnet: c });

describe.each(FABRIQUES)("le dépôt (%s)", (nom, fabrique) => {
  let d: Depot;
  beforeEach(async () => {
    d = await fabrique();
  });
  const cree = async (...ids: string[]) => {
    for (const id of ids) await d.cree(utilisateurNeuf(id, 0), lien(id));
  };

  describe("comptes", () => {
    it("crée le compte et son lien ; le même lien rend le compte existant", async () => {
      const u = await d.cree({ ...utilisateurNeuf(A, 0), pseudo: "LÉA" }, lien(A));
      expect(u.id).toBe(A);
      expect(u.pseudo).toBe("LÉA");
      const encore = await d.cree(utilisateurNeuf(B, 0), lien(A));
      expect(encore.id).toBe(A);
      expect(await d.parId(B)).toBeNull();
      expect((await d.parLien(lien(A)))?.id).toBe(A);
      expect(await d.parLien(lien("x"))).toBeNull();
      expect(await d.parId("pas-un-uuid")).toBeNull();
    });

    it("offre le style par défaut à la création", async () => {
      await cree(A);
      expect(await d.boutique(A)).toEqual({ pieces: 0, porte: null, possedes: ["sticker"] });
    });

    it("les agrégats s'écrivent sous compare-and-swap", async () => {
      await cree(A);
      const a = carnet({ sang: { best: 4, cleared: false } } as Agregats["carnet"]);
      expect(await d.majAgregats(A, 0, a)).toBe(true);
      expect(await d.majAgregats(A, 0, a)).toBe(false);
      const u = await d.parId(A);
      expect(u?.revision).toBe(1);
      expect(u?.agregats.carnet.sang?.best).toBe(4);
      expect(await d.majAgregats(D, 0, a)).toBe(false);
    });

    it("identité, révocation et drapeaux", async () => {
      await cree(A);
      await d.majIdentite(A, "SAM", { glyphe: 12, carte: "sang" });
      const u = await d.parId(A);
      expect(u?.pseudo).toBe("SAM");
      expect(u?.apparence).toMatchObject({ glyphe: 12, carte: "sang" });
      expect(await d.revoque(A)).toBe(1);
      expect(await d.revoque(A)).toBe(2);
      expect(await d.revoque(D)).toBe(0);
      expect(await d.leveDrapeau(A)).toBe(1);
      expect(await d.leveDrapeau(D)).toBe(0);
    });
  });

  describe("projections du carnet", () => {
    it("rangées au MAXIMUM : une écriture plus faible ne fait rien reculer", async () => {
      await cree(A);
      await d.majAgregats(A, 0, carnet({
        sang: { best: 16, cleared: true, pieges: 2, runs: 5, etoiles: [3, 3, 3, 2, 1] },
        gaucher: { best: 3, cleared: false },
      } as Agregats["carnet"]));
      await d.majAgregats(A, 1, carnet({
        sang: { best: 2, cleared: false, pieges: 9, runs: 1, etoiles: [1, 0, 3, 3, 0] },
      } as Agregats["carnet"]));
      const col = await d.collection(A);
      expect(col.cartes.map((c) => c.regle)).toEqual(["gaucher", "sang"]);
      expect(col.cartes.find((c) => c.regle === "sang")).toMatchObject({ meilleur: 16, pieges: 9, runs: 5 });
      expect(col.chapitres).toEqual([{ regle: "sang", numero: 1, etoiles: [3, 3, 3, 3, 1], termine: true }]);
    });

    it("une règle inconnue du catalogue reste dans les agrégats, hors projection", async () => {
      await cree(A);
      expect(await d.majAgregats(A, 0, carnet({ inventee: { best: 3, cleared: false } } as Agregats["carnet"]))).toBe(true);
      expect((await d.collection(A)).cartes).toEqual([]);
      expect((await d.parId(A))?.agregats.carnet.inventee?.best).toBe(3);
    });
  });

  describe("performances — l'opposable", () => {
    it("améliorer, jamais remplacer par moins bien ; la statistique compte tout", async () => {
      await cree(A);
      expect(await d.posePerf(perf(A, 22, 9000))).toBe(true);
      expect(await d.posePerf(perf(A, 10, 1))).toBe(false);
      expect(await d.posePerf(perf(A, 22, 8000))).toBe(true);
      expect(await d.posePerf(perf(A, 22, 8500))).toBe(false);
      const col = await d.collection(A);
      expect(col.meilleurs).toEqual([{ mode: "daily", valeur: 22, valeur2: 8000 }]);
      expect(col.statistique).toEqual({ runsVerifies: 4, joursClasses: 1 });
      expect((await d.mesPerfs(A, 10)).map((p) => [p.valeur, p.valeur2, p.graine])).toEqual([[22, 8000, 7]]);
    });

    it("le classement : vérifié, humain, valeur puis durée ; le rang se compte", async () => {
      await cree(A, B, C, D);
      await d.majIdentite(B, "BOB", { glyphe: 3 });
      await d.posePerf(perf(A, 20, 500));
      await d.posePerf(perf(B, 20, 400));
      await d.posePerf(perf(C, 30, 900));
      await d.posePerf(perf(D, 99, 1, { verdictBot: "douteux" }));
      const top = await d.classement("daily|v|j:300", 10, B);
      expect(top.map((e) => [e.rang, e.valeur, e.valeur2, e.moi])).toEqual([
        [1, 30, 900, false],
        [2, 20, 400, true],
        [3, 20, 500, false],
      ]);
      expect(top[1]).toMatchObject({ pseudo: "BOB", glyphe: 3 });
      expect(Object.keys(top[0]!).sort()).toEqual(["glyphe", "moi", "pseudo", "rang", "valeur", "valeur2"]);
      expect(await d.rangDe("daily|v|j:300", 20, 500)).toBe(3);
      expect(await d.rangDe("daily|v|j:300", 25, 0)).toBe(2);
      expect(await d.scoresDuJour("daily|v|j:300")).toEqual([30, 20, 20]);
      // Le douteux est GARDÉ, jamais promu record.
      expect((await d.collection(D)).meilleurs).toEqual([]);
    });

    it("⚠️ un run douteux, même meilleur, n'efface pas la performance humaine du jour", async () => {
      const cle = "daily|v|j:300";
      await cree(A, B);
      await d.posePerf(perf(A, 9, 500));
      expect(await d.posePerf(perf(A, 40, 1, { verdictBot: "douteux" }))).toBe(false);
      expect(await d.posePerf(perf(A, 39, 1, { verdictBot: "automatisé" }))).toBe(false);
      expect((await d.classement(cle, 10)).map((e) => e.valeur)).toEqual([9]);
      // Un run humain reprend la place d'un douteux, même s'il fait moins bien.
      await d.posePerf(perf(B, 40, 1, { verdictBot: "douteux" }));
      expect(await d.posePerf(perf(B, 6, 500))).toBe(true);
      expect((await d.classement(cle, 10)).map((e) => e.valeur)).toEqual([9, 6]);
      expect((await d.collection(B)).meilleurs).toEqual([{ mode: "daily", valeur: 6, valeur2: 500 }]);
      // Tout est compté, rien ne compte un jour deux fois.
      expect((await d.collection(A)).statistique).toEqual({ runsVerifies: 3, joursClasses: 1 });
    });

    it("les performances des amis : le run du jour, humain, depuis un jour", async () => {
      await cree(A, B);
      await d.posePerf(perf(A, 5, 1, { jour: 290, cle: "daily|v|j:290" }));
      await d.posePerf(perf(A, 6, 1));
      await d.posePerf(perf(B, 7, 1, { verdictBot: "douteux" }));
      const l = await d.perfsDepuis([A, B, "nimporte"], 295);
      expect(l.map((p) => [p.utilisateurId, p.valeur, p.jour])).toEqual([[A, 6, 300]]);
      expect(await d.perfsDepuis([], 0)).toEqual([]);
    });
  });

  describe("amis", () => {
    it("le code ami : attribué une fois, unique, retenté sur collision", async () => {
      await cree(A, B);
      // Le même hasard pour les deux : le second tombe sur le code du premier.
      const fixe = () => {
        let n = 0;
        return () => (n++ < 6 ? 0.1 : 0.9);
      };
      const ca = await d.codeAmi(A, fixe());
      expect(await d.codeAmi(A, fixe())).toBe(ca);
      const cb = await d.codeAmi(B, fixe());
      expect(cb).not.toBe(ca);
      expect((await d.parCodeAmi(ca))?.id).toBe(A);
      expect(await d.parCodeAmi("ZZZZZZ")).toBeNull();
    });

    it("demander, se croiser, accepter, retirer, délier", async () => {
      await cree(A, B, C);
      expect(await d.demandeAmi(A, A, 50, 30)).toBe("soi");
      expect(await d.demandeAmi(A, B, 50, 30)).toBe("demande");
      expect(await d.demandeAmi(A, B, 50, 30)).toBe("demande");
      expect((await d.demandesVers(B)).map((x) => x.id)).toEqual([A]);
      expect((await d.demandesDe(A)).map((x) => x.id)).toEqual([B]);
      // La demande croisée vaut accord.
      expect(await d.demandeAmi(B, A, 50, 30)).toBe("lie");
      expect(await d.demandeAmi(A, B, 50, 30)).toBe("deja");
      expect((await d.amisDe(A)).map((x) => x.id)).toEqual([B]);
      expect((await d.amisDe(B)).map((x) => x.id)).toEqual([A]);
      expect(await d.demandesVers(B)).toEqual([]);
      // On n'accepte que ce qu'on a REÇU.
      expect(await d.demandeAmi(A, C, 50, 30)).toBe("demande");
      expect(await d.accepteAmi(A, C, 50)).toBe("inconnu");
      await d.retireDemande(A, C);
      expect(await d.demandesVers(C)).toEqual([]);
      await d.delie(B, A);
      expect(await d.amisDe(A)).toEqual([]);
      expect(await d.amisDe(B)).toEqual([]);
    });

    it("les plafonds : amis des DEUX côtés, demandes envoyées et reçues", async () => {
      await cree(A, B, C, D);
      expect(await d.demandeAmi(A, B, 1, 30)).toBe("demande");
      expect(await d.accepteAmi(B, A, 1)).toBe("lie");
      expect(await d.demandeAmi(C, A, 1, 30)).toBe("demande");
      expect(await d.accepteAmi(A, C, 1)).toBe("plein");
      expect(await d.demandeAmi(D, C, 50, 1)).toBe("demande");
      expect(await d.demandeAmi(D, B, 50, 1)).toBe("plein");
      expect(await d.demandeAmi(B, C, 50, 1)).toBe("plein");
    });
  });

  describe("boutique du compte", () => {
    it("importer une fois par appareil, acheter, rejouer, porter", async () => {
      await cree(A);
      const imp = await d.importeBoutique(A, "app-1", 400, ["bonbon", "inventé"]);
      expect(imp).toEqual({ pieces: 400, porte: null, possedes: ["sticker", "bonbon"], issue: "ok" });
      expect((await d.importeBoutique(A, "app-1", 400, [])).issue).toBe("deja");

      const ach = await d.acheteSkin(A, "neon", cle(1));
      expect(ach).toMatchObject({ issue: "ok", pieces: 250, porte: "neon" });
      expect(ach.possedes).toEqual(["sticker", "neon", "bonbon"]);
      expect(await d.acheteSkin(A, "neon", cle(1))).toMatchObject({ issue: "ok", rejoue: true, pieces: 250 });
      expect(await d.acheteSkin(A, "neon", cle(2))).toMatchObject({ issue: "deja", pieces: 250 });
      expect(await d.acheteSkin(A, "craie", cle(3))).toMatchObject({ issue: "pauvre", manque: 350, pieces: 250 });
      expect((await d.acheteSkin(A, "inconnu", cle(4))).issue).toBe("inconnu");

      expect(await d.porteSkin(A, "bonbon")).toBe(true);
      expect((await d.boutique(A))?.porte).toBe("bonbon");
      expect(await d.porteSkin(A, "pixel")).toBe(false);
    });

    /*
     * L'appareil est nommé par le CLIENT. Sans plafond CUMULÉ, inventer un
     * appareil par appel créditait MAX_IMPORT_PIECES à chaque fois (audit de
     * la base, 16/12/2026).
     */
    it("le plafond d'import est CUMULÉ sur tous les appareils d'un compte", async () => {
      await cree(A);
      expect((await d.importeBoutique(A, "app-1", MAX_IMPORT_PIECES - 100, [])).pieces).toBe(MAX_IMPORT_PIECES - 100);
      expect((await d.importeBoutique(A, "app-2", 500, [])).pieces).toBe(MAX_IMPORT_PIECES);
      // Un troisième appareil inventé n'ajoute plus rien, mais ses styles passent.
      const r = await d.importeBoutique(A, "app-3", 500, ["bonbon"]);
      expect(r).toMatchObject({ pieces: MAX_IMPORT_PIECES, issue: "ok" });
      expect(r.possedes).toContain("bonbon");
    });

    it("un compte inconnu n'a pas de boutique", async () => {
      expect(await d.boutique(D)).toBeNull();
      expect((await d.acheteSkin(D, "neon", cle(1))).issue).toBe("inconnu");
      expect((await d.importeBoutique(D, "x", 10, [])).issue).toBe("inconnu");
      expect(await d.porteSkin(D, "sticker")).toBe(false);
    });
  });

  describe("suppression", () => {
    it("tout ce qui est personnel part ; le lien aussi, pour de bon", async () => {
      await cree(A, B);
      await d.majAgregats(A, 0, carnet({ sang: { best: 9, cleared: true, etoiles: [1, 1, 1, 1, 1] } } as Agregats["carnet"]));
      await d.posePerf(perf(A, 9, 9));
      await d.demandeAmi(A, B, 50, 30);
      await d.demandeAmi(B, A, 50, 30);
      await d.codeAmi(A, () => 0.5);
      await d.importeBoutique(A, "app", 300, []);
      await d.acheteSkin(A, "neon", cle(5));

      await d.supprime(A);
      expect(await d.parId(A)).toBeNull();
      expect(await d.parLien(lien(A))).toBeNull();
      expect(await d.classement("daily|v|j:300", 10)).toEqual([]);
      expect(await d.amisDe(B)).toEqual([]);
      expect(await d.boutique(A)).toBeNull();
      expect(await d.collection(A)).toEqual({ cartes: [], chapitres: [], meilleurs: [], statistique: null });
      // Le même fournisseur peut recréer un compte NEUF : rien n'est ressuscité.
      const neuf = await d.cree(utilisateurNeuf(C, 0), lien(A));
      expect(neuf.id).toBe(C);
      await d.supprime(D);
    });

    /*
     * Audit du 16/12/2026 au soir, P2-5. Les routes lisent le compte AVANT
     * d'écrire ; une écriture qui arrive après la suppression (la course que
     * le test de CONCURRENCE plus bas provoque pour de vrai) ne doit rien
     * rendre au compte effacé.
     */
    it("un compte supprimé ne reçoit plus aucune écriture", async () => {
      await cree(A);
      await d.supprime(A);
      expect(await d.posePerf(perf(A, 9, 9))).toBe(false);
      await d.majIdentite(A, "REVENU", { glyphe: 5, carte: "sang" });
      await expect(d.codeAmi(A, () => 0.5)).rejects.toThrow(/inconnu/);
      await d.touche(A);
      expect(await d.collection(A)).toEqual({ cartes: [], chapitres: [], meilleurs: [], statistique: null });
      expect(await d.mesPerfs(A, 10)).toEqual([]);
      expect(await d.classement("daily|v|j:300", 10)).toEqual([]);
    });
  });

  // ------------------------------------------------------------------
  // Ce que seule une vraie base peut dire.
  // ------------------------------------------------------------------
  if (nom !== "postgres") return;

  describe("propre à PostgreSQL", () => {
    it("la bannière suit `apparence.carte`, dans la même écriture", async () => {
      await cree(A);
      await d.majIdentite(A, "", { glyphe: 0, carte: "azur" });
      const [r] = await sql<{ code: string | null }>(
        "select r.code from utilisateur u left join carte c on c.id = u.carte_banniere_id left join regle r on r.id = c.regle_id where u.id = $1", [A]);
      expect(r?.code).toBe("azur");
      await d.majIdentite(A, "", { glyphe: 0, carte: "inventee" });
      const [s] = await sql<{ b: string | null }>("select carte_banniere_id b from utilisateur where id = $1", [A]);
      expect(s?.b).toBeNull();
    });

    it("l'historique d'achats et le grand livre SURVIVENT à la suppression", async () => {
      await cree(A);
      await d.importeBoutique(A, "app", 300, []);
      await d.acheteSkin(A, "neon", cle(6));
      await d.supprime(A);
      const [n] = await sql<{ achats: number; mouvements: number; somme: number }>(
        "select (select count(*)::int from achat where utilisateur_id = $1) achats, (select count(*)::int from mouvement_pieces where utilisateur_id = $1) mouvements, (select coalesce(sum(delta), 0)::int from mouvement_pieces where utilisateur_id = $1) somme",
        [A]);
      expect(n).toEqual({ achats: 1, mouvements: 2, somme: 150 });
      const [u] = await sql<{ pieces: number; pseudo: string }>("select pieces, pseudo from utilisateur where id = $1", [A]);
      // Le grand livre dit vrai : somme(delta) = solde.
      expect(u).toEqual({ pieces: 150, pseudo: "" });
      // Et RIEN de personnel ne reste, table par table.
      for (const t of ["lien_plateforme", "performance", "statistique", "meilleur_score", "carte_utilisateur", "progression_chapitre", "skin_utilisateur"]) {
        expect(await sql(`select 1 from ${t} where utilisateur_id = $1`, [A]), t).toEqual([]);
      }
    });

    /*
     * RGPD — LA LISTE DES TABLES N'EST ÉCRITE NULLE PART. La suppression est
     * LOGIQUE (la ligne du compte reste, les cascades ne jouent pas) : chaque
     * table qui désigne un compte doit être vidée à la main par `supprime()`,
     * et une table ajoutée demain serait oubliée EN SILENCE. Ce test ne
     * nomme donc aucune table : il cherche l'identifiant du compte dans TOUTE
     * colonne `uuid` du schéma — clé étrangère déclarée ou non (l'archive de
     * 0008 n'en a pas). Les identifiants étant des UUID tirés au hasard, une
     * égalité ne peut désigner que ce compte.
     *
     * Exceptions NOMMÉES, et seulement celles-là : l'historique d'achats et le
     * grand livre, gardés exprès (docs/BASE-DE-DONNEES.md §5) — rattachés à
     * une ligne sans pseudo, sans lien, sans agrégats.
     */
    const GARDES_APRES_SUPPRESSION = new Set(["achat.utilisateur_id", "mouvement_pieces.utilisateur_id"]);

    it("RGPD — après suppression, AUCUNE colonne du schéma ne désigne plus le compte (hors grand livre)", async () => {
      await cree(A, B);
      await d.majIdentite(A, "LÉA", { glyphe: 12, carte: "sang" });
      await d.majAgregats(A, 0, carnet({ sang: { best: 9, cleared: true, etoiles: [3, 3, 3, 3, 3] } } as Agregats["carnet"]));
      await d.posePerf(perf(A, 9, 9));
      await d.demandeAmi(A, B, 50, 30);
      await d.accepteAmi(B, A, 50);
      await d.demandeAmi(A, C, 50, 30).catch(() => undefined);
      await d.codeAmi(A, () => 0.5);
      await d.importeBoutique(A, "app", 300, []);
      await d.acheteSkin(A, "neon", cle(7));
      await d.porteSkin(A, "neon");
      await sql("insert into archive_demande_ami_0008 (de_id, a_id, cree_le) values ($1, $2, now())", [A, B]);

      const colonnes = await sql<{ t: string; c: string }>(
        `select table_name as t, column_name as c from information_schema.columns
         where table_schema = 'public' and data_type = 'uuid' and not (table_name = 'utilisateur' and column_name = 'id')
         order by 1, 2`,
      );
      const compte = async () => {
        const restes: string[] = [];
        for (const { t, c } of colonnes) {
          const [r] = await sql<{ n: number }>(`select count(*)::int as n from "${t}" where "${c}" = $1`, [A]);
          if (r!.n > 0) restes.push(`${t}.${c}`);
        }
        return restes;
      };
      // Le scénario touche bien les tables qu'il prétend vider : sans ça, le
      // test passerait sur un compte qui n'a jamais rien écrit.
      expect((await compte()).length).toBeGreaterThanOrEqual(10);

      await d.supprime(A);
      expect((await compte()).filter((x) => !GARDES_APRES_SUPPRESSION.has(x))).toEqual([]);

      // La ligne du compte reste, VIDE de tout ce qui identifie la personne.
      const [u] = await sql<Record<string, unknown>>(
        "select pseudo, apparence, code_ami, carte_banniere_id, skin_porte_id, agregats = $2::jsonb as agregats_vides from utilisateur where id = $1",
        [A, JSON.stringify(agregatsVides())],
      );
      expect(u).toEqual({
        pseudo: "",
        apparence: { glyphe: 0 },
        code_ami: null,
        carte_banniere_id: null,
        skin_porte_id: null,
        agregats_vides: true,
      });
    });

    it("RGPD — la suppression efface aussi l'archive des demandes croisées (0008)", async () => {
      await cree(A, B);
      await sql("insert into archive_demande_ami_0008 (de_id, a_id, cree_le) values ($1, $2, now()), ($2, $1, now())", [A, B]);
      await d.supprime(A);
      expect(await sql("select 1 from archive_demande_ami_0008 where $1 in (de_id, a_id)", [A])).toEqual([]);
    });

    /*
     * LA RÉCONCILIATION (audit Data Engineer, point 4). Un compte qui a TOUT
     * écrit par le dépôt — import, achat, deux runs dont un meilleur, un
     * carnet projeté — ne doit lever AUCUN écart, pas même un avertissement :
     * sinon le contrôle crierait au loup chaque matin. Puis chaque copie est
     * faussée À LA MAIN, une à la fois, et doit tomber sous SON code — c'est
     * ce qui prouve que chaque contrôle a des dents.
     */
    it.skipIf(!!JUSQUA)("la réconciliation : muette sur des écritures du dépôt, chaque copie faussée tombe sous son code", async () => {
      await cree(A, B);
      await d.importeBoutique(A, "app", 300, []);
      await d.acheteSkin(A, "neon", cle(8));
      await d.posePerf(perf(A, 9, 40));
      await d.posePerf(perf(A, 12, 30));
      await d.posePerf(perf(A, 7, 10, { cle: "daily|v|j:301", jour: 301 }));
      await d.majAgregats(A, 0, carnet({ sang: { best: 12, cleared: true, pieges: 3, runs: 4 } } as Agregats["carnet"]));
      // Un achat GRATUIT (audit du 16/12 au soir, P3-9) : `acheteSkin` n'écrit
      // AUCUN mouvement à 0 pièce (`delta <> 0` l'interdirait). Le contrôle
      // « achat » exigeait exactement un mouvement : la tâche du matin aurait
      // été rouge chaque jour dès le premier style gratuit achetable.
      await sql("delete from skin_utilisateur where utilisateur_id = $1", [B]);
      expect((await d.acheteSkin(B, "sticker", cle(9))).issue).toBe("ok");

      const c = new pg.Client({ connectionString: URL_BASE! });
      await c.connect();
      const ecarts = async () =>
        (await reconcilie(c)).filter((r) => r.lignes.length > 0).map((r) => r.code).sort();
      try {
        expect(await ecarts()).toEqual([]);

        const fausse = async (avant: string, apres: string, attendu: string[]) => {
          await c.query(avant, [A]);
          expect(await ecarts(), avant).toEqual(attendu);
          await c.query(apres, [A]);
          expect(await ecarts(), apres).toEqual([]);
        };
        await fausse("update utilisateur set pieces = pieces + 1 where id = $1",
          "update utilisateur set pieces = pieces - 1 where id = $1", ["solde"]);
        await fausse("update meilleur_score set valeur = 11 where utilisateur_id = $1",
          "update meilleur_score set valeur = 12 where utilisateur_id = $1", ["record_en_retard"]);
        await fausse("update meilleur_score set valeur = 13 where utilisateur_id = $1",
          "update meilleur_score set valeur = 12 where utilisateur_id = $1", ["record_sans_preuve"]);
        await fausse("update statistique set jours_classes = 1 where utilisateur_id = $1",
          "update statistique set jours_classes = 2 where utilisateur_id = $1", ["statistique"]);
        await fausse("update carte_utilisateur set meilleur = 11 where utilisateur_id = $1",
          "update carte_utilisateur set meilleur = 12 where utilisateur_id = $1", ["projection_en_retard"]);
        await fausse("update carte_utilisateur set runs = 5 where utilisateur_id = $1",
          "update carte_utilisateur set runs = 4 where utilisateur_id = $1", ["carnet_recule"]);

        // Un débit d'achat effacé : le solde ET l'achat tombent.
        const [m] = (await c.query("select * from mouvement_pieces where utilisateur_id = $1 and motif = 'achat'", [A])).rows;
        await c.query("delete from mouvement_pieces where id = $1", [m.id]);
        expect(await ecarts()).toEqual(["achat", "solde"]);
        await c.query("insert into mouvement_pieces select * from json_populate_record(null::mouvement_pieces, $1)", [JSON.stringify(m)]);

        // Le record perdu, puis lié à la performance d'un autre compte.
        const [ms] = (await c.query("select * from meilleur_score where utilisateur_id = $1", [A])).rows;
        await c.query("delete from meilleur_score where id = $1", [ms.id]);
        expect(await ecarts()).toEqual(["record_absent"]);
        await c.query("insert into meilleur_score select * from json_populate_record(null::meilleur_score, $1)", [JSON.stringify(ms)]);
        await d.posePerf(perf(B, 3, 3));
        await c.query("update meilleur_score set performance_id = (select id from performance where utilisateur_id = $2) where utilisateur_id = $1", [A, B]);
        expect(await ecarts()).toEqual(["record_mal_lie"]);
        await c.query("update meilleur_score set performance_id = $2 where utilisateur_id = $1", [A, ms.performance_id]);

        // La statistique perdue ; la projection perdue (compte jamais resynchronisé).
        await c.query("delete from statistique where utilisateur_id = $1", [A]);
        expect(await ecarts()).toEqual(["statistique_absente"]);
        await c.query("insert into statistique (utilisateur_id, runs_verifies, jours_classes) values ($1, 3, 2)", [A]);
        await c.query("delete from carte_utilisateur where utilisateur_id = $1", [A]);
        expect(await ecarts()).toEqual(["projection_manquante"]);

        // Lecture seule, pour de vrai : la transaction refuse toute écriture.
        await c.query("begin transaction read only");
        await expect(c.query("update utilisateur set pieces = 0")).rejects.toThrow(/read-only/);
        await c.query("rollback");

        // Un run MEILLEUR mais douteux n'écrase pas la performance humaine du
        // jour : le record garde sa preuve et C garde sa place au podium.
        await cree(C);
        await d.posePerf(perf(C, 9, 9));
        expect(await d.posePerf(perf(C, 15, 9, { verdictBot: "douteux" }))).toBe(false);
        expect(await ecarts()).toEqual(["projection_manquante"]);
        expect((await d.classement("daily|v|j:300", 10)).map((x) => x.valeur)).toEqual([12, 9, 3]);

        // Le bilan public ne contient AUCUN identifiant de compte.
        await c.query("update utilisateur set pieces = pieces + 1 where id = $1", [A]);
        const r = await reconcilie(c);
        expect(erreurs(r)).toBeGreaterThan(0);
        expect(bilan(r)).not.toContain(A);
        expect(bilan(r, { ids: true })).toContain(A);
      } finally {
        await c.end();
      }
    });

    /*
     * Les CHECK de la migration 3 : la base refuse ce que le code n'écrit
     * jamais — c'est elle qui tient quand quelqu'un écrit ailleurs que par le
     * dépôt (éditeur SQL de Supabase, script). Sautés sous TOR_BASE_JUSQUA.
     */
    it.skipIf(!!JUSQUA)("la base refuse une performance négative, un verdict inconnu, un run du jour sans jour", async () => {
      await cree(A);
      const pose = (valeur: number, verdict: string, jour: number | null) =>
        sql("insert into performance (utilisateur_id, mode, cle, version_contenu, jour, graine, regle, valeur, verdict_bot) values ($1, 'daily', $2, 'v', $3, 1, 'sang', $4, $5)",
          [A, `daily|v|j:${Math.random()}`, jour, valeur, verdict]);
      await expect(pose(-1, "humain", 300)).rejects.toThrow(/performance_valeurs_positives/);
      await expect(pose(3, "robot", 300)).rejects.toThrow(/performance_verdict_bot/);
      await expect(pose(3, "humain", null)).rejects.toThrow(/performance_jour_du_daily/);
      await expect(pose(3, "automatisé", 300)).resolves.toBeDefined();
    });

    it.skipIf(!!JUSQUA)("la base refuse un fournisseur, un pseudo ou un code d'ami hors des formes du code", async () => {
      await cree(A);
      await expect(sql("insert into lien_plateforme (fournisseur, id_externe, utilisateur_id) values ('steam', 'x', $1)", [A]))
        .rejects.toThrow(/lien_plateforme_fournisseur/);
      await expect(sql("update utilisateur set pseudo = 'QUINZECARACTERE' where id = $1", [A])).rejects.toThrow(/utilisateur_pseudo_longueur/);
      await expect(sql("update utilisateur set code_ami = 'ABCDE1' where id = $1", [A])).rejects.toThrow(/utilisateur_code_ami_format/);
      await expect(sql("update utilisateur set code_ami = 'ABCDE2' where id = $1", [A])).resolves.toBeDefined();
    });

    /*
     * LA BASE EST LA SOURCE DU CATALOGUE (ADR 0013) : le module que le jeu
     * importe doit être, octet pour octet, ce que le générateur écrit depuis
     * une base reconstruite par les migrations. Un fichier édité à la main, ou
     * une migration de catalogue sans régénération, tombe ici.
     *
     * Sauté sous `TOR_BASE_JUSQUA` : une base arrêtée avant une migration de
     * catalogue n'a pas le catalogue d'aujourd'hui, et c'est voulu.
     */
    it.skipIf(!!JUSQUA)("le module généré est ce que la base contient (toutes migrations appliquées)", async () => {
      expect(ecrisModule(await litCatalogue(URL_BASE!))).toBe(readFileSync(FICHIER, "utf8"));
    });

    /*
     * L'ARCHIVE DES ÉVÉNEMENTS (migration 5) sur la vraie table : elle est
     * dans ce fichier, et pas dans le sien, parce que vitest lance les
     * fichiers en parallèle et que ce contrat VIDE le schéma au démarrage.
     */
    it.skipIf(!!JUSQUA)("l'archive recopie les jours écoulés, sans doublon, et rattrape un jour sauté", async () => {
      await sql("truncate evenement");
      const ligne = (ev: string, id: string, at: number, extra: Record<string, unknown> = {}) =>
        JSON.stringify({ id, day: 1, ev, at, ...extra });
      const redis = new Map<string, string[]>([
        // Quarante-six jours avant le 16/12 : hors de la fenêtre.
        ["ev:2026-10-31", [ligne("first_open", "b", Date.UTC(2026, 9, 31))]],
        // Quarante jours avant : le dernier jour d'une clé Redis, encore relu.
        ["ev:2026-11-06", [ligne("first_open", "c", Date.UTC(2026, 10, 6))]],
        ["ev:2026-12-15", [
          ligne("first_open", "a", Date.UTC(2026, 11, 15, 10)),
          ligne("run_start", "a", Date.UTC(2026, 11, 15, 10, 1), { rule: "sang" }),
        ]],
        // Aujourd'hui : la liste se remplit encore, jamais recopiée.
        ["ev:2026-12-16", [ligne("run_end", "a", Date.UTC(2026, 11, 16, 1))]],
      ]);
      const lireListes = async (cles: string[]) => cles.map((c) => redis.get(c) ?? []);
      const maintenant = Date.UTC(2026, 11, 16, 5, 17);
      const client = new pg.Client({ connectionString: URL_BASE! });
      await client.connect();
      try {
        const premier = await archive({ lireListes, client, maintenant });
        expect(premier.bilan).toEqual([
          { jour: "2026-11-06", lues: 1, nouvelles: 1 },
          { jour: "2026-12-15", lues: 2, nouvelles: 2 },
        ]);
        expect(premier.illisibles).toBe(0);

        // Rejouée, la recopie n'ajoute rien : c'est ce qui la rend sûre.
        const second = await archive({ lireListes, client, maintenant });
        expect(second.bilan.reduce((n, b) => n + b.nouvelles, 0)).toBe(0);

        // Un passage plus tard, le 16 est écoulé ; une ligne illisible est
        // comptée sans empêcher les autres. ⚠️ Un avis coupé au milieu d'un
        // emoji et un caractère nul, eux, arrêtaient TOUTE la recopie.
        redis.set("ev:2026-12-13", [
          ligne("avis_mot", "e", Date.UTC(2026, 11, 13, 8), { texte: "super \ud83d" }),
          ligne("avis_mot", "f\u0000", Date.UTC(2026, 11, 13, 9), { texte: "a\u0000b" }),
        ]);
        redis.set("ev:2026-12-14", ["pas du json", ligne("visit_end", "d", Date.UTC(2026, 11, 14, 8))]);
        const lendemain = await archive({ lireListes, client, maintenant: maintenant + 86_400_000 });
        expect(lendemain.illisibles).toBe(1);
        expect(lendemain.bilan.filter((b) => b.nouvelles > 0)).toEqual([
          { jour: "2026-12-13", lues: 2, nouvelles: 2 },
          { jour: "2026-12-14", lues: 2, nouvelles: 1 },
          { jour: "2026-12-16", lues: 1, nouvelles: 1 },
        ]);

        const rangees = await sql<{ jour: string; rang: number; ev: string; appareil: string; regle: string | null }>(
          "select jour::text as jour, rang, ev, appareil, donnees->>'rule' as regle from evenement order by jour, rang",
        );
        expect(rangees).toEqual([
          { jour: "2026-11-06", rang: 0, ev: "first_open", appareil: "c", regle: null },
          { jour: "2026-12-13", rang: 0, ev: "avis_mot", appareil: "e", regle: null },
          { jour: "2026-12-13", rang: 1, ev: "avis_mot", appareil: "f", regle: null },
          { jour: "2026-12-14", rang: 1, ev: "visit_end", appareil: "d", regle: null },
          { jour: "2026-12-15", rang: 0, ev: "first_open", appareil: "a", regle: null },
          { jour: "2026-12-15", rang: 1, ev: "run_start", appareil: "a", regle: "sang" },
          { jour: "2026-12-16", rang: 0, ev: "run_end", appareil: "a", regle: null },
        ]);
      } finally {
        await client.end();
      }
    });

    /*
     * L'archive RELUE (audit du 16/12/2026 au soir, P2-4) : sans lecteur, la
     * table `evenement` gardait des mesures que personne ne pouvait compter.
     * `pull-base.mjs` doit rendre les lignes que la collecte a écrites — le
     * même objet JSON, dans l'ordre de réception —, sans le témoin de la CI.
     */
    it.skipIf(!!JUSQUA)("l'archive se relit dans l'ordre, sans le témoin, par lots et entre deux bornes", async () => {
      await sql("truncate evenement");
      const ligne = (ev: string, id: string, at: number) => JSON.stringify({ id, day: 3, ev, at, rule: "azur" });
      const parJour: Array<[string, string[]]> = [
        ["2026-12-10", [ligne("first_open", "a", Date.UTC(2026, 11, 10)), ligne("sonde", "sonde", Date.UTC(2026, 11, 10, 1))]],
        ["2026-12-11", [ligne("run_start", "a", Date.UTC(2026, 11, 11)), ligne("run_end", "a", Date.UTC(2026, 11, 11, 0, 2)), ligne("visit_end", "b", Date.UTC(2026, 11, 11, 3))]],
        ["2026-12-12", [ligne("day_return", "a", Date.UTC(2026, 11, 12))]],
      ];
      const redis = new Map(parJour.map(([j, l]) => [`ev:${j}`, l]));
      const client = new pg.Client({ connectionString: URL_BASE! });
      await client.connect();
      try {
        await archive({ lireListes: async (cles) => cles.map((c) => redis.get(c) ?? []), client, maintenant: Date.UTC(2026, 11, 13, 5) });
        const relu = async (bornes: Parameters<typeof lignesArchivees>[1]) => {
          const out: unknown[] = [];
          for await (const l of lignesArchivees(client, bornes)) out.push(JSON.parse(l));
          return out;
        };
        const attendu = parJour.flatMap(([, l]) => l).map((l) => JSON.parse(l)).filter((e) => e.ev !== "sonde");
        // Des lots de DEUX : la reprise par clé traverse les jours sans perdre
        // ni répéter une ligne (un `offset` mal tenu ferait l'un ou l'autre).
        expect(await relu({ parLot: 2 })).toEqual(attendu);
        expect(await relu({ parLot: 1 })).toEqual(attendu);
        expect(await relu({ depuis: "2026-12-11", jusqua: "2026-12-11" })).toEqual(attendu.slice(1, 4));
        expect(await relu({ depuis: "2026-12-12" })).toEqual(attendu.slice(4));
        await expect(relu({ depuis: "12/11/2026" })).rejects.toThrow(/AAAA-MM-JJ/);
      } finally {
        await client.end();
      }
      expect(litArguments(["--depuis", "2026-11-01", "--jusqua", "2026-11-30"])).toEqual({ depuis: "2026-11-01", jusqua: "2026-11-30" });
      expect(() => litArguments(["--tout"])).toThrow(/inconnu/);
      expect(() => litArguments(["--depuis"])).toThrow(/attend/);
    });

    /*
     * L'OUBLI (RGPD, décision du 17/12/2026) : mesures 13 mois, mots libres
     * des avis 3 mois — sous `tor_archive`, le rôle du flux du matin.
     */
    it.skipIf(!!JUSQUA)("la purge oublie les mesures à 13 mois et les mots libres à 3, au jour près", async () => {
      await sql("truncate evenement");
      const ligne = (jour: string, rang: number, ev: string) =>
        sql("insert into evenement (jour, rang, recu_le, ev, appareil, donnees) values ($1::date, $2, $1::date, $3, 'abc', '{}')", [jour, rang, ev]);
      // Référence : le 17/12/2026. 13 mois avant : le 17/11/2025. 3 mois avant : le 17/09/2026.
      await ligne("2025-11-16", 0, "run_end");   // 13 mois + 1 jour → part
      await ligne("2025-11-17", 0, "run_end");   // pile 13 mois → reste
      await ligne("2026-09-16", 0, "avis_mot");  // mot libre de 3 mois + 1 jour → part
      await ligne("2026-09-16", 1, "avis");      // la NOTE du même jour → reste (elle suit les mesures)
      await ligne("2026-09-17", 0, "avis_mot");  // mot libre de pile 3 mois → reste
      await ligne("2026-12-16", 0, "avis_mot");  // la veille → reste
      const u = new URL(URL_BASE!);
      await sql("alter role tor_archive login password 'tor_archive_contrat'");
      u.username = "tor_archive";
      u.password = "tor_archive_contrat";
      const c = new pg.Client({ connectionString: u.toString() });
      await c.connect();
      try {
        const r = await purge(c, { maintenant: Date.UTC(2026, 11, 17, 5, 17) });
        expect(r).toEqual({ mesures: 1, avisLibres: 1, avant: { mesures: "2025-11-17", avisLibres: "2026-09-17" } });
        // Rejouée le même jour, elle ne trouve plus rien.
        expect(await purge(c, { maintenant: Date.UTC(2026, 11, 17, 5, 17) })).toMatchObject({ mesures: 0, avisLibres: 0 });
      } finally {
        await c.end();
      }
      const restent = await sql<{ j: string; ev: string }>("select jour::text as j, ev from evenement order by jour, rang");
      expect(restent).toEqual([
        { j: "2025-11-17", ev: "run_end" },
        { j: "2026-09-16", ev: "avis" },
        { j: "2026-09-17", ev: "avis_mot" },
        { j: "2026-12-16", ev: "avis_mot" },
      ]);
      // ⚠️ L'archive relit les JOURS_RELUS derniers jours dans Redis : une
      // durée plus courte serait défaite au passage suivant (elle recopierait
      // ce qu'on vient d'oublier). 3 mois en font au moins 89.
      expect(CONSERVATION.avisLibres * 29).toBeGreaterThan(JOURS_RELUS);
      expect(CONSERVATION.mesures).toBeGreaterThan(CONSERVATION.avisLibres);
      expect(CONSERVATION.mesures).toBeLessThanOrEqual(25); // le plafond de la mesure sans consentement
    });

    it.skipIf(!!JUSQUA)("la base refuse une rangée d'archive mal formée", async () => {
      const pose = (rang: number, ev: string, appareil: string, donnees: string) =>
        sql("insert into evenement (jour, rang, recu_le, ev, appareil, donnees) values ('2026-01-01', $1, now(), $2, $3, $4::jsonb)",
          [rang, ev, appareil, donnees]);
      await expect(pose(-1, "x", "a", "{}")).rejects.toThrow(/evenement_rang_positif/);
      await expect(pose(900, "", "a", "{}")).rejects.toThrow(/evenement_ev/);
      await expect(pose(901, "x", "a".repeat(17), "{}")).rejects.toThrow(/evenement_appareil/);
      await expect(pose(902, "x", "a", "[1]")).rejects.toThrow(/evenement_donnees_objet/);
    });

    /*
     * LES RÔLES (migration 6, audit du 16/12 au soir, P1-3). Le contrat
     * prouve que `tor_app` a ASSEZ de droits (il tourne sous lui) ; ceci
     * prouve qu'il n'en a PAS TROP — un droit en trop ne fait tomber aucun
     * autre test (mesuré : `update` sur `achat` ajouté, 48 verts sur 48).
     */
    it.skipIf(!!JUSQUA)("les rôles : exactement leurs droits, et ce qu'ils ne peuvent pas faire", async () => {
      const droits = await sql<{ role: string; t: string; d: string }>(`
        select grantee as role, table_name as t, string_agg(privilege_type, ',' order by privilege_type) as d
        from information_schema.role_table_grants
        where grantee in ('tor_app', 'tor_archive') and table_schema = 'public'
        group by 1, 2 order by 1, 2`);
      const lu = Object.fromEntries(droits.map((x) => [`${x.role}.${x.t}`, x.d]));
      const S = "SELECT", SI = "INSERT,SELECT", SID = "DELETE,INSERT,SELECT", SIU = "INSERT,SELECT,UPDATE", TOUT = "DELETE,INSERT,SELECT,UPDATE";
      expect(lu).toEqual({
        "tor_app.utilisateur": SIU, "tor_app.lien_plateforme": SID, "tor_app.performance": TOUT,
        "tor_app.statistique": TOUT, "tor_app.meilleur_score": TOUT, "tor_app.amitie": SID,
        "tor_app.demande_ami": SID, "tor_app.skin_utilisateur": SID,
        // Le grand livre : on y AJOUTE, on ne le réécrit jamais.
        "tor_app.achat": SI, "tor_app.mouvement_pieces": SI,
        "tor_app.carte_utilisateur": TOUT, "tor_app.progression_chapitre": TOUT,
        "tor_app.archive_demande_ami_0008": "DELETE,SELECT",
        "tor_app.regle": S, "tor_app.carte": S, "tor_app.chapitre": S, "tor_app.skin": S,
        "tor_app.mode_jeu": S, "tor_app.mode_jeu_regle": S,
        // Lire, ajouter (l'archive) et SUPPRIMER (la purge RGPD, migration 7).
        "tor_archive.evenement": "DELETE,INSERT,SELECT",
      });
      // tor_lecture lit TOUT, et rien d'autre.
      const lecture = await sql<{ d: string }>(`select distinct privilege_type as d from information_schema.role_table_grants
        where grantee = 'tor_lecture' and table_schema = 'public'`);
      expect(lecture.map((x) => x.d)).toEqual(["SELECT"]);
      // Par OID, pas par nom : PostgreSQL ne garantit pas l'ordre du `where`, et
      // un nom construit était évalué aussi sur les tables système (mesuré).
      const nonLues = await sql(`select c.relname from pg_class c
        where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
          and not has_table_privilege('tor_lecture', c.oid, 'select')`);
      expect(nonLues).toEqual([]);

      // Sous chaque rôle, pour de vrai : refus nommés, et le RLS laisse voir.
      const sous = async (role: string, ...requetes: Array<[string, RegExp | null]>) => {
        const u = new URL(URL_BASE!);
        await sql(`alter role ${role} login password '${role}_contrat'`);
        u.username = role;
        u.password = `${role}_contrat`;
        const c = new pg.Client({ connectionString: u.toString() });
        await c.connect();
        try {
          for (const [q, refus] of requetes) {
            if (refus) await expect(c.query(q), q).rejects.toThrow(refus);
            else await c.query(q);
          }
        } finally {
          await c.end();
        }
      };
      await cree(A);
      const refuse = /permission denied/;
      await sous("tor_app",
        ["select count(*) from regle", null],
        ["update achat set prix_paye = 0", refuse],
        ["delete from mouvement_pieces", refuse],
        ["delete from utilisateur", refuse],
        ["update regle set nom_fr = 'X'", refuse],
        ["select 1 from evenement", refuse],
        ["create table intrus (x int)", refuse],
        ["drop table performance", /must be owner/]);
      await sous("tor_archive",
        // Ce que `archive-evenements.mjs` fait, à la lettre.
        ["insert into evenement (jour, rang, recu_le, ev, appareil, donnees) values ('2026-01-02', 0, now(), 'x', 'a', '{}') on conflict (jour, rang) do nothing", null],
        ["select count(*)::int as n, max(jour)::text as dernier from evenement", null],
        ["select 1 from utilisateur", refuse],
        // Supprimer oui (la purge), vider d'un coup non : TRUNCATE n'est pas DELETE.
        ["delete from evenement where jour < '1970-01-02'", null],
        ["truncate evenement", refuse]);
      await sous("tor_lecture",
        ["select count(*) from utilisateur", null],
        ["update utilisateur set pseudo = 'X'", refuse],
        ["truncate evenement", refuse]);
      // Sous tor_lecture, le RLS laisse voir les lignes (une politique manquante
      // rendrait 0, en silence) — vérifié par la réconciliation et la
      // sauvegarde, qui tournent sous ce rôle ; ici, le compte créé ci-dessus.
      const u = new URL(URL_BASE!);
      u.username = "tor_lecture";
      u.password = "tor_lecture_contrat";
      const c = new pg.Client({ connectionString: u.toString() });
      await c.connect();
      try {
        expect((await c.query("select count(*)::int as n from utilisateur")).rows[0].n).toBe(1);
        expect((await c.query("select count(*)::int as n from regle")).rows[0].n).toBeGreaterThan(0);
      } finally {
        await c.end();
      }
    });

    /*
     * LE TRI DES PANNES SUR LES ERREURS RÉELLES (test de charge du 16/12 au
     * soir). `tests/panne.test.ts` éprouve `estSaturation` sur des formes
     * recopiées ; ici, elles sortent de VRAIES pannes provoquées à travers
     * Prisma et l'adaptateur `pg` de production. Une montée de version qui
     * changerait leur forme tombe ici, pas en production sous un flot.
     */
    it.skipIf(!!JUSQUA)("une base saturée se reconnaît sur ses vraies erreurs, un bug SQL non", async () => {
      const db = clientPour(urlDepot!);
      const leve = async (f: () => Promise<unknown>): Promise<unknown> => {
        try {
          await f();
        } catch (e) {
          return e;
        }
        throw new Error("aucune erreur levée");
      };
      // statement timeout (57014), provoqué en abaissant le délai de la transaction
      const delai = await leve(() => db.$transaction(async (tx) => {
        await tx.$executeRawUnsafe("set local statement_timeout = 50");
        await tx.$queryRaw`select pg_sleep(1)::text`;
      }));
      expect(estSaturation(delai), String(delai)).toBe(true);
      // transaction plus longue que son propre délai (P2028)
      const expiree = await leve(() => db.$transaction(async (tx) => {
        await tx.$queryRaw`select pg_sleep(0.4)::text`;
      }, { timeout: 100 }));
      expect(estSaturation(expiree), String(expiree)).toBe(true);
      // serveur injoignable
      const ailleurs = clientPour("postgresql://personne:rien@127.0.0.1:1/aucune");
      const injoignable = await leve(() => ailleurs.$queryRaw`select 1`);
      await ailleurs.$disconnect();
      expect(estSaturation(injoignable), String(injoignable)).toBe(true);
      // TÉMOIN : un vrai bug SQL porte le MÊME code Prisma (P2010) et doit rester un 500
      const bug = await leve(() => db.$queryRaw`select 1 / 0`);
      expect((bug as { code?: string }).code).toBe("P2010");
      expect(estSaturation(bug)).toBe(false);
    }, 30_000);

    it.skipIf(!!JUSQUA)("un code du catalogue ne se renomme pas sous une performance (migration 6)", async () => {
      await cree(A);
      await d.posePerf(perf(A, 9, 9));
      // Avant : `on update cascade` réécrivait en silence la table opposable.
      await expect(sql("update regle set code = 'sangneuf' where code = 'sang'")).rejects.toThrow(/performance_regle_fkey/);
      await expect(sql("update mode_jeu set code = 'dailyneuf' where code = 'daily'")).rejects.toThrow(/performance_mode_fkey/);
    });

    /*
     * ⚠️ UNE COURSE NE SE GAGNE PAS À COUP SÛR. Jouée une fois, chacune de ces
     * courses passait AUSSI sans son verrou, deux fois sur trois (mesuré en
     * retirant chaque verrou) : la première transaction finissait souvent
     * avant que la seconde ne lise. Chaque course est donc rejouée TOURS fois
     * sur des comptes neufs ; sans verrou, la fenêtre est alors rencontrée.
     */
    const TOURS = 25;
    const neufs = async (n: number): Promise<string[]> => {
      const ids = Array.from({ length: n }, () => crypto.randomUUID());
      for (const id of ids) await d.cree(utilisateurNeuf(id, 0), lien(id));
      return ids;
    };

    it("CONCURRENCE — deux demandes croisées simultanées valent accord, jamais deux en attente", async () => {
      for (let t = 0; t < TOURS; t++) {
        const [x, y] = (await neufs(2)) as [string, string];
        const issues = await Promise.all([d.demandeAmi(x, y, 50, 30), d.demandeAmi(y, x, 50, 30)]);
        expect(issues.sort()).toEqual(["demande", "lie"]);
        expect(await d.demandesVers(x)).toEqual([]);
        expect(await d.demandesVers(y)).toEqual([]);
      }
    }, 60_000);

    it("CONCURRENCE — deux acceptations simultanées ne dépassent jamais le plafond", async () => {
      for (let t = 0; t < TOURS; t++) {
        const [x, y, z] = (await neufs(3)) as [string, string, string];
        await d.demandeAmi(y, x, 1, 30);
        await d.demandeAmi(z, x, 1, 30);
        const issues = await Promise.all([d.accepteAmi(x, y, 1), d.accepteAmi(x, z, 1)]);
        expect(issues.sort()).toEqual(["lie", "plein"]);
        expect((await d.amisDe(x)).length).toBe(1);
      }
    }, 60_000);

    it("CONCURRENCE — le même achat envoyé deux fois ne débite qu'une fois", async () => {
      for (let t = 0; t < TOURS; t++) {
        const [x] = (await neufs(1)) as [string];
        await d.importeBoutique(x, "app", 200, []);
        const r = await Promise.all([d.acheteSkin(x, "neon", cle(7)), d.acheteSkin(x, "neon", cle(7))]);
        expect(r.map((v) => v.issue)).toEqual(["ok", "ok"]);
        expect((await d.boutique(x))?.pieces).toBe(50);
        expect(await sql("select 1 from achat where utilisateur_id = $1", [x])).toHaveLength(1);
      }
    }, 60_000);

    it("CONCURRENCE — deux connexions simultanées sur le même lien : un seul compte", async () => {
      for (let t = 0; t < TOURS; t++) {
        const l = { fournisseur: "google", idExterne: `course-${t}` };
        const r = await Promise.all([
          d.cree(utilisateurNeuf(crypto.randomUUID(), 0), l),
          d.cree(utilisateurNeuf(crypto.randomUUID(), 0), l),
        ]);
        expect(r[0]!.id).toBe(r[1]!.id);
      }
      expect(await sql("select 1 from utilisateur u join lien_plateforme l on l.utilisateur_id = u.id where l.id_externe like 'course-%'")).toHaveLength(TOURS);
      expect(await sql("select 1 from utilisateur u left join lien_plateforme l on l.utilisateur_id = u.id where l.utilisateur_id is null")).toHaveLength(0);
    }, 60_000);

    it("CONCURRENCE — deux écritures à la même révision : une seule passe", async () => {
      for (let t = 0; t < TOURS; t++) {
        const [x] = (await neufs(1)) as [string];
        const r = await Promise.all([
          d.majAgregats(x, 0, carnet({ sang: { best: 1, cleared: false } } as Agregats["carnet"])),
          d.majAgregats(x, 0, carnet({ azur: { best: 1, cleared: false } } as Agregats["carnet"])),
        ]);
        expect(r.filter(Boolean)).toHaveLength(1);
        expect((await d.parId(x))?.revision).toBe(1);
        expect((await d.collection(x)).cartes).toHaveLength(1);
      }
    }, 60_000);

    it("CONCURRENCE — une suppression et un run simultanés : rien ne survit au compte", async () => {
      for (let t = 0; t < TOURS; t++) {
        const [x] = (await neufs(1)) as [string];
        // L'ordre de LANCEMENT alterne : lancée en premier, la performance
        // prenait toujours le verrou d'abord, et la course ne voyait jamais la
        // fenêtre (mesuré : sans le correctif, 25 tours verts sur 25).
        const run = () => d.posePerf(perf(x, 10, 5));
        await Promise.all(t % 2 ? [run(), d.supprime(x)] : [d.supprime(x), run()]);
        for (const table of ["performance", "statistique", "meilleur_score"]) {
          expect(await sql(`select 1 from ${table} where utilisateur_id = $1`, [x]), table).toHaveLength(0);
        }
      }
    }, 60_000);

    it("CONCURRENCE — deux runs du jour simultanés : le meilleur reste, les deux comptent", async () => {
      for (let t = 0; t < TOURS; t++) {
        const [x] = (await neufs(1)) as [string];
        await Promise.all([d.posePerf(perf(x, 10, 5)), d.posePerf(perf(x, 12, 5))]);
        const col = await d.collection(x);
        expect(col.meilleurs[0]?.valeur).toBe(12);
        expect(col.statistique).toEqual({ runsVerifies: 2, joursClasses: 1 });
      }
    }, 60_000);
  });
});
