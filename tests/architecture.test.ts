/**
 * LES FRONTIÈRES DE L'ARCHITECTURE, tenues par un test et non par la relecture.
 *
 * Tout le dépôt repose sur une promesse : `src/engine/` est PUR — aucun DOM,
 * aucune horloge, aucun hasard qui ne vienne pas d'une graine. C'est elle qui
 * permet à `verifyRun` de REJOUER un run côté serveur, et au multijoueur de
 * reconstruire chaque manche depuis `{ seed, idx }` sans jamais transmettre de
 * scène (docs/adr/0002, 0003). Elle était VRAIE dans le code et gardée par
 * rien : `tests/invariants-compte.test.ts` refusait seulement l'import des
 * comptes. Un `Date.now()` glissé dans une règle passait tsc, passait les
 * tests, et faisait diverger en silence le rejeu serveur du jeu à l'écran —
 * le seul défaut que ce projet tient pour fatal (« le jeu triche »).
 *
 * Trois couches pures, une règle chacune :
 *   · `src/engine/` n'importe que lui-même et `shared/` ;
 *   · `shared/` — importé par le client, le serveur ET les fonctions edge —
 *     n'importe que lui-même ;
 *   · la logique de match du serveur (`match`, `coop`, `rapide`, `debit`)
 *     n'importe que `shared/` et le moteur : l'horloge et les sockets restent
 *     dans `server/index.ts`, qui les lui PASSE.
 * Et aucune des trois ne touche à ce qui rend un calcul irreproductible.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const fichiers = (dossier: string): string[] =>
  readdirSync(dossier).flatMap((n) => {
    const p = join(dossier, n);
    return statSync(p).isDirectory() ? fichiers(p) : p.endsWith(".ts") ? [p] : [];
  });

/** Le code sans ses commentaires : un commentaire qui DIT « Date.now() » n'en appelle pas. */
const sansCommentaires = (t: string): string =>
  t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const code = (f: string): string => sansCommentaires(readFileSync(f, "utf8"));

/** Les modules importés par un fichier, résolus depuis la racine du dépôt. */
const imports = (f: string): string[] =>
  // `from "…"`, `import("…")` ET `import "…"` : un import d'effet de bord,
  // sans `from`, échappait à la première version (éprouvé).
  [...code(f).matchAll(/(?:\bfrom|\bimport\s*\(|\bimport)\s*["']([^"']+)["']/g)]
    .map((m) => m[1])
    .filter((m) => m.startsWith("."))
    // En séparateurs POSIX : les couches se comparent à « src/engine/… », et
    // `normalize` rend des « \ » sous Windows — tout import y passait pour
    // une violation (les deux tests tombaient sur un poste Windows, verts en CI).
    .map((m) => normalize(join(dirname(f), m)).split("\\").join("/"));

/** Ce qui rend un calcul irreproductible, ou le lie à un navigateur. */
const IMPUR: [RegExp, string][] = [
  [/\bMath\.random\s*\(/, "Math.random()"],
  [/\bDate\.now\s*\(/, "Date.now()"],
  [/\bnew Date\s*\(/, "new Date()"],
  [/\bperformance\.now\s*\(/, "performance.now()"],
  [/\b(setTimeout|setInterval|requestAnimationFrame)\s*\(/, "minuterie"],
  [/\b(document|window|localStorage|sessionStorage|navigator)\./, "API du navigateur"],
  [/\bfetch\s*\(/, "réseau"],
];

const impuretes = (f: string): string[] => {
  const c = code(f);
  return IMPUR.filter(([re]) => re.test(c)).map(([, quoi]) => `${f} : ${quoi}`);
};

const MOTEUR = fichiers("src/engine");
const PARTAGE = fichiers("shared");
const MATCH = ["server/match.ts", "server/coop.ts", "server/rapide.ts", "server/debit.ts"];

describe("les couches pures le restent", () => {
  it("le relevé porte bien sur le code (garde contre un test qui ne lit rien)", () => {
    expect(MOTEUR.length).toBeGreaterThanOrEqual(15);
    expect(PARTAGE.length).toBeGreaterThanOrEqual(5);
  });

  it("le moteur n'importe que lui-même et shared/", () => {
    const hors = MOTEUR.flatMap((f) =>
      imports(f)
        .filter((m) => !m.startsWith("src/engine") && !m.startsWith("shared"))
        .map((m) => `${f} → ${m}`),
    );
    expect(hors).toEqual([]);
  });

  it("shared/ n'importe que lui-même : client, serveur et edge le chargent tous", () => {
    const hors = PARTAGE.flatMap((f) =>
      imports(f)
        .filter((m) => !m.startsWith("shared"))
        .map((m) => `${f} → ${m}`),
    );
    expect(hors).toEqual([]);
  });

  it("la logique de match n'importe que shared/ et le moteur", () => {
    const hors = MATCH.flatMap((f) =>
      imports(f)
        .filter((m) => !m.startsWith("shared") && !m.startsWith("src/engine"))
        .map((m) => `${f} → ${m}`),
    );
    expect(hors).toEqual([]);
  });

  it("aucune horloge, aucun hasard non seedé, aucune API de navigateur", () => {
    expect([...MOTEUR, ...PARTAGE, ...MATCH].flatMap(impuretes)).toEqual([]);
  });

  it("le détecteur voit bien ce qu'il cherche", () => {
    // Sans ce témoin, une expression régulière fausse rendrait le test
    // précédent vert pour toujours.
    const temoin = "const t = Date.now(); const r = Math.random(); window.x = 1;";
    const vus = IMPUR.filter(([re]) => re.test(temoin)).map(([, q]) => q);
    expect(vus).toEqual(["Math.random()", "Date.now()", "API du navigateur"]);
    // Et un commentaire qui en parle n'est pas un appel.
    const commente = "/** appelle Date.now() */\n// window.x\nconst a = 1;";
    expect(IMPUR.some(([re]) => re.test(sansCommentaires(commente)))).toBe(false);
  });
});

/*
 * LE CLIENT EST DÉCOUPÉ EN MODULES QUI S'APPELLENT EN ROND (ADR 0014).
 *
 * Un écran ouvre une partie, la partie revient à l'écran : ces cycles sont
 * inoffensifs tant qu'on ne se sert d'un voisin qu'À L'APPEL. Au CHARGEMENT,
 * l'ordre d'évaluation dépend des imports, et une constante lue trop tôt lève
 * « Cannot access … before initialization » — au démarrage, donc page morte.
 */
describe("le client : src/app/", () => {
  const APP = fichiers("src/app").map((f) => f.split("\\").join("/"));
  const nom = (f: string): string => f.replace(/^src\/app\/|\.ts$/g, "");
  const tousLesTs = (d: string): string[] =>
    readdirSync(d).flatMap((n) => {
      const p = `${d}/${n}`;
      return statSync(p).isDirectory() ? tousLesTs(p) : /\.tsx?$/.test(p) ? [p] : [];
    });

  /** Les noms d'un module voisin lus pendant le chargement de `texte`. */
  const lusAuChargement = (texte: string): string[] => {
    const sf = ts.createSourceFile("x.ts", texte, ts.ScriptTarget.Latest, true);
    const voisins = new Map<string, string>();
    for (const s of sf.statements) {
      if (!ts.isImportDeclaration(s) || s.importClause?.isTypeOnly) continue;
      const de = (s.moduleSpecifier as ts.StringLiteral).text;
      const noms = s.importClause?.namedBindings;
      if (!/^\.\/(?!socle$|etat$)/.test(de) || !noms || !ts.isNamedImports(noms)) continue;
      for (const e of noms.elements) if (!e.isTypeOnly) voisins.set(e.name.text, de);
    }
    const vus: string[] = [];
    const visite = (n: ts.Node): void => {
      if (ts.isImportDeclaration(n) || ts.isFunctionLike(n) || ts.isTypeNode(n)) return;
      if (ts.isIdentifier(n) && voisins.has(n.text)) vus.push(`${voisins.get(n.text)}.${n.text}`);
      ts.forEachChild(n, visite);
    };
    visite(sf);
    return vus;
  };

  it("personne n'importe main.ts, sauf l'entrée de la page", () => {
    const qui = tousLesTs("src").filter((f) => imports(f).some((m) => /^src\/main(\.ts)?$/.test(m)));
    expect(qui).toEqual(["src/entry.tsx"]);
  });

  it("src/app/ n'est importé que par le démarrage et par lui-même", () => {
    const hors = tousLesTs("src")
      .filter((f) => f !== "src/main.ts" && !f.startsWith("src/app/"))
      .filter((f) => imports(f).some((m) => m.startsWith("src/app/")));
    expect(hors).toEqual([]);
  });

  it("le socle et l'état n'importent aucun autre module de src/app/ : ils se chargent d'abord", () => {
    const hors = ["src/app/socle.ts", "src/app/etat.ts"].flatMap((f) =>
      imports(f).filter((m) => m.startsWith("src/app/")).map((m) => `${f} → ${m}`),
    );
    expect(hors).toEqual([]);
  });

  it("chaque module est chargé : un module oublié perdrait ses écouteurs en silence", () => {
    const vus = new Set<string>();
    const suit = (f: string): void => {
      if (vus.has(f)) return;
      vus.add(f);
      for (const m of imports(f)) if (m.startsWith("src/app/")) suit(`${m}.ts`);
    };
    suit("src/main.ts");
    expect(APP.length).toBeGreaterThan(20);
    expect(APP.filter((f) => !vus.has(f)).map(nom)).toEqual([]);
  });

  it("aucun module ne lit un voisin pendant son chargement", () => {
    const fautes = APP.flatMap((f) =>
      lusAuChargement(readFileSync(f, "utf8")).map((v) => `${nom(f)} lit ${v}`),
    );
    expect(fautes).toEqual([]);
  });

  it("ce détecteur voit bien ce qu'il cherche", () => {
    const tete = 'import { a } from "./voisin";\nimport { $ } from "./socle";\n';
    expect(lusAuChargement(`${tete}const b = a + 1;`)).toEqual(["./voisin.a"]);
    expect(lusAuChargement(`${tete}$("x").onclick = () => a();\nlet t: typeof a;`)).toEqual([]);
  });
});
