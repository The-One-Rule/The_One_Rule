#!/usr/bin/env node
/**
 * LES COPIES DISENT-ELLES ENCORE CE QUE DIT LEUR SOURCE ? (audit Data
 * Engineer du 16/12/2026, point 4)
 *
 *   DIRECT_URL=… node scripts/reconciliation.mjs [--ids]
 *
 * La base garde quatre COPIES, chacune tenue à la main par le code d'écriture
 * et jamais recalculée :
 *
 *   utilisateur.pieces   ← somme de mouvement_pieces.delta (le grand livre)
 *   meilleur_score       ← la meilleure performance HUMAINE du mode
 *   statistique          ← le compte des performances
 *   carte_utilisateur    ← les agrégats du carnet (`projette`)
 *
 * Une copie qui diverge ne casse rien et n'avertit personne : elle affiche
 * un faux solde, un faux record, un faux compteur. Seule une comparaison à
 * la source le voit. Ce script la fait, en LECTURE SEULE (une transaction
 * `read only`), et rien d'autre.
 *
 * Deux gravités :
 *   - ERREUR : impossible par construction. Le code d'écriture a un défaut,
 *     ou quelqu'un a écrit à la main. Sortie en 1.
 *   - AVERTISSEMENT : un écart EXPLIQUÉ, qu'on veut voir sans qu'il fasse
 *     échouer la tâche du matin (le pourquoi est écrit sur chaque contrôle).
 *
 * ⚠️ AUCUN IDENTIFIANT DE COMPTE N'EST IMPRIMÉ par défaut : la tâche tourne
 * dans GitHub Actions, dont les journaux d'un dépôt PUBLIC sont publics. On
 * imprime des nombres et des écarts. `--ids` les ajoute, pour un passage à
 * la main sur son poste.
 */

import { fileURLToPath } from "node:url";
import pg from "pg";

/** Le plafond des compteurs projetés (`MAX_VALEUR`, api/_projection.ts). */
const MAX_VALEUR = 100000;

/** Un nombre des agrégats, borné comme `projette` le borne. */
const agregat = (champ) => `greatest(0, least(${MAX_VALEUR}, floor(case when jsonb_typeof(e->'${champ}') = 'number'
  then (e->>'${champ}')::numeric else 0 end)))::int`;

/** Le meilleur run HUMAIN par compte et par mode — l'ordre de l'index de classement. */
const MEILLEUR_HUMAIN = `
  select distinct on (p.utilisateur_id, m.id)
    p.utilisateur_id, m.id as mode_jeu_id, m.code as mode, p.valeur, p.valeur2
  from performance p join mode_jeu m on m.code = p.mode
  where p.verifiee and p.verdict_bot = 'humain'
  order by p.utilisateur_id, m.id, p.valeur desc, p.valeur2 asc`;

/**
 * Chaque contrôle rend les lignes FAUTIVES, avec une colonne `utilisateur_id`
 * (jamais imprimée sans `--ids`) et ce qu'il faut pour comprendre l'écart.
 */
export const CONTROLES = [
  {
    code: "solde",
    gravite: "erreur",
    titre: "solde de pièces ≠ somme du grand livre",
    pourquoi: "Achat et import écrivent le mouvement ET le solde dans la même transaction.",
    sql: `
      select u.id as utilisateur_id, u.pieces as solde, coalesce(sum(m.delta), 0)::int as grand_livre
      from utilisateur u left join mouvement_pieces m on m.utilisateur_id = u.id
      group by u.id having u.pieces <> coalesce(sum(m.delta), 0)`,
  },
  {
    code: "achat",
    gravite: "erreur",
    titre: "achat sans son débit exact au grand livre",
    pourquoi: "Un achat payant = un mouvement, du même compte, de −prix_payé ; un achat gratuit = aucun (`delta <> 0`).",
    // ⚠️ À 0 pièce, `acheteSkin` n'écrit AUCUN mouvement — un delta nul est
    // refusé par la base. Exiger « exactement un » rendait la tâche du matin
    // rouge chaque jour dès le premier achat gratuit (audit du 16/12 au soir).
    sql: `
      select a.utilisateur_id, a.prix_paye, count(m.id)::int as mouvements, coalesce(sum(m.delta), 0)::int as debit
      from achat a left join mouvement_pieces m on m.achat_id = a.id and m.utilisateur_id = a.utilisateur_id
      group by a.id
      having count(m.id) <> case when a.prix_paye > 0 then 1 else 0 end
          or coalesce(sum(m.delta), 0) <> -a.prix_paye`,
  },
  {
    code: "record_absent",
    gravite: "erreur",
    titre: "performance humaine sans record du mode",
    pourquoi: "posePerf crée le record dans la transaction qui écrit la performance.",
    sql: `
      select b.utilisateur_id, b.mode, b.valeur
      from (${MEILLEUR_HUMAIN}) b
      left join meilleur_score ms on ms.utilisateur_id = b.utilisateur_id and ms.mode_jeu_id = b.mode_jeu_id
      where ms.id is null`,
  },
  {
    code: "record_en_retard",
    gravite: "erreur",
    titre: "record plus faible que la meilleure performance humaine",
    pourquoi: "posePerf améliore le record dès qu'une performance humaine le bat.",
    sql: `
      select b.utilisateur_id, b.mode, ms.valeur as record, b.valeur as performance
      from (${MEILLEUR_HUMAIN}) b
      join meilleur_score ms on ms.utilisateur_id = b.utilisateur_id and ms.mode_jeu_id = b.mode_jeu_id
      where b.valeur > ms.valeur or (b.valeur = ms.valeur and b.valeur2 < ms.valeur2)`,
  },
  {
    code: "record_mal_lie",
    gravite: "erreur",
    titre: "record qui désigne la performance d'un autre compte ou d'un autre mode",
    pourquoi: "performance_id est posé avec le record, depuis la performance écrite.",
    sql: `
      select ms.utilisateur_id, m.code as mode, p.mode as mode_de_la_performance
      from meilleur_score ms join mode_jeu m on m.id = ms.mode_jeu_id
      join performance p on p.id = ms.performance_id
      where p.utilisateur_id <> ms.utilisateur_id or p.mode <> m.code`,
  },
  {
    code: "record_sans_preuve",
    gravite: "avertissement",
    titre: "record qu'aucune performance humaine ne justifie plus",
    pourquoi: "Jusqu'au 27/12/2026, un run meilleur mais jugé douteux écrasait la "
      + "performance humaine du jour, et le record gardait une valeur sans preuve. Le dépôt "
      + "ne le fait plus : seuls des écarts d'AVANT cette date sont attendus ici.",
    sql: `
      select ms.utilisateur_id, m.code as mode, ms.valeur as record, b.valeur as meilleure_humaine
      from meilleur_score ms join mode_jeu m on m.id = ms.mode_jeu_id
      left join (${MEILLEUR_HUMAIN}) b on b.utilisateur_id = ms.utilisateur_id and b.mode_jeu_id = ms.mode_jeu_id
      where b.utilisateur_id is null or ms.valeur > b.valeur or (ms.valeur = b.valeur and ms.valeur2 < b.valeur2)`,
  },
  {
    code: "statistique_absente",
    gravite: "erreur",
    titre: "compte avec des performances mais sans statistique",
    pourquoi: "posePerf tient la statistique dans la même transaction.",
    sql: `
      select p.utilisateur_id, count(*)::int as performances
      from performance p left join statistique s on s.utilisateur_id = p.utilisateur_id
      where s.utilisateur_id is null group by p.utilisateur_id`,
  },
  {
    code: "statistique",
    gravite: "erreur",
    titre: "jours classés ≠ nombre de performances",
    pourquoi: "Un jour classé = une performance, donc deux quand le même jour est joué au téléphone "
      + "et au clavier (runs ≥ jours, lui, est un CHECK de la base).",
    sql: `
      select s.utilisateur_id, s.jours_classes, s.runs_verifies, count(p.id)::int as performances
      from statistique s left join performance p on p.utilisateur_id = s.utilisateur_id
      group by s.utilisateur_id
      having s.jours_classes <> count(p.id)`,
  },
  {
    code: "projection_en_retard",
    gravite: "erreur",
    titre: "carte de la collection EN DESSOUS du carnet",
    pourquoi: "La projection est écrite au maximum, avec les agrégats, dans la même transaction.",
    sql: `
      select cu.utilisateur_id, r.code as regle,
        cu.meilleur, ${agregat("best")} as best, cu.pieges, ${agregat("pieges")} as pieges_carnet,
        cu.runs, ${agregat("runs")} as runs_carnet
      from carte_utilisateur cu join carte c on c.id = cu.carte_id join regle r on r.id = c.regle_id
      join utilisateur u on u.id = cu.utilisateur_id
      cross join lateral (select u.agregats->'carnet'->r.code as e) x
      where x.e is not null and (cu.meilleur < ${agregat("best")} or cu.pieges < ${agregat("pieges")} or cu.runs < ${agregat("runs")})`,
  },
  {
    code: "carnet_recule",
    gravite: "avertissement",
    titre: "carnet EN DESSOUS de sa projection (ou carte projetée absente du carnet)",
    pourquoi: "La projection ne recule jamais ; le carnet, lui, est réécrit par le client "
      + "après fusion. Un écart dit que des agrégats ont reculé quelque part.",
    sql: `
      select cu.utilisateur_id, r.code as regle, cu.meilleur, coalesce(${agregat("best")}, 0) as best
      from carte_utilisateur cu join carte c on c.id = cu.carte_id join regle r on r.id = c.regle_id
      join utilisateur u on u.id = cu.utilisateur_id
      cross join lateral (select u.agregats->'carnet'->r.code as e) x
      where x.e is null or cu.meilleur > ${agregat("best")} or cu.pieges > ${agregat("pieges")} or cu.runs > ${agregat("runs")}`,
  },
  {
    code: "projection_manquante",
    gravite: "avertissement",
    titre: "règle du carnet sans sa carte projetée",
    pourquoi: "Normal pour un compte qui ne s'est pas resynchronisé depuis la migration 0008 : "
      + "la base ne refusionne pas, la projection se remplit à la synchronisation suivante.",
    sql: `
      select u.id as utilisateur_id, r.code as regle
      from utilisateur u cross join lateral jsonb_object_keys(
        case when jsonb_typeof(u.agregats->'carnet') = 'object' then u.agregats->'carnet' else '{}'::jsonb end) k(code)
      join regle r on r.code = k.code join carte c on c.regle_id = r.id
      left join carte_utilisateur cu on cu.utilisateur_id = u.id and cu.carte_id = c.id
      where u.supprime_le is null and cu.utilisateur_id is null`,
  },
];

/** Passe tous les contrôles, en lecture seule. Rend `[{ ...controle, lignes }]`. */
export async function reconcilie(client) {
  await client.query("begin transaction isolation level repeatable read read only");
  try {
    const resultats = [];
    for (const c of CONTROLES) resultats.push({ ...c, lignes: (await client.query(c.sql)).rows });
    return resultats;
  } finally {
    await client.query("rollback");
  }
}

/** Le bilan imprimable. Sans `ids`, aucune colonne `utilisateur_id`. */
export function bilan(resultats, { ids = false, exemples = 5 } = {}) {
  const lignes = [];
  for (const r of resultats) {
    const marque = r.lignes.length === 0 ? "ok " : r.gravite === "erreur" ? "ERR" : "avt";
    lignes.push(`${marque} ${String(r.lignes.length).padStart(5)}  ${r.code} — ${r.titre}`);
    if (r.lignes.length === 0) continue;
    lignes.push(`             ${r.pourquoi}`);
    for (const l of r.lignes.slice(0, exemples)) {
      const { utilisateur_id, ...reste } = l;
      const champs = Object.entries(reste).map(([k, v]) => `${k}=${v}`).join(" ");
      lignes.push(`             · ${ids ? `${utilisateur_id} ` : ""}${champs}`);
    }
    if (r.lignes.length > exemples) lignes.push(`             · … et ${r.lignes.length - exemples} de plus`);
  }
  return lignes.join("\n");
}

export const erreurs = (resultats) =>
  resultats.filter((r) => r.gravite === "erreur").reduce((s, r) => s + r.lignes.length, 0);

async function principal() {
  const url = process.env.DIRECT_URL ?? process.env.DATABASE_URL;
  if (!url) {
    console.error("Il faut DIRECT_URL (ou DATABASE_URL).");
    process.exit(1);
  }
  const client = new pg.Client({ connectionString: url, connectionTimeoutMillis: 10_000 });
  await client.connect();
  try {
    const resultats = await reconcilie(client);
    console.log(bilan(resultats, { ids: process.argv.includes("--ids") }));
    const n = erreurs(resultats);
    if (n > 0) {
      console.error(`${n} écart(s) impossible(s) par construction : une copie a divergé de sa source.`);
      process.exitCode = 1;
    } else {
      console.log("Aucune copie n'a divergé de sa source.");
    }
  } finally {
    await client.end();
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  principal().catch((err) => {
    console.error(String(err?.message ?? err));
    process.exit(1);
  });
}
