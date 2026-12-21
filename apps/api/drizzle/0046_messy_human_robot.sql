-- Ressource partagée : rattachement MANUEL d'une utilisation à la ligne de
-- trait dont le compteur lui sert de réserve. drizzle-kit génère ici le
-- ADD COLUMN avec la seule référence ; l'action est complétée à la main
-- (testé en SQLite : acceptée sur un ADD COLUMN) — sans elle, supprimer un
-- porteur dont une utilisation est rattachée lève « FOREIGN KEY constraint
-- failed ». meta/0046_snapshot.json (généré) porte déjà « set null ».
ALTER TABLE `character_features` ADD `pool_owner_id` integer REFERENCES character_features(id) ON DELETE SET NULL;