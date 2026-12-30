/**
 * Validation TypeBox des corps de requête (phase 3 qualité backend).
 *
 * Choix d'infrastructure : schémas TypeBox « purs » SANS
 * @fastify/type-provider-typebox. Le provider n'apporte que l'inférence de
 * types des handlers — les generics manuels FastifyRequest<{ Body: … }>
 * existants restent la source de typage, et la validation runtime passe
 * par l'ajv que Fastify 5 embarque déjà (les schémas TypeBox sont du JSON
 * Schema standard). Une dépendance de moins, zéro registrar
 * (withTypeProvider) à propager.
 *
 * ALIGNEMENT SUR LE COMPORTEMENT RUNTIME (les tests api-tests sont la
 * spec — aucun changement visible après conversion) :
 *  - Les schémas n'expriment que la STRUCTURE (champs requis, types
 *    grossiers) ; les règles de VALEUR (longueurs min, formats e-mail,
 *    énumérations qui retombent en silence sur un défaut) restent dans
 *    les handlers : leurs messages apiMsg exacts sont déjà épinglés par
 *    les tests, les reproduire dans ajv ferait diverger des cas limites
 *    (champ vide '' vs absent, encumbranceMode invalide → repli 'variant'
 *    sans erreur à la création, etc.).
 *  - ajv de Fastify coerce les scalaires (5 → '5') comme les handlers le
 *    faisaient via String(...) : ces entrées continuent de passer.
 *  - Les champs à vérification typeof stricte (playersCreateItems) sont
 *    déclarés Type.Unknown() : la validation de type resterait dans la
 *    route, message métier à l'appui.
 *  - Les chaînes annulables passent par NullableString() — un `type`
 *    multiple, JAMAIS un Type.Union (voir son commentaire) : l'union
 *    tournait le `null` d'effacement en chaîne vide.
 *  - NoBody (Type.Unknown) : routes en écriture SANS corps (logout,
 *    refresh, open, resend, DELETE) — Fastify valide AUSSI les corps
 *    absents contre un schéma objet (« must be object »), un
 *    Type.Object({}) casserait tous les appels sans body du client web
 *    (vérifié par sonde, 2026-11-09).
 *
 * Les 400 issus de ces schémas ne voient JAMAIS les messages techniques
 * ajv EN : le setErrorHandler de server.ts les traduit via
 * validationMessage() ci-dessous — même statut, même { error: apiMsg }
 * que les checks manuels qu'ils doublonnent.
 */
import { Type } from '@sinclair/typebox';
import type { TUnsafe } from '@sinclair/typebox';

// ---------- Schémas : auth ----------

/** Route en écriture sans corps — permissif à dessein (voir l'en-tête). */
export const NoBody = Type.Unknown();

/**
 * Une chaîne, ou `null` pour effacer — un `type` multiple, PAS
 * `Type.Union([Type.String(), Type.Null()])` : l'union émet un `anyOf`, et
 * l'ajv de Fastify (coercion) accepte un `null` par sa PREMIÈRE branche, en
 * chaîne vide. Mesuré (sonde du 2026-12-15) : « effacer la prose » d'un
 * objet écrivait '' en base, et le `classSource: null` de l'apprentissage
 * d'un sort se voyait refuser. Le `type` multiple laisse le `null` intact,
 * coercit les autres scalaires en chaîne (comme les handlers le faisaient
 * via String()) et rejette les objets.
 */
const NullableString = (): TUnsafe<string | null> =>
  Type.Unsafe<string | null>({ type: ['string', 'null'] });

/** Le camp d'un combattant ('ally' | 'enemy') — énumération fermée, rejetée par l'ajv si hors valeurs. */
const CombatantSideSchema = Type.Union([Type.Literal('ally'), Type.Literal('enemy')]);

/** POST /api/auth/login — AuthBody (username + password requis). */
export const LoginBody = Type.Object({
  username: Type.String(),
  password: Type.String(),
});

/** POST /api/auth/register — les 4 champs sont requis (check manuel combiné). */
export const RegisterBody = Type.Object({
  username: Type.String(),
  password: Type.String(),
  displayName: Type.String(),
  email: Type.String(),
});

/** POST /api/auth/forgot-password — locale optionnelle, préservée telle quelle. */
export const ForgotPasswordBody = Type.Object({
  email: Type.String(),
  locale: Type.Optional(Type.String()),
});

/** POST /api/auth/reset-password. */
export const ResetPasswordBody = Type.Object({
  token: Type.String(),
  newPassword: Type.String(),
});

/** POST /api/auth/verify-email. */
export const VerifyEmailBody = Type.Object({ token: Type.String() });

/** POST /api/auth/password. */
export const ChangePasswordBody = Type.Object({
  currentPassword: Type.String(),
  newPassword: Type.String(),
});

/**
 * PATCH /api/auth/me — UpdateProfilePayload de @table-sync/shared. Tout est
 * optionnel (« aucun champ à mettre à jour » reste un 400 de la route) ;
 * les valeurs valides mais étranges (displayName numérique coercé,
 * tutorialSeenAt en epoch ms) passaient via String()/new Date() avant —
 * le schéma les laisse passer, seuls les objets non coercibles
 * deviennent des 400 métier.
 */
export const UpdateProfileBody = Type.Object({
  displayName: Type.Optional(Type.String()),
  email: Type.Optional(NullableString()),
  // Attention : TOUT type ici subit la coercion ajv (null → '' pour une
  // chaîne) et `tutorialSeenAt: null` (réarmement du tutoriel) doit
  // atteindre la route TEL QUEL — seul Type.Unknown() le garantit ; les
  // dates invalides restent un 400 de la route (« horodatage … invalide »).
  tutorialSeenAt: Type.Optional(Type.Unknown()),
  // Non-tableau → 400 « liste d'onglets de tutoriel invalide » (route) ;
  // PAS de Type.Array() ici : l'ajv de Fastify (coerceTypes:'array')
  // transformerait 'nope' en ['nope'] et COURT-CIRCUITERAIT le check
  // manuel — les éléments non-chaîne restent filtrés silencieusement.
  tutorialTabsDone: Type.Optional(Type.Unknown()),
  // Vérité quelconque (« coupe TOUT ») : la route tranche, pas le schéma.
  tutorialDisabled: Type.Optional(Type.Unknown()),
  // Idem : vérité quelconque, la route tranche (1/0). « false » réactive le
  // verrou d'écran, tout le reste le coupe — le schéma ne juge pas.
  wakeLockDisabled: Type.Optional(Type.Unknown()),
});

// ---------- Schémas : parties ----------

/** POST /api/parties — encumbranceMode invalide retombe sur 'variant' (route). */
export const CreatePartyBody = Type.Object({
  name: Type.String(),
  encumbranceMode: Type.Optional(Type.String()),
});

/** POST /api/parties/join. */
export const JoinPartyBody = Type.Object({ inviteCode: Type.String() });

/** POST /api/parties/:id/bans — NaN reste « userId is required » (mapping). */
export const BanMemberBody = Type.Object({ userId: Type.Optional(Type.Number()) });

/** PATCH /api/parties/:id — les vérifications de valeur restent dans la route. */
export const UpdatePartyBody = Type.Object({
  name: Type.Optional(Type.String()),
  encumbranceMode: Type.Optional(Type.String()),
  playersCreateItems: Type.Optional(Type.Unknown()),
});

// ---------- Schémas : items (objets personnalisés) ----------

/**
 * POST /api/parties/:partyId/items + PATCH /api/items/:id — structure
 * grossière seulement : les règles de VALEUR (familles d'armure, bornes
 * CA 8-20, bonus magique 0-3, propriétés d'arme) restent dans
 * validateWeaponFields/validateArmorFields de routes/items.ts, messages
 * métier FR à l'appui. Pièges ajv : les champs resettables (null : acBase,
 * strMin, magicBonus, weightKg…) passent par Type.Unknown() — une Union
 * Number|Null verrait le null coercé en 0 ; properties reste Unknown
 * (coerceTypes 'array' transformerait un scalaire en tableau et
 * court-circuiterait le filtrage de la route).
 */
export const CustomItemBody = Type.Object({
  name: Type.Optional(Type.String()),
  nameFr: Type.Optional(Type.String()),
  category: Type.Optional(Type.String()),
  rarity: Type.Optional(Type.String()),
  weightKg: Type.Optional(Type.Unknown()),
  costQty: Type.Optional(Type.Unknown()),
  costUnit: Type.Optional(NullableString()),
  // null = effacer la prose (PATCH du pupitre) — le null atteint la route
  // TEL QUEL (voir NullableString).
  description: Type.Optional(NullableString()),
  // ----- champs d'arme (category 'weapon') -----
  damageDice: Type.Optional(NullableString()),
  damageType: Type.Optional(NullableString()),
  twoHandedDice: Type.Optional(NullableString()),
  magicBonus: Type.Optional(Type.Unknown()),
  baseWeapon: Type.Optional(NullableString()),
  properties: Type.Optional(Type.Unknown()),
  // ----- champs d'armure (category 'armor') -----
  armorFamily: Type.Optional(NullableString()),
  acBase: Type.Optional(Type.Unknown()),
  strMin: Type.Optional(Type.Unknown()),
  stealthDisadvantage: Type.Optional(Type.Unknown()),
  baseArmor: Type.Optional(NullableString()),
});

/** PATCH /api/items/:id — même contrat, champs tous partiels. */
export const UpdateItemBody = CustomItemBody;

// ---------- Schémas : monstres personnalisés ----------

/**
 * POST /api/parties/:partyId/monsters + PATCH /api/monsters/:slug — structure
 * grossière seulement (gabarit CustomItemBody) : les règles de VALEUR (nom
 * requis, types/tailles SRD, bornes CA/PV/caractéristiques, formule de dés de
 * vie, FP de la table SRD) restent dans validateMonsterFields de
 * routes/monsters.ts, messages métier FR à l'appui. Les objets composites
 * (speed, abilities, traits, actions, listes d'immunités) passent par
 * Type.Unknown() : la route les valide champ à champ (coerceTypes 'array'
 * transformerait un scalaire en tableau et court-circuiterait ses checks).
 */
export const CustomMonsterBody = Type.Object({
  nameFr: Type.Optional(Type.String()),
  type: Type.Optional(Type.String()),
  size: Type.Optional(Type.String()),
  subtype: Type.Optional(NullableString()),
  alignment: Type.Optional(NullableString()),
  armorClass: Type.Optional(Type.Unknown()),
  armorDesc: Type.Optional(NullableString()),
  hitPoints: Type.Optional(Type.Unknown()),
  hitDice: Type.Optional(NullableString()),
  savingThrows: Type.Optional(Type.Unknown()),
  skills: Type.Optional(Type.Unknown()),
  telepathy: Type.Optional(Type.Unknown()),
  speed: Type.Optional(Type.Unknown()),
  abilities: Type.Optional(Type.Unknown()),
  challengeRating: Type.Optional(Type.Unknown()),
  traits: Type.Optional(Type.Unknown()),
  actions: Type.Optional(Type.Unknown()),
  legendaryActions: Type.Optional(Type.Unknown()),
  legendaryActionsPerTurn: Type.Optional(Type.Unknown()),
  lairActions: Type.Optional(Type.Unknown()),
  damageVulnerabilities: Type.Optional(Type.Unknown()),
  damageResistances: Type.Optional(Type.Unknown()),
  damageImmunities: Type.Optional(Type.Unknown()),
  conditionImmunities: Type.Optional(Type.Unknown()),
  senses: Type.Optional(NullableString()),
  languages: Type.Optional(NullableString()),
});

/** PATCH /api/monsters/:slug — même contrat, champs tous partiels. */
export const UpdateMonsterBody = CustomMonsterBody;

// ---------- Schémas : sorts personnalisés ----------

/**
 * POST /api/parties/:partyId/spells + PATCH /api/spells/:id — structure
 * grossière seulement (gabarit CustomMonsterBody) : les règles de VALEUR
 * (nom requis, niveau 0-9, école SRD, classes SRD, templates de dés, tables
 * d'upcast, DD) restent dans validateSpellFields de routes/lib/spell-fields.ts,
 * messages métier FR à l'appui. Les objets composites (damage/heal/dc,
 * components, classes) passent par Type.Unknown() : la route les valide
 * champ à champ (coerceTypes 'array' transformerait un scalaire en tableau
 * et court-circuiterait ses checks).
 */
export const CustomSpellBody = Type.Object({
  name: Type.Optional(Type.String()),
  level: Type.Optional(Type.Unknown()),
  school: Type.Optional(Type.String()),
  castingTime: Type.Optional(NullableString()),
  rangeText: Type.Optional(NullableString()),
  duration: Type.Optional(NullableString()),
  components: Type.Optional(Type.Unknown()),
  material: Type.Optional(NullableString()),
  concentration: Type.Optional(Type.Unknown()),
  ritual: Type.Optional(Type.Unknown()),
  classes: Type.Optional(Type.Unknown()),
  attackType: Type.Optional(NullableString()),
  damageType: Type.Optional(NullableString()),
  damage: Type.Optional(Type.Unknown()),
  heal: Type.Optional(Type.Unknown()),
  healAddsModifier: Type.Optional(Type.Unknown()),
  dc: Type.Optional(Type.Unknown()),
  description: Type.Optional(NullableString()),
  higherLevel: Type.Optional(NullableString()),
});

/** PATCH /api/spells/:id — même contrat, champs tous partiels. */
export const UpdateSpellBody = CustomSpellBody;

/**
 * POST /api/characters/:id/spells — apprentissage (route modifiée par la PR3
 * sorts : garde de périmètre inter-groupes). spellId reste vérifié par la
 * route (« spellId is required »), le booléen passe par Unknown pour ne pas
 * changer le comportement coercé d'avant. `classSource: null` signifie « la
 * classe d'origine par défaut » pour la route : le null doit y arriver tel
 * quel (voir NullableString).
 */
export const AddCharacterSpellBody = Type.Object({
  spellId: Type.Optional(Type.Unknown()),
  prepared: Type.Optional(Type.Unknown()),
  classSource: Type.Optional(NullableString()),
  source: Type.Optional(NullableString()),
});

// ---------- Schémas : imprégnations d'artificier ----------

/**
 * POST /api/characters/:id/infusions/imbue et …/release — structure seule :
 * l'existence de l'imprégnation, de la ligne d'inventaire et les limites
 * (niveau 2, plafond d'objets, objet non magique) vivent dans la route, leurs
 * messages métier FR font foi. Deux formes, selon l'imprégnation : à cible
 * d'inventaire (la ligne à imprégner) ou sans (l'objet qu'elle crée, nommé
 * par le joueur) ; le retrait vise l'objet imprégné ou la ligne de trait.
 */
export const ImbueBody = Type.Union([
  Type.Object({ infusionId: Type.String(), inventoryId: Type.Number() }),
  Type.Object({ infusionId: Type.String(), object: Type.String({ minLength: 1, maxLength: 80 }) }),
]);
export const ReleaseBody = Type.Union([
  Type.Object({ itemId: Type.Number() }),
  Type.Object({ featureId: Type.Number() }),
]);

// ---------- Schémas : combat ----------

/**
 * Routes en écriture du domaine combat (routes/combat/) — même gabarit
 * « structure seule » : les règles de VALEUR restent dans les handlers, leurs
 * messages métier FR sont épinglés par les tests (nom vide, statut hors
 * énumération, entier ≥ 0…). Champs volontairement permissifs :
 *  - round / turnIndex : la route vérifie `Number.isInteger`, et une chaîne
 *    '2' doit rester un 400 (épinglé par mod-combat-audit) — l'ajv la
 *    coercerait en 2 ;
 *  - duration (d'une condition) : réinitialisable par `null` (« jusqu'à
 *    dissipation ») — un type nombre coercerait ce null en 0 ;
 *  - cardColor : une couleur ou `null` (couleur par défaut) — NullableString.
 * Les nombres ne portent AUCUNE borne : des PV négatifs sont légitimes
 * (excédent de dégâts en forme sauvage), les bornes vivent dans les routes.
 * Routes sans corps (tours, suppressions) : NoBody.
 */
export const CreateEncounterBody = Type.Object({ name: Type.String() });

/**
 * PATCH /api/encounters/:id — les énumérations (statut, issue) restent des
 * 400 de la route. `outcome` : une clé de COMBAT_OUTCOMES, ou `null` pour
 * effacer l'issue d'un combat terminé — NullableString (le null doit arriver
 * intact, pas en chaîne vide).
 */
export const UpdateEncounterBody = Type.Object({
  name: Type.Optional(Type.String()),
  status: Type.Optional(Type.String()),
  round: Type.Optional(Type.Unknown()),
  turnIndex: Type.Optional(Type.Unknown()),
  outcome: Type.Optional(NullableString()),
});

/** POST /api/encounters/:id/combatants/monster — le nom vide retombe sur le catalogue (route). */
export const AddMonsterBody = Type.Object({
  monsterSlug: Type.String(),
  count: Type.Optional(Type.Number()),
  name: Type.Optional(Type.String()),
  nameHidden: Type.Optional(Type.Boolean()),
  side: Type.Optional(CombatantSideSchema),
});

/**
 * POST /api/encounters/:id/combatants/npc — un participant SANS bloc de
 * statistiques : nom, CA optionnelle (défaut 10 en route), PV max requis.
 * La route borne count/CA/PV et tranche « Nom requis ».
 */
export const AddNpcBody = Type.Object({
  name: Type.String(),
  armorClass: Type.Optional(Type.Number()),
  maxHitPoints: Type.Number(),
  // Entier strict : un count fractionnaire créerait deux rangs `count: 1.5`.
  count: Type.Optional(Type.Integer()),
  nameHidden: Type.Optional(Type.Boolean()),
  side: Type.Optional(CombatantSideSchema),
});

/**
 * POST /api/encounters/:id/combatants/player — l'ancêtre `characterId` et le
 * lot `characterIds` cohabitent, la route tranche (« characterId requis » à
 * vide). Un nombre passé seul à `characterIds` est enveloppé en tableau d'un
 * élément par l'ajv (coerceTypes 'array') : lu comme l'ancêtre, sans autre
 * effet.
 */
export const AddPlayerBody = Type.Object({
  characterId: Type.Optional(Type.Number()),
  characterIds: Type.Optional(Type.Array(Type.Number())),
});

/** PATCH /api/encounters/:id/combatants/:cid/initiative — la route bornit ensuite [0, 40]. */
export const SetInitiativeBody = Type.Object({ initiative: Type.Number() });

/** PATCH /api/combatants/:cid — tout est optionnel (« no fields to update » reste un 400 de la route). */
export const UpdateCombatantBody = Type.Object({
  name: Type.Optional(Type.String()),
  count: Type.Optional(Type.Number()),
  initiative: Type.Optional(Type.Number()),
  armorClass: Type.Optional(Type.Number()),
  hitPoints: Type.Optional(Type.Number()),
  maxHitPoints: Type.Optional(Type.Number()),
  conditions: Type.Optional(
    Type.Array(Type.Object({ name: Type.String(), duration: Type.Optional(Type.Unknown()) })),
  ),
  defeated: Type.Optional(Type.Boolean()),
  cardColor: Type.Optional(NullableString()),
  nameHidden: Type.Optional(Type.Boolean()),
  side: Type.Optional(CombatantSideSchema),
});

// ---------- Schémas : traits ----------

/**
 * POST /api/characters/:id/features — le titre vide reste un 400 de la route
 * (« title is required »). Les compteurs et le rattachement de ressource
 * partagée (counterMax, poolOwnerId) restent en Type.Unknown() : un type
 * nombre coercerait leur `null` en 0, et la route les lit champ à champ
 * (poolOwnerId : un entier désignant une AUTRE ligne de ce personnage —
 * « resolvePoolOwner », 400 sinon).
 */
export const CreateCharacterFeatureBody = Type.Object({
  title: Type.String(),
  category: Type.Optional(Type.String()),
  description: Type.Optional(NullableString()),
  catalogId: Type.Optional(NullableString()),
  resetType: Type.Optional(NullableString()),
  counterMax: Type.Optional(Type.Unknown()),
  poolOwnerId: Type.Optional(Type.Unknown()),
});

/**
 * PATCH /api/character-features/:featureId — tout est optionnel (« no fields
 * to update » reste un 400 de la route) ; mêmes champs que la création, plus
 * counterCurrent (le compteur lui-même : un nombre ou `null`, la route tranche).
 */
export const UpdateCharacterFeatureBody = Type.Object({
  title: Type.Optional(Type.String()),
  category: Type.Optional(Type.String()),
  description: Type.Optional(NullableString()),
  catalogId: Type.Optional(NullableString()),
  resetType: Type.Optional(NullableString()),
  counterMax: Type.Optional(Type.Unknown()),
  counterCurrent: Type.Optional(Type.Unknown()),
  poolOwnerId: Type.Optional(Type.Unknown()),
});

// ---------- Webhooks de table ----------

/**
 * POST /api/parties/:partyId/webhooks — structure seule : la longueur du
 * nom, la validité de l'URL (politique de destination comprise) et les clés
 * d'événements restent des 400 de la route, messages à l'appui.
 */
export const CreateWebhookBody = Type.Object({
  name: Type.String(),
  url: Type.String(),
  events: Type.Array(Type.String()),
});

/**
 * PATCH /api/parties/:partyId/webhooks/:id — tout est optionnel. `enabled`
 * reste Type.Unknown() : un booléen typé coercerait la chaîne « false » en
 * vrai, la route exige un vrai booléen.
 */
export const UpdateWebhookBody = Type.Object({
  name: Type.Optional(Type.String()),
  url: Type.Optional(Type.String()),
  events: Type.Optional(Type.Array(Type.String())),
  enabled: Type.Optional(Type.Unknown()),
});

// ---------- Mapping erreur de validation → message métier i18n ----------

/**
 * Clé `${method} ${request.routeOptions.url}` (motif de route AVEC préfixe,
 * paramètres en :id) → message apiMsg à servir. Une chaîne s'applique à
 * toute erreur de la route (les checks manuels combinés ne distinguent pas
 * les champs) ; un objet mappe par premier segment d'instancePath
 * ('' = corps entier). Hors table : « requête invalide » (server.ts) —
 * JAMAIS le message ajv anglais brut.
 */
const VALIDATION_MESSAGES: Record<string, string | Record<string, string>> = {
  // auth
  'POST /api/auth/register':
    'nom d’utilisateur, mot de passe, nom affiché et adresse e-mail requis',
  'POST /api/auth/login': 'nom d’utilisateur et mot de passe requis',
  'POST /api/auth/password': 'mot de passe actuel et nouveau mot de passe requis',
  'POST /api/auth/forgot-password': 'adresse e-mail requise',
  'POST /api/auth/reset-password': 'jeton et nouveau mot de passe requis',
  'POST /api/auth/verify-email': 'jeton de vérification requis',
  'PATCH /api/auth/me': {
    '': 'aucun champ à mettre à jour',
    displayName: 'le nom affiché doit contenir entre 1 et 40 caractères',
    email: 'adresse e-mail invalide',
  },
  // parties
  'POST /api/parties': 'name is required',
  'POST /api/parties/join': 'inviteCode is required',
  'POST /api/parties/:id/bans': 'userId is required',
  'PATCH /api/parties/:id': {
    '': 'requête invalide',
    name: 'name cannot be empty',
    encumbranceMode: 'invalid encumbranceMode',
  },
  // monstres personnalisés
  'POST /api/parties/:partyId/monsters': 'nom du monstre requis',
  'PATCH /api/monsters/:slug': 'requête invalide',
  // sorts personnalisés
  'POST /api/parties/:partyId/spells': 'nom du sort requis',
  'PATCH /api/spells/:id': 'requête invalide',
  // combat
  'POST /api/parties/:partyId/encounters': 'Le nom est requis',
  'PATCH /api/encounters/:id': {
    '': 'no fields to update',
    name: 'requête invalide',
    status: "Statut invalide ('setup' | 'active' | 'ended')",
    outcome: 'requête invalide',
  },
  'POST /api/encounters/:id/combatants/monster': {
    '': 'monsterSlug requis',
    monsterSlug: 'monsterSlug requis',
    count: 'requête invalide',
    name: 'requête invalide',
    nameHidden: 'requête invalide',
  },
  'POST /api/encounters/:id/combatants/player': 'characterId requis',
  'PATCH /api/encounters/:id/combatants/:cid/initiative': 'initiative doit être un nombre',
  'PATCH /api/combatants/:cid': {
    '': 'no fields to update',
    name: 'requête invalide',
    count: 'requête invalide',
    initiative: 'initiative doit être un nombre',
    armorClass: 'CA invalide',
    hitPoints: 'PV invalides',
    maxHitPoints: 'PV invalides',
    conditions: 'requête invalide',
    defeated: 'requête invalide',
    cardColor: 'requête invalide',
    nameHidden: 'requête invalide',
  },
  // traits
  'POST /api/characters/:id/features': {
    '': 'title is required',
    title: 'title is required',
    category: 'requête invalide',
    description: 'requête invalide',
    catalogId: 'requête invalide',
    resetType: 'requête invalide',
  },
  'PATCH /api/character-features/:featureId': {
    '': 'no fields to update',
    title: 'requête invalide',
    category: 'requête invalide',
    description: 'requête invalide',
    catalogId: 'requête invalide',
    resetType: 'requête invalide',
  },
  // webhooks de table
  'POST /api/parties/:partyId/webhooks': {
    '': 'nom, URL et événements requis',
    name: 'nom de webhook invalide',
    url: 'URL de webhook invalide',
    events: 'sélectionnez au moins un événement',
  },
  'PATCH /api/parties/:partyId/webhooks/:id': {
    '': 'requête invalide',
    name: 'nom de webhook invalide',
    url: 'URL de webhook invalide',
    events: 'sélectionnez au moins un événement',
    enabled: 'requête invalide',
  },
};

/** Une entrée de err.validation (ajv) — seul instancePath nous intéresse. */
interface ValidationItem {
  instancePath?: string;
}

/**
 * Message métier FR d'une erreur de validation ajv, ou null si la route
 * n'est pas dans la table (repli générique côté appelant).
 */
export function validationMessage(
  method: string,
  routeUrl: string | undefined,
  validation: readonly ValidationItem[],
): string | null {
  if (!routeUrl) return null;
  const entry = VALIDATION_MESSAGES[`${method} ${routeUrl}`];
  if (typeof entry === 'string') return entry;
  if (entry) {
    const field = (validation[0]?.instancePath ?? '').replace(/^\//, '').split('/')[0];
    return entry[field] ?? entry[''] ?? null;
  }
  return null;
}
