-- L'ARCHIVE DES ÉVÉNEMENTS (audit Data Engineer du 16/12/2026, point 1).
--
-- La collecte (`api/collect.ts`) écrit dans Redis, une liste par jour de
-- réception (`ev:AAAA-MM-JJ`), qui EXPIRE au bout de 40 jours. Mesuré le
-- 16/12/2026 : aucune donnée du 25/11 au 14/12, une panne que personne n'a vue
-- pendant trois semaines — et que l'expiration aurait de toute façon effacée.
-- Les mesures sont la donnée la plus précieuse du projet et la seule qui
-- disparaissait d'elle-même.
--
-- `scripts/archive-evenements.mjs` recopie ici, chaque jour, les listes des
-- jours ÉCOULÉS. Redis reste le tampon d'écriture : la collecte ne touche
-- jamais la base, donc une panne de base ne coûte pas une mesure.
--
-- `(jour, rang)` est la position de la ligne dans SA liste Redis. Une liste
-- d'un jour écoulé ne bouge plus (la collecte n'ajoute qu'au jour de
-- réception, `RPUSH` n'ajoute qu'en queue) : la paire identifie la ligne pour
-- toujours. C'est ce qui rend la recopie REJOUABLE — `on conflict do nothing`
-- — et donc capable de combler seule un jour où la tâche n'a pas tourné.
--
-- `donnees` garde la ligne ENTIÈRE, telle que `report.mjs` la lit : on
-- archive le fait brut, on n'interprète rien à l'écriture. `ev`, `appareil`
-- et `recu_le` en sont des copies extraites pour l'index et les requêtes.
--
-- Aucune ligne ne référence `utilisateur` : `appareil` est l'identifiant
-- ALÉATOIRE de l'appareil (`src/analytics`), jamais rattaché à un compte
-- (décision n°12). Une suppression de compte n'a donc rien à effacer ici.

create table "evenement" (
  "jour"     date        not null,
  "rang"     integer     not null,
  "recu_le"  timestamptz not null,
  "ev"       text        not null,
  "appareil" text        not null,
  "donnees"  jsonb       not null,
  constraint "evenement_pkey" primary key ("jour", "rang"),
  constraint "evenement_rang_positif" check ("rang" >= 0),
  constraint "evenement_ev" check (length("ev") between 1 and 40),
  constraint "evenement_appareil" check (length("appareil") between 1 and 16),
  constraint "evenement_donnees_objet" check (jsonb_typeof("donnees") = 'object')
);

create index "evenement_par_type" on "evenement" ("ev", "recu_le");
create index "evenement_par_appareil" on "evenement" ("appareil", "recu_le");

-- Comme toute table : RLS sans politique, donc rien pour la clé publique. La
-- migration 3 a déjà retiré les droits PAR DÉFAUT d'`anon` et `authenticated`
-- pour le rôle qui migre ; la révocation explicite tient même si un autre
-- rôle crée la table un jour. Gardée par l'existence des rôles : la base de
-- la CI n'a pas ceux de Supabase.
alter table "evenement" enable row level security;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon')
     and exists (select 1 from pg_roles where rolname = 'authenticated') then
    revoke all on table "evenement" from anon, authenticated;
  end if;
end $$;
