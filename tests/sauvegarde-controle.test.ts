/**
 * LE CONTRÔLE DE RESTAURATION (audit Data Engineer du 16/12/2026 au soir,
 * P1-1) : `scripts/sauvegarde-controle.mjs` doit être muet sur une copie
 * fidèle, et nommer chaque infidélité.
 *
 * ⚠️ Ce fichier n'utilise PAS la base de `TOR_BASE_TEST_URL` : le contrat du
 * dépôt la vide au démarrage, et vitest lance les fichiers en parallèle. Il
 * crée ses DEUX bases à lui sur le même serveur (`…_sauv_source`,
 * `…_sauv_copie`), construites par les mêmes migrations — deux bases
 * identiques par construction, qu'on fausse ensuite une à une.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import pg from "pg";
// Dans l'ordre où PRISMA les applique (localeCompare), pas celui d'un .sort().
import { trieCommePrisma } from "../scripts/migrations-ordre.mjs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { controle } from "../scripts/sauvegarde-controle.mjs";

const URL_BASE = process.env.TOR_BASE_TEST_URL?.trim() || null;
const MIGRATIONS = join(__dirname, "..", "prisma", "migrations");

const autreBase = (url: string, nom: string): string => {
  const u = new URL(url);
  u.pathname = `/${u.pathname.slice(1)}_${nom}`;
  return u.toString();
};

async function construit(url: string, admin: pg.Client): Promise<pg.Client> {
  const nom = new URL(url).pathname.slice(1);
  await admin.query(`drop database if exists "${nom}"`);
  await admin.query(`create database "${nom}"`);
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  const dossiers = trieCommePrisma(readdirSync(MIGRATIONS, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name));
  for (const d of dossiers) await c.query(readFileSync(join(MIGRATIONS, d, "migration.sql"), "utf8"));
  // L'historique tel que Prisma le tient (la table naît HORS des migrations).
  await c.query(`create table _prisma_migrations (id text primary key, migration_name text not null,
    finished_at timestamptz, rolled_back_at timestamptz)`);
  for (const d of dossiers) await c.query("insert into _prisma_migrations values (gen_random_uuid()::text, $1, now(), null)", [d]);
  // Un joueur et une mesure : les tables « vivantes » ne sont pas vides.
  await c.query("insert into utilisateur (id, pseudo) values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'LÉA')");
  await c.query("insert into evenement values ('2026-12-15', 0, now(), 'first_open', 'abc', '{}')");
  return c;
}

describe.skipIf(!URL_BASE)("une sauvegarde restaurée se compare à sa source", () => {
  let admin: pg.Client;
  let source: pg.Client;
  let copie: pg.Client;

  beforeAll(async () => {
    admin = new pg.Client({ connectionString: URL_BASE! });
    await admin.connect();
    const urlSource = autreBase(URL_BASE!, "sauv_source");
    const urlCopie = autreBase(URL_BASE!, "sauv_copie");
    await (await construit(urlSource, admin)).end();
    // La copie est un CLONE de la source, comme une restauration : deux
    // bases construites séparément n'ont pas les mêmes UUID de catalogue
    // (`gen_random_uuid()`), et le contrôle les dirait — à raison — différentes.
    const nomCopie = new URL(urlCopie).pathname.slice(1);
    await admin.query(`drop database if exists "${nomCopie}"`);
    await admin.query(`create database "${nomCopie}" template "${new URL(urlSource).pathname.slice(1)}"`);
    source = new pg.Client({ connectionString: urlSource });
    copie = new pg.Client({ connectionString: urlCopie });
    await source.connect();
    await copie.connect();
  }, 60_000);

  afterAll(async () => {
    for (const c of [source, copie]) await c?.end();
    for (const n of ["sauv_source", "sauv_copie"]) {
      await admin?.query(`drop database if exists "${new URL(autreBase(URL_BASE!, n)).pathname.slice(1)}"`);
    }
    await admin?.end();
  });

  /** Fausse la copie, constate, défait — chaque infidélité tombe sous SON message. */
  const fausse = async (avant: string, apres: string, ...attendus: RegExp[]) => {
    await copie.query(avant);
    const ecarts = await controle(source, copie);
    expect(ecarts, avant).toHaveLength(attendus.length);
    attendus.forEach((a, k) => expect(ecarts[k], avant).toMatch(a));
    await copie.query(apres);
    expect(await controle(source, copie), apres).toEqual([]);
  };

  it("muet sur une copie fidèle", async () => {
    expect(await controle(source, copie)).toEqual([]);
  });

  it("une table perdue", () =>
    fausse("alter table statistique rename to statistique_perdue", "alter table statistique_perdue rename to statistique",
      /table absente de la copie : statistique$/, /table en trop dans la copie : statistique_perdue$/));

  it("un historique de migrations incomplet", () =>
    fausse("update _prisma_migrations set finished_at = null where migration_name = '5_archive_evenements'",
      "update _prisma_migrations set finished_at = now() where migration_name = '5_archive_evenements'",
      /historique de migrations différent/));

  it("un catalogue altéré", () =>
    fausse("update regle set nom_fr = 'LE FAUX' where code = 'sang'", "update regle set nom_fr = 'LE SANG' where code = 'sang'",
      /catalogue différent : regle/));

  it("des mesures vides alors que la source en a", () =>
    fausse("truncate evenement", "insert into evenement values ('2026-12-15', 0, now(), 'first_open', 'abc', '{}')",
      /table vide dans la copie[^:]*: evenement/));
});
