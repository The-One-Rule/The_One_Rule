-- ===================================================================
-- 6 — DES RÔLES À MOINDRE PRIVILÈGE, ET DES CODES DE CATALOGUE FIGÉS
-- (audit Data Engineer du 16/12/2026 au soir, P1-3 et P3-10)
--
-- 1. TOUT se connectait en PROPRIÉTAIRE des tables : les fonctions Vercel,
--    l'archive et la réconciliation (secret d'un dépôt PUBLIC). Le
--    propriétaire passe le RLS et fait du DDL : une fonction compromise ou un
--    script fautif pouvait `drop table`. Trois rôles, SANS connexion ici —
--    Pierre leur donne un mot de passe lui-même (docs/DEPLOIEMENT.md §2 bis),
--    jamais dans une migration publique :
--
--      tor_app      les fonctions `api/` : le DML que le dépôt fait, et RIEN
--                   d'autre. Le grand livre (`achat`, `mouvement_pieces`) en
--                   INSERTION seule : il ne se réécrit plus, même par l'API.
--                   `utilisateur` sans DELETE : la suppression est logique.
--                   Le catalogue en lecture. Aucun accès à `evenement`.
--      tor_archive  `archive-evenements.mjs` : `evenement`, lire et ajouter.
--      tor_lecture  réconciliation, sauvegarde, `pull-base.mjs` : tout lire,
--                   rien écrire.
--
--    ⚠️ LE RLS EST SANS POLITIQUE sur chaque table : un rôle non propriétaire
--    y verrait ZÉRO ligne, en silence (pas d'erreur : des comptes « absents »).
--    Chaque droit vient donc avec sa politique `to <rôle> using (true)` ; le
--    droit SQL dit quelle commande, la politique laisse voir les lignes. La
--    clé publique (`anon`, `authenticated`) n'en reçoit toujours aucune.
--
--    Rien ne change tant que les adresses ne changent pas : les connexions
--    actuelles restent en propriétaire. Ordre libre avec le code.
--
-- 2. `performance.mode` et `performance.regle` pointent vers des CODES en
--    `ON UPDATE CASCADE`, sans index sur ces colonnes : renommer un code
--    aurait réécrit EN SILENCE la table opposable, en la parcourant toute.
--    La doctrine du catalogue est qu'un élément ne change pas : il se retire
--    (`retire_le`). `RESTRICT` : un renommage échoue en se nommant.
-- ===================================================================

-- 1. Les rôles (globaux au serveur : peut-être déjà là, d'une base voisine).
do $$
declare r text;
begin
  foreach r in array array['tor_app', 'tor_archive', 'tor_lecture'] loop
    if not exists (select 1 from pg_roles where rolname = r) then
      execute format('create role %I nologin', r);
    end if;
  end loop;
end $$;

grant usage on schema public to tor_app, tor_archive, tor_lecture;

-- tor_app : table par table, ce que `api/_depot-prisma.ts` fait — relevé sur
-- son code le 16/12/2026. Un droit en trop est une porte ; un droit manquant
-- fait tomber le contrat, qui tourne SOUS ce rôle (tests/depot-contrat).
do $$
declare
  t record;
begin
  for t in select * from (values
    ('utilisateur',              'select, insert, update'),
    ('lien_plateforme',          'select, insert, delete'),
    ('performance',              'select, insert, update, delete'),
    ('statistique',              'select, insert, update, delete'),
    ('meilleur_score',           'select, insert, update, delete'),
    ('amitie',                   'select, insert, delete'),
    ('demande_ami',              'select, insert, delete'),
    ('skin_utilisateur',         'select, insert, delete'),
    ('achat',                    'select, insert'),
    ('mouvement_pieces',         'select, insert'),
    ('carte_utilisateur',        'select, insert, update, delete'),
    ('progression_chapitre',     'select, insert, update, delete'),
    ('archive_demande_ami_0008', 'select, delete'),
    ('regle',                    'select'),
    ('carte',                    'select'),
    ('chapitre',                 'select'),
    ('skin',                     'select'),
    ('mode_jeu',                 'select'),
    ('mode_jeu_regle',           'select')
  ) as v(nom, droits) loop
    execute format('grant %s on table %I to tor_app', t.droits, t.nom);
    execute format('create policy %I on %I to tor_app using (true) with check (true)', t.nom || '_tor_app', t.nom);
  end loop;
end $$;

-- tor_archive : la seule table des mesures.
grant select, insert on table evenement to tor_archive;
create policy evenement_tor_archive on evenement to tor_archive using (true) with check (true);

-- tor_lecture : tout lire, y compris l'historique de Prisma (la sauvegarde
-- le compare), et les tables que les migrations suivantes créeront.
grant select on all tables in schema public to tor_lecture;
grant select on all sequences in schema public to tor_lecture;
alter default privileges in schema public grant select on tables to tor_lecture;

do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('create policy %I on %I for select to tor_lecture using (true)', t || '_tor_lecture', t);
  end loop;
end $$;

-- 2. Les codes du catalogue ne se renomment plus en cascade.
alter table "performance" drop constraint "performance_mode_fkey";
alter table "performance" add constraint "performance_mode_fkey"
  foreign key ("mode") references "mode_jeu"("code") on delete restrict on update restrict;
alter table "performance" drop constraint "performance_regle_fkey";
alter table "performance" add constraint "performance_regle_fkey"
  foreign key ("regle") references "regle"("code") on delete restrict on update restrict;
