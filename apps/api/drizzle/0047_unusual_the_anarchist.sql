-- Artificier — imprégnations : un objet imprégné est la version MAGIQUE d'un
-- objet ordinaire de l'inventaire (nom « +1 », bonus magique posés à
-- l'imprégnation). Deux colonnes sur `items`, SANS reconstruire la table :
-- `infusion_id` (id du catalogue artificerInfusions.ts) et `infused_by`
-- (l'artificier qui a posé l'imprégnation — le bonus passe à +2 au niveau 10
-- d'artificier, l'imprégnation finit à sa mort : SET NULL). La base est
-- retrouvée par `derived_from_item_id`, déjà posé sur les copies dérivées.
-- drizzle-kit génère ici le ADD COLUMN avec la seule référence ; l'action est
-- complétée à la main (testé en SQLite : acceptée sur un ADD COLUMN), comme
-- sur 0046 — sans elle, supprimer un artificier qui a imprégné lève « FOREIGN
-- KEY constraint failed ». meta/0047_snapshot.json (généré par drizzle-kit)
-- porte déjà « set null » : c'est lui que les prochains diffs mesurent.
ALTER TABLE `items` ADD `infusion_id` text;--> statement-breakpoint
ALTER TABLE `items` ADD `infused_by` integer REFERENCES characters(id) ON DELETE set null;--> statement-breakpoint
-- Imprégnation d'objet n'est plus un compteur manuel (les objets imprégnés sont
-- suivis sur eux-mêmes par la sous-section « Imprégnations » du catalogue de
-- classe) : les lignes de trait héritées perdent leur compteur, sinon un repos
-- long le rechargerait indéfiniment.
UPDATE `character_features`
SET `counter_max` = NULL, `counter_current` = NULL, `reset_type` = NULL
WHERE `catalog_id` = 'artificier-objets-infuses';
