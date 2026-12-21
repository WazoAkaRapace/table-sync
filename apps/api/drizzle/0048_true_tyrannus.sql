-- Artificier — imprégnations qui CRÉENT leur objet (Réplique d'objet magique,
-- Serviteur homoncule, Bottes du sentier sinueux) : aucune cible d'inventaire à
-- imprégner, mais l'objet créé compte dans le plafond d'objets imprégnés. Le
-- joueur le nomme en posant l'imprégnation : le nom vit sur la ligne de trait
-- qui la connaît. Non NULL = posée ; NULL = libre. SANS reconstruire la table.
ALTER TABLE `character_features` ADD `infused_object` text;
