-- ===================================================================
-- 3 — SÉCURITÉ ET INTÉGRITÉ (audit de la base, 16/12/2026)
--
-- Cinq correctifs relevés en inspectant la base de production, chacun avec
-- la mesure qui l'a fait trouver :
--
--   1. `_prisma_migrations` était la SEULE table sans RLS — Prisma la crée
--      hors des migrations, donc `tests/migrations` ne la voyait pas — et
--      Supabase donne par défaut TOUS les droits à `anon` et `authenticated`
--      sur le schéma public (relevé en production : 7 droits × 20 tables).
--      Avec la clé publique, l'historique des migrations se lisait et
--      s'écrivait par l'API : une ligne ajoutée y fait croire à Prisma qu'une
--      migration future est appliquée, et il la saute en silence.
--   2. Des CHECK que la table OPPOSABLE n'avait pas, alors que
--      `meilleur_score`, sa copie, les avait : valeur et départage positifs,
--      verdict borné, un run du jour toujours daté.
--   3. Les formes que le code impose déjà sans que la base le garantisse :
--      fournisseur, longueur du pseudo, alphabet du code d'ami.
--   4. RGPD : `archive_demande_ami_0008` gardait QUI avait voulu être ami
--      avec QUI, y compris pour les comptes supprimés depuis.
--   5. Un index sur `amitie(ami_id)` : l'amitié est stockée dans les deux
--      sens et la suppression d'un compte la cherche par les deux colonnes.
--
-- ⚠️ AUCUN CHANGEMENT AVANT LE CONTRÔLE. Un CHECK posé sur une table qui le
-- viole fait échouer la migration À MOITIÉ appliquée. Le bloc ci-dessous
-- compte d'abord les lignes fautives et s'arrête en les nommant, avant de
-- toucher à quoi que ce soit — même doctrine que 0006.
-- ===================================================================

do $$
declare
  fautes text := '';
  n bigint;
begin
  select count(*) into n from performance where valeur < 0 or valeur2 < 0;
  if n > 0 then fautes := fautes || format(' performance (valeur/valeur2 négatifs) : %s ;', n); end if;
  select count(*) into n from performance where verdict_bot not in ('humain', 'douteux', 'automatisé');
  if n > 0 then fautes := fautes || format(' performance (verdict_bot inconnu) : %s ;', n); end if;
  select count(*) into n from performance where mode = 'daily' and jour is null;
  if n > 0 then fautes := fautes || format(' performance (run du jour sans jour) : %s ;', n); end if;
  select count(*) into n from lien_plateforme where fournisseur not in ('google', 'discord');
  if n > 0 then fautes := fautes || format(' lien_plateforme (fournisseur inconnu) : %s ;', n); end if;
  select count(*) into n from utilisateur where length(pseudo) > 14;
  if n > 0 then fautes := fautes || format(' utilisateur (pseudo > 14) : %s ;', n); end if;
  select count(*) into n from utilisateur where code_ami is not null and code_ami !~ '^[A-HJKMNP-Z2-9]{6}$';
  if n > 0 then fautes := fautes || format(' utilisateur (code_ami hors alphabet) : %s ;', n); end if;
  if fautes <> '' then
    raise exception 'migration 3 arrêtée AVANT tout changement — lignes à corriger :%', fautes;
  end if;
end $$;

-- 1. L'historique de Prisma rejoint les autres tables, et la clé publique ne
--    reçoit plus rien. Gardé par l'existence des rôles : une base de test ou
--    de CI n'a ni `anon` ni `authenticated`, et n'a pas toujours la table de
--    Prisma (le contrat rejoue les migrations à la main).
do $$
begin
  if to_regclass('public._prisma_migrations') is not null then
    execute 'alter table public._prisma_migrations enable row level security';
  end if;
  if exists (select 1 from pg_roles where rolname = 'anon')
     and exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on all tables    in schema public from anon, authenticated';
    execute 'revoke all on all sequences in schema public from anon, authenticated';
    execute 'revoke all on all functions in schema public from anon, authenticated';
    -- Les tables que les prochaines migrations créeront (même rôle que
    -- celui qui migre) naîtront sans ces droits.
    execute 'alter default privileges in schema public revoke all on tables    from anon, authenticated';
    execute 'alter default privileges in schema public revoke all on sequences from anon, authenticated';
    execute 'alter default privileges in schema public revoke all on functions from anon, authenticated';
  end if;
end $$;

-- 2. La table opposable.
alter table "performance"
  add constraint "performance_valeurs_positives" check ("valeur" >= 0 and "valeur2" >= 0),
  add constraint "performance_verdict_bot" check ("verdict_bot" in ('humain', 'douteux', 'automatisé')),
  add constraint "performance_jour_du_daily" check ("mode" <> 'daily' or "jour" is not null);

-- 3. Les formes que le code impose (shared/compte.ts, shared/amis.ts, api/auth.ts).
alter table "lien_plateforme"
  add constraint "lien_plateforme_fournisseur" check ("fournisseur" in ('google', 'discord'));
alter table "utilisateur"
  add constraint "utilisateur_pseudo_longueur" check (length("pseudo") <= 14),
  add constraint "utilisateur_code_ami_format" check ("code_ami" is null or "code_ami" ~ '^[A-HJKMNP-Z2-9]{6}$');

-- 4. L'archive oublie les comptes supprimés (et `supprime()` l'efface désormais).
delete from "archive_demande_ami_0008" x
using "utilisateur" u
where u."supprime_le" is not null and u."id" in (x."de_id", x."a_id");

-- 5. L'amitié par son second côté.
create index "amitie_par_ami" on "amitie"("ami_id");
