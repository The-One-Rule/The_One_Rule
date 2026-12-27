-- ===================================================================
-- 7 — L'ARCHIVE DES MESURES PEUT OUBLIER (RGPD, décision du 17/12/2026)
--
-- `scripts/purge-evenements.mjs` supprime chaque matin les mesures de plus
-- de 13 mois et les mots libres des avis de plus de 3 mois (le cadre de la
-- mesure sans consentement plafonne la conservation à 25 mois). Il tourne
-- dans le flux du matin, avec le secret de l'archive : `tor_archive`, qui
-- pouvait LIRE et AJOUTER (migration 6), reçoit le droit de SUPPRIMER — sur
-- `evenement` seulement, et rien d'autre ne change.
-- ===================================================================

grant delete on table evenement to tor_archive;
