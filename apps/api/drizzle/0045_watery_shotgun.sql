-- Issue du combat : deux colonnes sur `encounters`, SANS reconstruire la table.
-- drizzle-kit génère ici un rebuild (CREATE __new_encounters … DROP TABLE
-- `encounters`) pour poser le CHECK — refusé : la connexion tourne avec
-- foreign_keys = ON (le PRAGMA OFF du rebuild est un no-op dans la
-- transaction du migrateur) et `combatants` référence `encounters` EN ON
-- DELETE CASCADE, le DROP TABLE vidrait le combat ; son INSERT … SELECT lit
-- de plus des colonnes absentes de l'ancienne table. SQLite accepte un CHECK
-- en contrainte de COLONNE d'un ADD COLUMN : même garde, zéro reconstruction.
-- meta/0045_snapshot.json (généré par drizzle-kit) reste ce contre quoi les
-- prochains diffs se mesurent.
ALTER TABLE `encounters` ADD `outcome` text CONSTRAINT `encounters_outcome_check` CHECK (outcome IS NULL OR outcome IN ('epic_win','win','stop','flee','loss','terrible_loss'));--> statement-breakpoint
ALTER TABLE `encounters` ADD `ended_at` text;
