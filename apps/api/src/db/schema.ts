/**
 * Drizzle schema — source of truth for FUTURE schema changes.
 *
 * It mirrors the legacy-complete state (schema.sql + every COLUMN_MIGRATIONS
 * entry). Those legacy files are FROZEN: they still run on boot to create the
 * baseline, but never grow again. From now on:
 *
 *   1. edit this file
 *   2. npm run db:generate   (drizzle-kit generate → apps/api/drizzle/00NN_*.sql)
 *   3. commit schema.ts + the generated migration file
 *
 * Server boot applies pending migrations automatically (db/drizzle.ts).
 * The `drizzle/0000_*.sql` baseline is intentionally a no-op: the legacy
 * migrate() already creates the full schema on every DB, so 0000 only pins
 * the snapshot the diff chain starts from.
 *
 * Known unrepresentable details (kept correct by the frozen legacy path):
 * - `users.username` has `COLLATE NOCASE` (Drizzle has no column-collation API).
 *   If a future migration ever rebuilds the users table, re-add it by hand in SQL.
 * - JSON-in-TEXT columns are declared plain `text()`; switch individual columns
 *   to `text({ mode: 'json' })` only when their query sites migrate to Drizzle.
 */

import { sql } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
  unique,
  type AnySQLiteColumn,
} from 'drizzle-orm/sqlite-core';

export const users = sqliteTable('users', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  username: text('username').notNull().unique('users_username_unique'),
  passwordHash: text('password_hash').notNull(),
  displayName: text('display_name').notNull(),
  // Stocké normalisé (trim + minuscules) côté API ; les comptes existants
  // restent sans email (nullable). Unique sans COLLATE NOCASE : la
  // normalisation applicative suffit, pas de rebuild de table.
  email: text('email').unique('users_email_unique'),
  // NULL = adresse non vérifiée. Renseigné par le clic sur le lien de
  // vérification (ou par un reset de mot de passe réussi : le clic sur le
  // lien e-mail prouve la maîtrise de la boîte).
  emailVerifiedAt: text('email_verified_at'),
  // Changement en attente : l'adresse vérifiée reste active jusqu'à ce que
  // la nouvelle prouve la boîte via son propre lien (unique, NULL multiples ok).
  pendingEmail: text('pending_email').unique('users_pending_email_unique'),
  // Visite guidée vue (serveur) : NULL = jamais vue. Horodatage plutôt que
  // booléen pour dater l'adoption et faciliter le diagnostic. Synchronisé
  // depuis le localStorage historique au premier chargement post-migration.
  tutorialSeenAt: text('tutorial_seen_at'),
  // Onglets dont la visite propre a déjà été jouée — JSON array d'ids
  // (['survival', 'stats', …]). NULL = aucun (nouveau compte ou reset).
  tutorialTabsDone: text('tutorial_tabs_done'),
  // Visite guidée DÉSACTIVÉE pour ce compte (« Ne plus montrer les
  // tutoriels », Mon compte) : coupe TOUT déclenchement, tous appareils —
  // un membre aguerri ne veut plus jamais d'info-bulle, même sur un onglet
  // jamais visité. Distinct de tutorialSeenAt (qui date l'adoption) : la
  // désactivation survive au reset et inversement.
  tutorialDisabled: integer('tutorial_disabled').notNull().default(0),
  // Verrou d'écran DÉSACTIVÉ pour ce compte (« Garder l'écran allumé »,
  // Mon compte) : quand il vaut 1, l'app ne demande plus à l'OS de garder
  // l'écran allumé tant qu'elle est visible — la veille de l'appareil
  // reprend la main, sur tous les écrans et tous les appareils. Par défaut
  // l'écran reste allumé : c'est l'écran de table et la fiche qui vivent
  // posés pendant la session.
  wakeLockDisabled: integer('wake_lock_disabled').notNull().default(0),
  createdAt: text('created_at')
    .notNull()
    .default(sql`(datetime('now'))`),
});

export const parties = sqliteTable(
  'parties',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    name: text('name').notNull(),
    gmUserId: integer('gm_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    inviteCode: text('invite_code').notNull().unique('parties_invite_code_unique'),
    encumbranceMode: text('encumbrance_mode').notNull().default('variant'),
    // Players may create custom items themselves (GM keeps the kill switch).
    playersCreateItems: integer('players_create_items').notNull().default(1),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (_t) => [
    check(
      'parties_encumbrance_mode_check',
      sql`encumbrance_mode IN ('variant','standard','slots')`,
    ),
  ],
);

export const partyMembers = sqliteTable(
  'party_members',
  {
    partyId: integer('party_id')
      .notNull()
      .references(() => parties.id, { onDelete: 'cascade' }),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    role: text('role').notNull().default('player'),
    joinedAt: text('joined_at')
      .notNull()
      .default(sql`(datetime('now'))`),
    // Per-member "last opened" — drives the register's ordering (most
    // recently opened party first). NULL = never opened (falls back to
    // the party's created_at when sorting).
    lastOpenedAt: text('last_opened_at'),
  },
  (t) => [
    primaryKey({ columns: [t.partyId, t.userId] }),
    check('party_members_role_check', sql`role IN ('gm','player')`),
  ],
);

/** GM bans: the door is locked against the invite code for these users. */
export const partyBans = sqliteTable(
  'party_bans',
  {
    partyId: integer('party_id')
      .notNull()
      .references(() => parties.id, { onDelete: 'cascade' }),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    bannedAt: text('banned_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (t) => [
    primaryKey({ columns: [t.partyId, t.userId] }),
    index('idx_party_bans_user').on(t.userId),
  ],
);

export const characters = sqliteTable(
  'characters',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    partyId: integer('party_id')
      .notNull()
      .references(() => parties.id, { onDelete: 'cascade' }),
    ownerId: integer('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    strength: integer('strength').notNull().default(10),
    capacityMultiplier: real('capacity_multiplier').notNull().default(1.0),
    exhaustion: integer('exhaustion').notNull().default(0),
    conditions: text('conditions').notNull().default('[]'),
    foodDays: integer('food_days').notNull().default(0),
    waterDays: integer('water_days').notNull().default(0),
    maxHp: integer('max_hp').notNull().default(1),
    currentHp: integer('current_hp').notNull().default(1),
    tempHp: integer('temp_hp').notNull().default(0),
    // --- Character sheet: ability scores, class/race/level, skills, spells ---
    level: integer('level').notNull().default(1),
    dexterity: integer('dexterity').notNull().default(10),
    constitution: integer('constitution').notNull().default(10),
    intelligence: integer('intelligence').notNull().default(10),
    wisdom: integer('wisdom').notNull().default(10),
    charisma: integer('charisma').notNull().default(10),
    characterClass: text('character_class'),
    race: text('race'),
    background: text('background'),
    speed: real('speed').notNull().default(9), // meters (9 m = 30 ft)
    skillProficiencies: text('skill_proficiencies').notNull().default('[]'),
    skillExpertise: text('skill_expertise').notNull().default('[]'),
    toolProficiencies: text('tool_proficiencies').notNull().default('[]'),
    toolExpertise: text('tool_expertise').notNull().default('[]'),
    languages: text('languages').notNull().default('[]'),
    savingThrowProficiencies: text('saving_throw_proficiencies').notNull().default('[]'),
    spellSlotsUsed: text('spell_slots_used').notNull().default('[0,0,0,0,0,0,0,0,0]'),
    // --- Description / personality ---
    alignment: text('alignment'),
    sex: text('sex'),
    height: text('height'),
    weight: text('weight'),
    age: text('age'),
    skin: text('skin'),
    eyes: text('eyes'),
    hair: text('hair'),
    portraitUrl: text('portrait_url'),
    personalityTraits: text('personality_traits'),
    ideals: text('ideals'),
    bonds: text('bonds'),
    flaws: text('flaws'),
    appearance: text('appearance'),
    backstory: text('backstory'),
    alliesOrganizations: text('allies_organizations'),
    armorClassOverride: integer('armor_class_override'),
    deathSaveSuccesses: integer('death_save_successes').notNull().default(0),
    deathSaveFailures: integer('death_save_failures').notNull().default(0),
    inspiration: integer('inspiration').notNull().default(0),
    // Secret character prep: invisible to other players, inactive in combat
    hidden: integer('hidden').notNull().default(0),
    notes: text('notes'),
    copper: integer('copper').notNull().default(0),
    silver: integer('silver').notNull().default(0),
    electrum: integer('electrum').notNull().default(0),
    gold: integer('gold').notNull().default(0),
    platinum: integer('platinum').notNull().default(0),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
    // --- Columns historically added via COLUMN_MIGRATIONS (ALTER TABLE) ---
    concentrating: integer('concentrating').notNull().default(0),
    // Issue #189 — état Rage du barbare : jumeau de concentrating. La
    // consommation de charge vitte dans character_features (compteur ⚡ du
    // catalogue barbare-rage), l'état visible sur la fiche vit ici.
    raging: integer('raging').notNull().default(0),
    weaponProficiencies: text('weapon_proficiencies'),
    armorProficiencies: text('armor_proficiencies'),
    fightingStyle: text('fighting_style'),
    wildShapeSlug: text('wild_shape_slug'),
    wildShapeHp: integer('wild_shape_hp'),
    wildShapeMaxHp: integer('wild_shape_max_hp'),
    wildShapeUses: integer('wild_shape_uses').notNull().default(2),
    hitDiceUsed: integer('hit_dice_used').notNull().default(0),
    wildShapeSeenJson: text('wild_shape_seen_json').notNull().default('[]'),
    druidCircle: text('druid_circle'),
    divineDomain: text('divine_domain'),
    landCircle: text('land_circle'),
    sacredOath: text('sacred_oath'),
    // Subclass key (CLASS_SUBCLASSES) for classes without a dedicated column
    subclass: text('subclass'),
    // --- Multiclassage (SRD 5.1) ---
    // Pact-magic pool (Occultiste), SEPARATE from spell_slots_used: a
    // warlock mixed with another caster owns both pools and they would
    // collide at the same array index. Recharges on a short rest.
    pactSlotsUsed: text('pact_slots_used').notNull().default('[0,0,0,0,0,0,0,0,0]'),
    // Active Unarmored Defense when several are available (null = best auto)
    unarmoredDefense: text('unarmored_defense'),
  },
  (t) => [
    check('characters_strength_check', sql`strength >= 1`),
    check('characters_capacity_multiplier_check', sql`capacity_multiplier > 0`),
    check('characters_exhaustion_check', sql`exhaustion >= 0 AND exhaustion <= 6`),
    check('characters_max_hp_check', sql`max_hp >= 1`),
    check('characters_level_check', sql`level >= 1 AND level <= 20`),
    index('idx_characters_party').on(t.partyId),
    index('idx_characters_owner').on(t.ownerId),
  ],
);

// ---------- Multiclassage: one row per class line (SRD 5.1) ----------
// The flat characters columns (character_class, level, subclass…) stay as a
// denormalized view of the STARTING class (position 0) + total level = SUM.
export const characterClasses = sqliteTable(
  'character_classes',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    characterId: integer('character_id')
      .notNull()
      .references(() => characters.id, { onDelete: 'cascade' }),
    /** French class name (DND_CLASSES). */
    classKey: text('class_key').notNull(),
    /** Levels in THIS class — the character's total level is the SUM. */
    level: integer('level').notNull().default(1),
    /** Subclass taken in this class (CLASS_SUBCLASSES key). */
    subclassKey: text('subclass_key'),
    /** Hit dice of this class already spent. */
    hitDiceUsed: integer('hit_dice_used').notNull().default(0),
    /** Fighting style taken through this class (Guerrier 1, Paladin 2, Rôdeur 2). */
    fightingStyle: text('fighting_style'),
    /** 0 = starting class (max-HD first level, full proficiencies). */
    position: integer('position').notNull().default(0),
  },
  (t) => [
    // Pas d'index séparé sur character_id : l'unique (character_id, class_key)
    // couvre déjà le préfixe gauche (idx redondant retiré 2026-09).
    unique('character_classes_character_class_unique').on(t.characterId, t.classKey),
    check('character_classes_level_check', sql`level >= 1 AND level <= 20`),
  ],
);

export const items = sqliteTable(
  'items',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    source: text('source').notNull().default('srd'),
    partyId: integer('party_id').references(() => parties.id, { onDelete: 'cascade' }), // NULL = global/SRD
    createdBy: integer('created_by').references(() => users.id, { onDelete: 'set null' }), // author of a custom item (players can author too)
    category: text('category').notNull(),
    srdIndex: text('srd_index'), // original SRD index for dedup
    name: text('name').notNull(),
    nameFr: text('name_fr'),
    rarity: text('rarity').notNull().default('none'),
    weightKg: real('weight_kg'), // KILOGRAMS; NULL if unknown
    costQty: integer('cost_qty'),
    costUnit: text('cost_unit'),
    description: text('description'),
    descriptionEn: text('description_en'),
    baseWeapon: text('base_weapon'),
    baseArmor: text('base_armor'),
    armorFamily: text('armor_family'),
    magicBonus: integer('magic_bonus'),
    damageDice: text('damage_dice'),
    damageType: text('damage_type'),
    /** Template de dégâts à deux mains (armes polyvalentes custom). */
    twoHandedDice: text('two_handed_dice'),
    acBase: integer('ac_base'),
    strMin: integer('str_min'),
    stealthDisadvantage: integer('stealth_disadvantage').notNull().default(0),
    propertiesJson: text('properties_json').notNull().default('[]'),
    survivalTags: text('survival_tags').notNull().default('[]'),
    aliases: text('aliases'),
    imagePath: text('image_path'),
    // Internal path to the attached illustration (data/images/items/<id>.jpg)
    // — never exposed in payloads, only the derived hasImage boolean is.
    imageUrl: text('image_url'),
    // Annotation d'exemplaire : copie dérivée de l'objet de base (dessin/notes
    // aplatis dans SON image). SET NULL si la base disparaît — l'exemplaire
    // annoté vit sa vie. Toujours NULL sur les objets de catalogue. Posé AUSSI
    // par l'imprégnation d'artificier (l'objet imprégné dérive de l'objet
    // ordinaire — même exclusion du catalogue, voir infusionId).
    derivedFromItemId: integer('derived_from_item_id').references((): AnySQLiteColumn => items.id, {
      onDelete: 'set null',
    }),
    // Imprégnation d'artificier : cet objet est la version MAGIQUE d'un objet
    // ordinaire imprégné (artificerInfusions.ts, id « artificier-imp-… ») —
    // nom « +N » et magic_bonus posés à l'imprégnation. NULL = objet courant.
    infusionId: text('infusion_id'),
    // L'artificier qui a posé l'imprégnation (bonus +2 au niveau 10 d'artificier,
    // fin de l'imprégnation à sa mort). SET NULL s'il est supprimé.
    infusedBy: integer('infused_by').references((): AnySQLiteColumn => characters.id, {
      onDelete: 'set null',
    }),
  },
  (t) => [
    check('items_source_check', sql`source IN ('srd','custom')`),
    unique('items_srd_index_unique').on(t.srdIndex),
    index('idx_items_category').on(t.category),
    index('idx_items_party').on(t.partyId),
    index('idx_items_name').on(t.name),
  ],
);

export const storageLocations = sqliteTable(
  'storage_locations',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    characterId: integer('character_id')
      .notNull()
      .references(() => characters.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    type: text('type').notNull().default('carried'),
    strength: integer('strength').default(10), // for mounts: their Strength score
    multiplier: real('multiplier').notNull().default(1.0), // Beast of Burden = 2, cart = 5
    capacityKg: real('capacity_kg'), // fixed capacity for containers (Bag of Holding = 227)
    ownWeightKg: real('own_weight_kg').notNull().default(0),
    itemId: integer('item_id').references(() => items.id, { onDelete: 'set null' }),
    sortOrder: integer('sort_order').notNull().default(0),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (t) => [
    index('idx_storage_locations_character').on(t.characterId),
    check('storage_locations_type_check', sql`type IN ('carried','mount','container')`),
  ],
);

export const inventory = sqliteTable(
  'inventory',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    characterId: integer('character_id')
      .notNull()
      .references(() => characters.id, { onDelete: 'cascade' }),
    itemId: integer('item_id')
      .notNull()
      .references(() => items.id, { onDelete: 'cascade' }),
    quantity: integer('quantity').notNull().default(1),
    equipped: integer('equipped').notNull().default(0),
    notes: text('notes'),
    storageLocationId: integer('storage_location_id').references(() => storageLocations.id, {
      onDelete: 'set null',
    }),
    addedAt: text('added_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (t) => [
    unique('inventory_character_item_location_unique').on(
      t.characterId,
      t.itemId,
      t.storageLocationId,
    ),
    index('idx_inventory_character').on(t.characterId),
    index('idx_inventory_location').on(t.storageLocationId),
    check('inventory_quantity_check', sql`quantity >= 0`),
  ],
);

export const transactions = sqliteTable(
  'transactions',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    partyId: integer('party_id')
      .notNull()
      .references(() => parties.id, { onDelete: 'cascade' }),
    characterId: integer('character_id').references(() => characters.id, { onDelete: 'set null' }),
    itemId: integer('item_id').references(() => items.id, { onDelete: 'set null' }),
    itemName: text('item_name').notNull(), // snapshot in case item is deleted
    deltaQty: integer('delta_qty').notNull(),
    reason: text('reason').notNull().default('adjust'),
    actorUserId: integer('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
    at: text('at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (t) => [index('idx_transactions_party').on(t.partyId)],
);

export const npcs = sqliteTable(
  'npcs',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    partyId: integer('party_id')
      .notNull()
      .references(() => parties.id, { onDelete: 'cascade' }),
    createdBy: integer('created_by')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    role: text('role'),
    location: text('location'),
    faction: text('faction'),
    disposition: text('disposition').notNull().default('neutral'),
    status: text('status').notNull().default('alive'),
    description: text('description'),
    secret: text('secret'),
    isShared: integer('is_shared').notNull().default(1),
    // Partagé + 1 : tout membre du groupe peut modifier le CONTENU (jamais
    // supprimer, jamais les drapeaux de partage — ils restent au créateur/MD)
    allowMemberEdit: integer('allow_member_edit').notNull().default(0),
    sortOrder: integer('sort_order').notNull().default(0),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (t) => [
    index('idx_npcs_party').on(t.partyId),
    index('idx_npcs_shared').on(t.partyId, t.isShared),
  ],
);

// ---------- SRD Spell catalog (reference data, seeded) ----------

export const spells = sqliteTable(
  'spells',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    srdIndex: text('srd_index').notNull().unique('spells_srd_index_unique'),
    name: text('name').notNull(),
    nameFr: text('name_fr'),
    level: integer('level').notNull(),
    school: text('school').notNull(),
    castingTime: text('casting_time'),
    rangeText: text('range_text'),
    components: text('components').notNull().default('[]'),
    material: text('material'),
    duration: text('duration'),
    concentration: integer('concentration').notNull().default(0),
    ritual: integer('ritual').notNull().default(0),
    description: text('description'),
    descriptionFr: text('description_fr'),
    higherLevel: text('higher_level'),
    higherLevelFr: text('higher_level_fr'),
    attackType: text('attack_type'),
    damageJson: text('damage_json'),
    dcJson: text('dc_json'),
    classesJson: text('classes_json').notNull().default('[]'),
    sortOrder: integer('sort_order').default(0),
    // Socle contenus personnalisés (PR3 sorts) : un sort custom vit dans son
    // groupe (motif items/monstres) ; `source` est validée en route (le SQL
    // généré par drizzle-kit ne porte pas de CHECK — voir 0041).
    source: text('source').notNull().default('srd'),
    partyId: integer('party_id').references(() => parties.id, { onDelete: 'cascade' }),
    createdBy: integer('created_by').references(() => users.id, { onDelete: 'set null' }),
  },
  (t) => [
    index('idx_spells_level').on(t.level),
    index('idx_spells_name').on(t.name),
    index('idx_spells_name_fr').on(t.nameFr),
    index('idx_spells_party').on(t.partyId),
  ],
);

// ---------- Character ↔ Spell (known/prepared spells) ----------

export const characterSpells = sqliteTable(
  'character_spells',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    characterId: integer('character_id')
      .notNull()
      .references(() => characters.id, { onDelete: 'cascade' }),
    spellId: integer('spell_id')
      .notNull()
      .references(() => spells.id, { onDelete: 'cascade' }),
    prepared: integer('prepared').notNull().default(0),
    /** Which class's list this spell was taken from (multiclassing SRD). */
    classSource: text('class_source'),
    /** Provenance du sort : null/'normal' = appris normalement ;
     *  'invocation' = accordé par une manifestation occulte (à volonté /
     *  rituel du Livre des Ombres — badge dédié, lancer sans emplacement). */
    source: text('source'),
    sortOrder: integer('sort_order').notNull().default(0),
    addedAt: text('added_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (t) => [
    // Pas d'index séparé sur character_id : l'unique (character_id, spell_id)
    // couvre déjà le préfixe gauche (idx redondant retiré 2026-09).
    unique('character_spells_character_spell_unique').on(t.characterId, t.spellId),
    index('idx_character_spells_spell').on(t.spellId),
  ],
);

// ---------- Character features (free-form traits, class/racial/background/feat) ----------

export const characterFeatures = sqliteTable(
  'character_features',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    characterId: integer('character_id')
      .notNull()
      .references(() => characters.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    category: text('category').notNull().default('custom'),
    description: text('description'), // template text with {{variables}}
    counterMax: integer('counter_max'), // null/0 = no counter; positive = max charges
    counterCurrent: integer('counter_current'),
    sortOrder: integer('sort_order').notNull().default(0),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
    // Link to the SRD feature catalog (classFeatures.ts) — powers rest resets
    catalogId: text('catalog_id'),
    // Manual rest recharge for non-catalog traits: 'short' | 'long' | NULL
    resetType: text('reset_type'),
    // Ressource partagée : rattachement MANUEL d'une utilisation à la ligne de
    // trait dont le compteur lui sert de réserve (elle perd alors son propre
    // compteur). Les utilisations du catalogue tirent leur lien de
    // ClassFeatureDef.pool et restent à NULL ici.
    poolOwnerId: integer('pool_owner_id').references((): AnySQLiteColumn => characterFeatures.id, {
      onDelete: 'set null',
    }),
    // Imprégnation SANS cible d'inventaire (Réplique d'objet magique, Serviteur
    // homoncule, Bottes du sentier sinueux) : le nom de l'objet qu'elle CRÉE,
    // saisi par le joueur. Non NULL = l'imprégnation est posée : elle prend une
    // place dans le plafond d'objets imprégnés (routes/infusions.ts).
    infusedObject: text('infused_object'),
  },
  (t) => [index('idx_character_features_char').on(t.characterId)],
);

// ---------- Effets de sort actifs sur la fiche (v1 : CA) ----------

// Posé au lancement d'un sort à effet (v1 : CA sur soi ; v2 : ciblage d'un
// AUTRE personnage du groupe ou d'une cible « Autre » à nom libre). Une ligne
// par effet POSÉ ; `active = 0` conserve l'historique (levée manuelle ou
// rupture de concentration).
//
// v2 ciblage : `character_id` = le PORTEUR de l'effet (la CA se calcule sur
// lui) ; `caster_character_id` = le LANCEUR (qui concentre — la rupture se
// juge sur LUI). Pour « Autre » (pas de fiche) : `character_id` = le lanceur
// (la ligne vit sur sa fiche pour ses chips) + `target_label` rempli — un
// effet étiqueté ne touche JAMAIS la CA du porteur de ligne
// (`activeAcEffectsOf` filtre `target_label IS NULL`). Contrat : effet fiche
// (target_label NULL) XOR effet « Autre » (target_label rempli).
export const characterSpellEffects = sqliteTable(
  'character_spell_effects',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    characterId: integer('character_id')
      .notNull()
      .references(() => characters.id, { onDelete: 'cascade' }),
    // Le lanceur (NULL = posé à la main par un MD sans lanceur identifié ;
    // les lignes v1 ont été backfillées caster = character_id).
    casterCharacterId: integer('caster_character_id').references(() => characters.id, {
      onDelete: 'cascade',
    }),
    spellId: integer('spell_id')
      .notNull()
      .references(() => spells.id, { onDelete: 'cascade' }),
    /** 'ac_bonus' | 'ac_floor' | 'ac_set_formula' — extensible (v2 : saves, speed…). */
    effectKind: text('effect_kind').notNull(),
    /** Pour ac_bonus : ±N ; ac_floor : 16 ; ac_set_formula : 13 (base, +DEX au calcul). */
    acValue: integer('ac_value').notNull(),
    /** Concentration-dépendant ? (levée auto quand la concentration du LANCEUR tombe) */
    tiedToConcentration: integer('tied_to_concentration').notNull().default(1),
    /** v2 « Autre » : nom libre de la cible sans fiche (ex. « Gobelin »), ≤ 60 chars. */
    targetLabel: text('target_label'),
    /**
     * Effet éphémère (Bouclier : réaction, « jusqu'au début de ton prochain
     * tour ») : désactivé automatiquement quand le tour du LANCEUR se termine
     * (advanceTurnTx) — pas de levée manuelle à retenir.
     */
    expiresOnTurnEnd: integer('expires_on_turn_end').notNull().default(0),
    active: integer('active').notNull().default(1),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (t) => [
    index('idx_spell_effects_character').on(t.characterId),
    index('idx_spell_effects_active').on(t.characterId, t.active),
    index('idx_spell_effects_caster').on(t.casterCharacterId),
  ],
);

// ---------- Character notes (free-form with simple formatting) ----------

/**
 * Colonnes communes aux deux blocs-notes (fiche personnage & carnet MD).
 * Data pure, aucune logique : une fabrique (pas un objet partagé) car drizzle
 * écrit uniqueName dans la config du builder au build de chaque table ;
 * des builders neufs par table garantissent le SQL strictement identique.
 */
const noteColumns = () => ({
  title: text('title').notNull(),
  content: text('content'), // Markdown-like plain text
  sortOrder: integer('sort_order').notNull().default(0),
  updatedAt: text('updated_at')
    .notNull()
    .default(sql`(datetime('now'))`),
  createdAt: text('created_at')
    .notNull()
    .default(sql`(datetime('now'))`),
});

export const characterNotes = sqliteTable(
  'character_notes',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    characterId: integer('character_id')
      .notNull()
      .references(() => characters.id, { onDelete: 'cascade' }),
    ...noteColumns(),
  },
  (t) => [index('idx_character_notes_char').on(t.characterId)],
);

// ---------- Correspondance secrète MD ↔ joueur (fil par personnage) ----------

export const characterMessages = sqliteTable(
  'character_messages',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    characterId: integer('character_id')
      .notNull()
      .references(() => characters.id, { onDelete: 'cascade' }),
    partyId: integer('party_id')
      .notNull()
      .references(() => parties.id, { onDelete: 'cascade' }),
    senderUserId: integer('sender_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    body: text('body').notNull(),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
    // Lu par le destinataire (le propriétaire pour un message du MD, un MD
    // pour un message du joueur) — null = non lu. Pas d'édition ni de
    // suppression : le fil est un journal.
    readAt: text('read_at'),
  },
  (t) => [index('idx_character_messages_char').on(t.characterId, t.createdAt)],
);

// ---------- SRD Monster catalog (reference data, seeded from 5e-drs.fr) ----------

export const monsters = sqliteTable(
  'monsters',
  {
    slug: text('slug').primaryKey(),
    nameFr: text('name_fr').notNull(),
    /** Overlay anglais (nom + bloc de stat texte) — voir data/monsters-en.json. */
    overlayEn: text('overlay_en'),
    /** Recherche normalisée PRÉCALCULÉE (nom FR + type + overlay EN concaténés,
     *  sans diacritiques) — la recherche LIKE évite les appels UDF normalize()
     *  par ligne. Remplie au backfill de boot (idempotent, voir db/backfill.ts). */
    searchText: text('search_text'),
    /** Nom FR normalisé seul — permet de classer les monstres dont le NOM
     *  porte le motif AVANT ceux qui ne le portent que dans leur type ou le
     *  bloc EN (« mage » ⊂ « damage », « mort » ⊂ « Mort-vivant »). */
    nameSearch: text('name_search'),
    type: text('type'),
    subtype: text('subtype'),
    size: text('size'),
    alignment: text('alignment'),
    armorClass: integer('armor_class'),
    armorDesc: text('armor_desc'),
    hitPoints: integer('hit_points'),
    hitDice: text('hit_dice'),
    speedJson: text('speed_json'),
    abilitiesJson: text('abilities_json'),
    savingThrowsJson: text('saving_throws_json'),
    skillsJson: text('skills_json'),
    languagesJson: text('languages_json'),
    challengeRating: real('challenge_rating'),
    xp: integer('xp'),
    senses: text('senses'),
    telepathy: integer('telepathy'),
    damageVulnerabilitiesJson: text('damage_vulnerabilities_json'),
    damageResistancesJson: text('damage_resistances_json'),
    damageImmunitiesJson: text('damage_immunities_json'),
    conditionImmunitiesJson: text('condition_immunities_json'),
    traitsJson: text('traits_json'),
    actionsJson: text('actions_json'),
    legendaryActionsJson: text('legendary_actions_json'),
    /** Nombre d'actions légendaires utilisables par tour (« 3 par tour » du
     *  bloc SRD) — null = non renseigné. */
    legendaryActionsPerTurn: integer('legendary_actions_per_turn'),
    /** Actions d'antre (lair actions) — entrées {name, desc} comme les autres
     *  sections du bloc de stats. */
    lairActionsJson: text('lair_actions_json'),
    /** Provenance éditoriale du seed (« Livre des monstres », « AideDD », …)
     *  — NE PAS confondre avec `origin` (srd vs custom de la table). */
    source: text('source'),
    // ----- monstres personnalisés (PR2) — `origin` car `source` est pris -----
    /** 'srd' = catalogue seedé ; 'custom' = créé par le MD du groupe. */
    origin: text('origin').notNull().default('srd'),
    /** Groupe propriétaire du custom (NULL = SRD/global). */
    partyId: integer('party_id').references(() => parties.id, { onDelete: 'cascade' }),
    /** Auteur du custom (MD — tracé). */
    createdBy: integer('created_by').references(() => users.id, { onDelete: 'set null' }),
  },
  (t) => [
    index('idx_monsters_name_fr').on(t.nameFr),
    index('idx_monsters_type').on(t.type),
    index('idx_monsters_cr').on(t.challengeRating),
    index('idx_monsters_party').on(t.partyId),
  ],
);

// ---------- Combat encounters (initiative tracker, party-scoped) ----------

export const encounters = sqliteTable(
  'encounters',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    partyId: integer('party_id')
      .notNull()
      .references(() => parties.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    round: integer('round').notNull().default(0), // 0 = setup, >=1 = in combat
    turnIndex: integer('turn_index').notNull().default(0),
    // Le combattant qui tient le tour (NULL = rang seul, ligne héritée) :
    // turn_index est une POSITION dans un ordre qui bouge à chaque écriture
    // (vaincus en fin de liste, initiative corrigée, départ, renfort) — le
    // rang seul glissait au suivant dès qu'un monstre placé avant le courant
    // tombait. Règle et ressource : routes/lib/turn.ts (settleTurn).
    turnCombatantId: integer('turn_combatant_id'),
    status: text('status').notNull().default('setup'),
    // Issue du combat, renseignée par le MD à la clôture (NULL = non précisée).
    // L'échelle vit dans @table-sync/shared (COMBAT_OUTCOMES) ; les valeurs du
    // CHECK sont réécrites en dur, comme pour status.
    outcome: text('outcome'),
    // Quand le combat s'est clos — posé UNE FOIS à la clôture, jamais par une
    // retouche d'issue (l'écran de table distingue « vient de finir » d'une
    // correction a posteriori) ; NULL tant que le combat n'est pas terminé.
    endedAt: text('ended_at'),
    // #169 — undo du dernier advance : position + conditions d'avant tour
    // (historique à cran unique, écrasé à chaque advance, NULL après un prev)
    turnSnapshot: text('turn_snapshot'),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (t) => [
    index('idx_encounters_party').on(t.partyId),
    check('encounters_status_check', sql`status IN ('setup','active','ended')`),
    check(
      'encounters_outcome_check',
      sql`outcome IS NULL OR outcome IN ('epic_win','win','stop','flee','loss','terrible_loss')`,
    ),
  ],
);

export const combatants = sqliteTable(
  'combatants',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    encounterId: integer('encounter_id')
      .notNull()
      .references(() => encounters.id, { onDelete: 'cascade' }),
    type: text('type').notNull(),
    characterId: integer('character_id').references(() => characters.id, { onDelete: 'cascade' }),
    monsterSlug: text('monster_slug'), // NULL = participant sans bloc de stats (nom/CA/PV à la main)
    // Camp explicite ('ally'|'enemy') — NULL = dérivé du type (PJ allié,
    // monstre ennemi). Pas de CHECK : drizzle-kit n'en émet pas sur ADD
    // COLUMN (voir 0041), la valeur se valide dans les routes.
    side: text('side'),
    name: text('name').notNull(),
    count: integer('count').notNull().default(1),
    groupId: integer('group_id'), // shared by grouped monsters (same initiative)
    initiative: integer('initiative'), // NULL = not yet rolled
    initiativeBonus: integer('initiative_bonus').notNull().default(0), // dex mod cached at add time
    armorClass: integer('armor_class').notNull().default(10),
    hitPoints: integer('hit_points').notNull().default(1),
    maxHitPoints: integer('max_hit_points').notNull().default(1),
    conditions: text('conditions').notNull().default('[]'), // JSON: [{name,duration}]
    sortOrder: integer('sort_order').notNull().default(0),
    defeated: integer('defeated').notNull().default(0),
    cardColor: text('card_color'), // hex color for card background, NULL = default
    // GM mask: 1 = players see the placeholder name instead of the real one
    nameHidden: integer('name_hidden').notNull().default(0),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (t) => [
    index('idx_combatants_encounter').on(t.encounterId),
    index('idx_combatants_character').on(t.characterId),
    check('combatants_type_check', sql`type IN ('player','monster')`),
  ],
);

// ---------- Carnet du MD (journal de campagne — privé au MD, party-scoped) ----------

/** L'horloge de campagne : une ligne par groupe, créée au premier accès.
 *  `weather`/`note` = météo et journal du jour COURANT ; figés dans
 *  campaign_days quand l'horloge avance. */
export const campaignState = sqliteTable(
  'campaign_state',
  {
    partyId: integer('party_id')
      .primaryKey()
      .references(() => parties.id, { onDelete: 'cascade' }),
    day: integer('day').notNull().default(1),
    season: text('season').notNull().default('spring'),
    weather: text('weather'),
    note: text('note'),
    updatedAt: text('updated_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (_t) => [
    check('campaign_state_season_check', sql`season IN ('spring','summer','autumn','winter')`),
  ],
);

/** Jours passés : une ligne par jour archivé (upsert à chaque avance de
 *  l'horloge) — n'entre au registre que si le jour porte météo OU note.
 *  `note` = journal privé du MD ; `table_note` = journal de table PARTAGÉ
 *  (calendrier #159 — éditable par tout membre du groupe). */
export const campaignDays = sqliteTable(
  'campaign_days',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    partyId: integer('party_id')
      .notNull()
      .references(() => parties.id, { onDelete: 'cascade' }),
    day: integer('day').notNull(),
    weather: text('weather'),
    note: text('note'),
    tableNote: text('table_note'),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (t) => [unique('campaign_days_party_day_unique').on(t.partyId, t.day)],
);

/** Notes privées par personnage et par jour (calendrier partagé #159) —
 *  chacune sa note, invisible des autres joueurs (owner-or-GM à la lecture). */
export const campaignDayNotes = sqliteTable(
  'campaign_day_notes',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    partyId: integer('party_id')
      .notNull()
      .references(() => parties.id, { onDelete: 'cascade' }),
    characterId: integer('character_id')
      .notNull()
      .references(() => characters.id, { onDelete: 'cascade' }),
    day: integer('day').notNull(),
    note: text('note').notNull(),
    updatedAt: text('updated_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (t) => [
    unique('campaign_day_notes_party_character_day_unique').on(t.partyId, t.characterId, t.day),
  ],
);

/** Échéances nommées — la cible est un jour absolu, l'affichage « J−N » est dérivé. */
export const campaignCountdowns = sqliteTable(
  'campaign_countdowns',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    partyId: integer('party_id')
      .notNull()
      .references(() => parties.id, { onDelete: 'cascade' }),
    label: text('label').notNull(),
    targetDay: integer('target_day').notNull(),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (t) => [index('idx_campaign_countdowns_party').on(t.partyId)],
);

/** Notes du carnet — la grammaire des notes de fiche, au niveau du groupe. */
export const dmNotes = sqliteTable(
  'dm_notes',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    partyId: integer('party_id')
      .notNull()
      .references(() => parties.id, { onDelete: 'cascade' }),
    ...noteColumns(),
  },
  (t) => [index('idx_dm_notes_party').on(t.partyId)],
);

/** Quêtes du carnet — registre à cycle de vie (préparation → en cours → terminée/échouée). */
export const dmQuests = sqliteTable(
  'dm_quests',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    partyId: integer('party_id')
      .notNull()
      .references(() => parties.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    body: text('body'),
    status: text('status').notNull().default('preparation'),
    sortOrder: integer('sort_order').notNull().default(0),
    updatedAt: text('updated_at')
      .notNull()
      .default(sql`(datetime('now'))`),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (t) => [
    index('idx_dm_quests_party').on(t.partyId),
    check('dm_quests_status_check', sql`status IN ('preparation','active','done','failed')`),
  ],
);

// ---------- GM Assistant integration (group ↔ campaign link + chronicle cache) ----------
// Our writes over there are exactly two: the one-time init (campaign + player
// characters created FROM the group) and the GM-triggered character resync
// (upsert batch; deletion only ever explicit). Sessions and recaps are cached
// locally so players never hit the GMA API and a GMA outage degrades to a
// stale-but-readable chronicle.

/** A user's GM Assistant API key — server-side only, encrypted at rest. */
export const userGmaLinks = sqliteTable('user_gma_links', {
  userId: integer('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  // AES-256-GCM blob: v1:<iv b64>:<tag b64>:<ciphertext b64>
  apiKeyEnc: text('api_key_enc').notNull(),
  gmaAccountId: text('gma_account_id'),
  gmaEmail: text('gma_email'), // masked when served — never the raw key
  // 'read' | 'full_access' | NULL = unknown until the first write attempt
  scope: text('scope'),
  validatedAt: text('validated_at')
    .notNull()
    .default(sql`(datetime('now'))`),
});

/** 1:1 link between a party and a GM Assistant campaign. */
export const partyGmaLinks = sqliteTable(
  'party_gma_links',
  {
    partyId: integer('party_id')
      .primaryKey()
      .references(() => parties.id, { onDelete: 'cascade' }),
    gmaCampaignId: text('gma_campaign_id').notNull().unique('party_gma_links_campaign_unique'),
    campaignTitle: text('campaign_title').notNull(), // display cache
    linkedByUserId: integer('linked_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    // Party-wide sessions-list freshness marker (lives here, not on the rows:
    // an empty campaign has no rows to carry a timestamp).
    sessionsFetchedAt: text('sessions_fetched_at'),
    // Same idea for the entities cache (« PNJ repérés »).
    entitiesFetchedAt: text('entities_fetched_at'),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
    updatedAt: text('updated_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (t) => [index('idx_party_gma_links_campaign').on(t.gmaCampaignId)],
);

/** Cache of the linked campaign's sessions — the chronicle's table of contents. */
export const gmaSessions = sqliteTable(
  'gma_sessions',
  {
    partyId: integer('party_id')
      .notNull()
      .references(() => parties.id, { onDelete: 'cascade' }),
    sessionId: text('session_id').notNull(),
    title: text('title').notNull(),
    playedAt: text('played_at'), // YYYY-MM-DD or null
    sortOrder: integer('sort_order').notNull().default(0),
    // Per-session content freshness marker — recaps AND memorable moments
    // (fetched together). null = content never fetched.
    recapsFetchedAt: text('recaps_fetched_at'),
    // When this session's NPC list was fetched for « Vu en séance » (once per
    // session — new sessions get their appearances on the next entities sync).
    npcsFetchedAt: text('npcs_fetched_at'),
  },
  (t) => [primaryKey({ columns: [t.partyId, t.sessionId] })],
);

/** Cache of one session's recaps (every style; `default` served first). */
export const gmaRecaps = sqliteTable(
  'gma_recaps',
  {
    partyId: integer('party_id')
      .notNull()
      .references(() => parties.id, { onDelete: 'cascade' }),
    sessionId: text('session_id').notNull(),
    style: text('style').notNull(),
    text: text('text').notNull(),
    updatedAt: text('updated_at'), // GMA-side timestamp, display only
  },
  (t) => [primaryKey({ columns: [t.partyId, t.sessionId, t.style] })],
);

/** Cache of one session's memorable moments (fetched with the recaps). */
export const gmaMoments = sqliteTable(
  'gma_moments',
  {
    partyId: integer('party_id')
      .notNull()
      .references(() => parties.id, { onDelete: 'cascade' }),
    sessionId: text('session_id').notNull(),
    momentId: text('moment_id').notNull(),
    isQuote: integer('is_quote').notNull().default(0),
    type: text('type'),
    description: text('description').notNull(),
    speaker: text('speaker'),
    context: text('context'),
    sortOrder: integer('sort_order').notNull().default(0),
  },
  (t) => [
    primaryKey({ columns: [t.partyId, t.sessionId, t.momentId] }),
    index('idx_gma_moments_session').on(t.partyId, t.sessionId),
  ],
);

/**
 * Cache of the linked campaign's entities — the NPCs GM Assistant catalogues
 * as it analyses sessions (the « PNJ repérés » rail). Read-only upstream: we
 * never write entities on GMA (the integration's red line holds).
 */
export const gmaEntities = sqliteTable(
  'gma_entities',
  {
    partyId: integer('party_id')
      .notNull()
      .references(() => parties.id, { onDelete: 'cascade' }),
    entityId: text('entity_id').notNull(),
    name: text('name').notNull(),
    description: text('description'),
    // Open enum upstream ('npc' | 'location' | …) — the rail serves NPCs,
    // other types stay cached but filtered at read time.
    type: text('type'),
    sortOrder: integer('sort_order').notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.partyId, t.entityId] })],
);

/** Which sessions an entity appeared in — feeds « Vu en séance ». */
export const gmaEntitySessions = sqliteTable(
  'gma_entity_sessions',
  {
    partyId: integer('party_id')
      .notNull()
      .references(() => parties.id, { onDelete: 'cascade' }),
    entityId: text('entity_id').notNull(),
    sessionId: text('session_id').notNull(),
  },
  (t) => [primaryKey({ columns: [t.partyId, t.entityId, t.sessionId] })],
);

// ---------- Push notifications (Web Push / VAPID) ----------

/**
 * One Web Push subscription per browser/appareil. The push service's endpoint
 * URL is the natural key — re-subscribing from the same browser upserts its
 * keys (they rotate). `locale` freezes the user's language at subscribe time
 * so server-initiated payloads can localize title/body without a request.
 */
export const pushSubscriptions = sqliteTable(
  'push_subscriptions',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    endpoint: text('endpoint').notNull().unique('push_subscriptions_endpoint_unique'),
    p256dh: text('p256dh').notNull(),
    auth: text('auth').notNull(),
    locale: text('locale').notNull().default('fr'),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
    // NULL = never sent to; diagnostic marker only.
    lastUsedAt: text('last_used_at'),
  },
  (t) => [index('idx_push_subscriptions_user').on(t.userId)],
);

// ---------- Webhooks de table ----------

/**
 * Un webhook par destination que le MD d'un groupe veut prévenir : l'API lui
 * POSTe une enveloppe JSON signée à chaque événement de son `events` (le
 * combat, pour piloter dehors de l'app lumières, son, scènes —
 * docs/webhooks.md). `url` n'est acceptée que si son origine figure dans
 * WEBHOOK_ALLOWED_ORIGINS (politique serveur, webhooks/policy.ts). `secret`
 * reste en clair : la signature HMAC a besoin de la clef elle-même — il
 * n'est JAMAIS servi au GET (indice seul). Les compteurs de santé ne coupent
 * rien : un webhook en échec reste actif, le MD le met en pause lui-même.
 * Horodatages en ISO 8601 UTC (posés en JS) : le moteur compare les échéances.
 */
export const partyWebhooks = sqliteTable(
  'party_webhooks',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    partyId: integer('party_id')
      .notNull()
      .references(() => parties.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    url: text('url').notNull(),
    secret: text('secret').notNull(),
    // JSON : la liste des clés de COMBAT_WEBHOOK_EVENTS.
    events: text('events').notNull(),
    enabled: integer('enabled').notNull().default(1),
    createdBy: integer('created_by')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    consecutiveFailures: integer('consecutive_failures').notNull().default(0),
    // Code WebhookError du dernier échec, null tant que rien n'a échoué.
    lastError: text('last_error'),
    // Dernier statut HTTP reçu, quelle que soit l'issue.
    lastStatus: integer('last_status'),
    lastSuccessAt: text('last_success_at'),
    lastFailureAt: text('last_failure_at'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => [index('idx_party_webhooks_party').on(t.partyId)],
);

/**
 * La file des livraisons — une ligne par (webhook × événement). La pompe en
 * processus (webhooks/outbox.ts) prend les `pending` échues, les envoie et
 * les solde : `sent`, `failed` (définitif), `expired` (trop tard : un effet
 * joué en retard est un effet faux). `payload` garde les octets EXACTS
 * envoyés — la signature les couvre, une relance renvoie le même corps.
 * Journal borné : les 30 dernières lignes par webhook.
 */
export const webhookDeliveries = sqliteTable(
  'webhook_deliveries',
  {
    // UUID de livraison : l'identité idempotente vue du récepteur.
    id: text('id').primaryKey(),
    webhookId: integer('webhook_id')
      .notNull()
      .references(() => partyWebhooks.id, { onDelete: 'cascade' }),
    event: text('event').notNull(),
    payload: text('payload').notNull(),
    status: text('status').notNull().default('pending'),
    attempts: integer('attempts').notNull().default(0),
    // Null hors `pending`.
    nextAttemptAt: text('next_attempt_at'),
    createdAt: text('created_at').notNull(),
    finishedAt: text('finished_at'),
    responseStatus: integer('response_status'),
    latencyMs: integer('latency_ms'),
    error: text('error'),
    // Extrait du corps de la réponse (≤ 256 caractères) — diagnostic seul.
    responseExcerpt: text('response_excerpt'),
  },
  (t) => [
    check('webhook_deliveries_status_check', sql`status IN ('pending','sent','failed','expired')`),
    index('idx_webhook_deliveries_webhook').on(t.webhookId),
    index('idx_webhook_deliveries_due').on(t.status, t.nextAttemptAt),
  ],
);

// ---------- Emails transactionnels (réinitialisation de mot de passe) ----------

/**
 * Jetons de réinitialisation de mot de passe. Seul le SHA-256 hexadécimal du
 * jeton est stocké — le jeton brut ne vit que dans le lien e-mail. Un seul
 * jeton actif par utilisateur (les non-consommés sont supprimés à chaque
 * demande). `locale` fige la langue de l'e-mail au moment de la demande,
 * même principe que push_subscriptions.locale.
 */
export const passwordResetTokens = sqliteTable(
  'password_reset_tokens',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull().unique('password_reset_tokens_hash_unique'),
    locale: text('locale').notNull().default('fr'),
    expiresAt: text('expires_at').notNull(),
    // NULL = en attente ; renseigné à la consommation (usage unique).
    usedAt: text('used_at'),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (t) => [index('idx_password_reset_tokens_user').on(t.userId)],
);

/**
 * Jetons de vérification d'adresse e-mail — mêmes règles de stockage que les
 * jetons de reset (SHA-256 seulement, usage unique, un seul actif par
 * utilisateur, locale figée à la demande). TTL plus long (24 h) : la
 * vérification n'est pas une opération critique comme un changement de mot
 * de passe.
 */
export const emailVerificationTokens = sqliteTable(
  'email_verification_tokens',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull().unique('email_verification_tokens_hash_unique'),
    locale: text('locale').notNull().default('fr'),
    expiresAt: text('expires_at').notNull(),
    usedAt: text('used_at'),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (t) => [index('idx_email_verification_tokens_user').on(t.userId)],
);

/**
 * Jetons de rafraîchissement — un par appareil/session, SHA-256 uniquement
 * (le jeton brut ne vit que chez le client). Durée de vie 30 jours, glissante :
 * chaque /refresh consomme le jeton et en émet un neuf (rotation), repoussant
 * la fenêtre de 30 jours — un appareil actif ne se déconnecte jamais seul.
 * revokedAt = déconnexion explicite (logout) ou rotation ; réutiliser un
 * jeton révoqué tue toute la famille (DELETE des lignes de l'utilisateur).
 */
export const refreshTokens = sqliteTable(
  'refresh_tokens',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull().unique('refresh_tokens_hash_unique'),
    expiresAt: text('expires_at').notNull(),
    // NULL = actif ; renseigné à la consommation (rotation) ou à la révocation.
    revokedAt: text('revoked_at'),
    // Tracing de la chaîne de rotation (famille de jetons) — détection de
    // réutilisation : la ligne d'origine d'un /refresh réussi.
    rotatedFromId: integer('rotated_from_id'),
    userAgent: text('user_agent'),
    ipAddress: text('ip_address'),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (t) => [index('idx_refresh_tokens_user').on(t.userId)],
);

/** Mapping local character ↔ GMA player character (written by init + resync). */
export const gmaPcLinks = sqliteTable(
  'gma_pc_links',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    partyId: integer('party_id')
      .notNull()
      .references(() => parties.id, { onDelete: 'cascade' }),
    // SET NULL: a deleted local sheet leaves an ORPHAN link — surfaced in the
    // resync diff, deleted on GMA only via an explicit confirmed gesture.
    characterId: integer('character_id').references(() => characters.id, {
      onDelete: 'set null',
    }),
    gmaPcId: text('gma_pc_id').notNull().unique('gma_pc_links_pc_unique'),
    nameAtSync: text('name_at_sync').notNull(), // display name for orphan rows
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
    updatedAt: text('updated_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (t) => [
    unique('gma_pc_links_party_character_unique').on(t.partyId, t.characterId),
    index('idx_gma_pc_links_party').on(t.partyId),
  ],
);

/**
 * Mapping local NPC ↔ GMA entity (the « PNJ repérés » link). CASCADE on the
 * NPC — we never write entities upstream, so a deleted local NPC simply
 * returns to the rail as addable again; there is no orphan to manage (unlike
 * gma_pc_links). A GMA entity links to at most one NPC; an NPC may carry
 * several (réconciliation — GMA re-catalogues the same person per session,
 * every sighting joins the same registry row).
 */
export const gmaNpcLinks = sqliteTable(
  'gma_npc_links',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    partyId: integer('party_id')
      .notNull()
      .references(() => parties.id, { onDelete: 'cascade' }),
    npcId: integer('npc_id')
      .notNull()
      .references(() => npcs.id, { onDelete: 'cascade' }),
    gmaEntityId: text('gma_entity_id').notNull().unique('gma_npc_links_entity_unique'),
    linkedByUserId: integer('linked_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    // SHA-256 hex of GMA's description at the last content flow (import,
    // link-with-append, or pull) — powers the « GM Assistant a mis à jour sa
    // description » hint. NULL = linked without ever taking the text.
    descriptionHash: text('description_hash'),
    lastPullAt: text('last_pull_at'),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (t) => [
    // No party+npc unique: several entities reconcile onto the same NPC.
    index('idx_gma_npc_links_party').on(t.partyId),
  ],
);

/**
 * Entities the table discarded from the « PNJ repérés » rail (GMA keeps
 * reporting useless NPCs). Own table — NOT a flag on gma_entities — so a
 * discard survives every cache refresh (the entities cache is replace-all).
 * Nothing goes upstream: GMA keeps the entity, we just stop offering it.
 */
export const gmaEntityDiscards = sqliteTable(
  'gma_entity_discards',
  {
    partyId: integer('party_id')
      .notNull()
      .references(() => parties.id, { onDelete: 'cascade' }),
    entityId: text('entity_id').notNull(),
    discardedByUserId: integer('discarded_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (t) => [primaryKey({ columns: [t.partyId, t.entityId] })],
);
