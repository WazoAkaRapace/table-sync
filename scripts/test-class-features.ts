/**
 * Sanity checks for the SRD class-feature catalog, subclass data, rest
 * application (applyRest), pact-magic table and class-resource math.
 * Run: npm run test-class-features
 */
import {
  ARTIFICER_SPECIALISTS,
  type Character,
  type CharacterFeature,
  alchemicalSavantBonus,
  arcaneFirearmDie,
  bonusPreparedSpells,
  castAsArtificer,
  computeWeaponStats,
  criticalRange,
  DND_CLASSES,
  effectiveWeaponProficiencies,
  eldritchInvocationsCount,
  extraAttacksOf,
  hasAutomaticToolExpertise,
  infusedFocusAttackBonus,
  invocationIdsOf,
  agonizingBlastBonus,
  eldritchBlastRays,
  maxSpellSlots,
  bardicInspirationDie,
  rageDamageBonus,
  renderFeatureTemplate,
  songOfRestDie,
  spellDamageAtLevel,
  SPELL_SLOTS_ARTIFICIER,
  SPELL_SLOTS_HALF,
  SPELL_SLOTS_PACT,
  auraRadiusMeters,
  wildShapeCanFly,
  wildShapeCanSwim,
  wildShapeDurationHours,
  wildShapeMaxCR,
} from '@table-sync/shared';
import {
  CLASS_FEATURES,
  CLASS_SUBCLASSES,
  type ClassFeatureDef,
  classFeatureResourceMax,
  effectiveFeatureReset,
  featuresByClassFor,
  featuresForCharacter,
  findClassFeature,
  findClassFeatureClass,
  groupFeaturePools,
  nextClassFeatureGain,
  rollFeatureTable,
} from '@table-sync/shared/classFeatures';
import { applyRest } from '@table-sync/shared/rests';
import {
  artificerInfusedItems,
  artificerInfusionsKnown,
  ARTIFICER_INFUSIONS,
  findArtificerInfusion,
  infusionBonusAt,
  infusionTargetProblem,
  isArtificerInfusionId,
} from '@table-sync/shared/artificerInfusions';
import { ARTIFICER_INFUSIONS_EN } from '@table-sync/shared/artificerInfusions.en';
import { CLASS_FEATURES_EN } from '@table-sync/shared/classFeatures.en';
import { findWarlockInvocation, WARLOCK_INVOCATIONS } from '@table-sync/shared/warlockInvocations';
import { WARLOCK_INVOCATIONS_EN } from '@table-sync/shared/warlockInvocations.en';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

let failures = 0;
function check(label: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) {
    failures++;
    console.error(
      `✗ ${label}: got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`,
    );
  } else {
    console.log(`✓ ${label}`);
  }
}

// --- Catalog structure ---

for (const cls of DND_CLASSES) {
  check(`catalogue non vide : ${cls.name}`, (CLASS_FEATURES[cls.name]?.length ?? 0) > 0, true);
}

// Unique ids across base + subclass features
const allIds: string[] = [];
for (const list of Object.values(CLASS_FEATURES)) allIds.push(...list.map((f) => f.id));
for (const subs of Object.values(CLASS_SUBCLASSES)) {
  for (const sub of subs) allIds.push(...sub.features.map((f) => f.id));
}
check('ids de catalogue uniques', new Set(allIds).size, allIds.length);

// --- Resource formulas (SRD) ---

const mkChar = (over: Partial<Character>): Character =>
  ({
    id: 1,
    partyId: 1,
    ownerId: 1,
    ownerName: 'test',
    name: 'Test',
    strength: 10,
    capacityMultiplier: 1,
    exhaustion: 0,
    conditions: [],
    foodDays: 0,
    waterDays: 0,
    maxHp: 30,
    currentHp: 30,
    tempHp: 0,
    level: 1,
    dexterity: 10,
    constitution: 10,
    intelligence: 10,
    wisdom: 10,
    charisma: 10,
    characterClass: 'Guerrier',
    race: null,
    background: null,
    speed: 9,
    skillProficiencies: [],
    skillExpertise: [],
    toolProficiencies: [],
    toolExpertise: [],
    languages: [],
    savingThrowProficiencies: [],
    weaponProficiencies: null,
    armorProficiencies: null,
    fightingStyle: null,
    spellSlotsUsed: [0, 0, 0, 0, 0, 0, 0, 0, 0],
    alignment: null,
    sex: null,
    height: null,
    weight: null,
    age: null,
    skin: null,
    eyes: null,
    hair: null,
    personalityTraits: null,
    ideals: null,
    bonds: null,
    flaws: null,
    appearance: null,
    armorClassOverride: null,
    deathSaveSuccesses: 0,
    deathSaveFailures: 0,
    inspiration: false,
    concentrating: false,
    wildShapeSlug: null,
    wildShapeHp: null,
    wildShapeMaxHp: null,
    wildShapeUses: 2,
    hitDiceUsed: 0,
    wildShapeSeen: [],
    druidCircle: null,
    divineDomain: null,
    landCircle: null,
    sacredOath: null,
    subclass: null,
    hidden: false,
    notes: null,
    copper: 0,
    silver: 0,
    electrum: 0,
    gold: 0,
    platinum: 0,
    createdAt: '2026-01-01',
    ...over,
  }) as Character;

const resourceMaxOf = (catalogId: string, char: Character) =>
  classFeatureResourceMax(findClassFeature(catalogId)!, char);

// Rage : 2/3@3/4@6/5@9/6@12/∞@20 (repos long)
const barb = (level: number) => mkChar({ characterClass: 'Barbare', level });
check('rage @1 = 2', resourceMaxOf('barbare-rage', barb(1)), 2);
check('rage @3 = 3', resourceMaxOf('barbare-rage', barb(3)), 3);
check('rage @6 = 4', resourceMaxOf('barbare-rage', barb(6)), 4);
check('rage @9 = 4 (palier suivant à 12, PHB 2014)', resourceMaxOf('barbare-rage', barb(9)), 4);
check('rage @12 = 5', resourceMaxOf('barbare-rage', barb(12)), 5);
check('rage @17 = 6', resourceMaxOf('barbare-rage', barb(17)), 6);
check('rage @20 = ∞ (null)', resourceMaxOf('barbare-rage', barb(20)), null);

// Bonus de dégâts de rage (PHB 2014) : +2@1, +3@9, +4@16 — #189
check('rageDamageBonus @1 = +2', rageDamageBonus(1), 2);
check('rageDamageBonus @8 = +2 (palier suivant à 9)', rageDamageBonus(8), 2);
check('rageDamageBonus @9 = +3', rageDamageBonus(9), 3);
check('rageDamageBonus @15 = +3 (palier suivant à 16)', rageDamageBonus(15), 3);
check('rageDamageBonus @16 = +4', rageDamageBonus(16), 4);
check('rageDamageBonus @20 = +4', rageDamageBonus(20), 4);
check('rageDamageBonus sans niveaux de barbare = 0', rageDamageBonus(0), 0);

// --- Barbare : recharge & paliers complémentaires ---

// PHB 2014 : la Rage ne se recharge qu'au repos LONG (jamais au repos court)
check(
  'rage : recharge repos long uniquement',
  effectiveFeatureReset({ catalogId: 'barbare-rage', resetType: null }, 5),
  'long',
);
// PHB 2014 : palier intermédiaire 12-16 — la rage reste à 5 (6 seulement à 17)
check('rage @14 = 5 (palier 12-16, PHB 2014)', resourceMaxOf('barbare-rage', barb(14)), 5);

// Ki = niveau (repos court) ; points de sorcellerie = niveau (repos long)
check('ki @7 = 7', resourceMaxOf('moine-ki', mkChar({ characterClass: 'Moine', level: 7 })), 7);
// PHB 2014 : les points de ki se régagent au repos court OU long — le catalogue
// pré-remplit « court » (le plus favorable), le joueur peut surcharger en « long »
check(
  'ki : recharge repos court (catalogue)',
  effectiveFeatureReset({ catalogId: 'moine-ki', resetType: null }, 5),
  'short',
);
// SRD 5.1 : Plénitude physique — « You must finish a LONG rest before you
// can use this feature again » (le PHB 2014 dit « short or long » : l'app suit
// le SRD, écart volontaire PHB, épinglé ici pour mémoire)
check(
  'plénitude physique : recharge repos long (SRD 5.1 ; PHB : court ou long)',
  findClassFeature('main-ouverte-plenitude-physique')?.resource?.reset,
  'long',
);

// PHB 2014 : les 3 voies du Moine au catalogue (paume, ombre, quatre éléments)
check(
  'sous-classes Moine : 3 voies PHB',
  CLASS_SUBCLASSES.Moine.map((s) => s.key).sort(),
  ['main-ouverte', 'ombre', 'quatre-elements'].sort(),
);

// PHB 2014 : Voie de l'ombre — Arts des ombres @3, Foulée d'ombre @6,
// Linceul d'ombre @11, Opportuniste @17 (paliers de tradition monastique)
check(
  'voie de l’ombre : paliers d’acquisition 3/6/11/17',
  [
    'moine-ombre-arts-des-ombres',
    'moine-ombre-foulee-d-ombre',
    'moine-ombre-linceul-d-ombre',
    'moine-ombre-opportuniste',
  ].map((id) => findClassFeature(id)?.level),
  [3, 6, 11, 17],
);
check(
  'voie de l’ombre : Arts des ombres sans compteur (ki dépensé depuis le pool Ki)',
  findClassFeature('moine-ombre-arts-des-ombres')?.resource ?? null,
  null,
);
check(
  'Moine/Ombre @11 voit le Linceul d’ombre',
  featuresForCharacter({ characterClass: 'Moine', subclass: 'ombre', level: 11 }).some(
    (f) => f.id === 'moine-ombre-linceul-d-ombre',
  ),
  true,
);
check(
  'Moine/Ombre @10 ne voit PAS encore le Linceul d’ombre',
  featuresByClassFor({
    characterClass: 'Moine',
    level: 10,
    classes: [
      { classKey: 'Moine', level: 10, subclassKey: 'ombre', hitDiceUsed: 0, fightingStyle: null },
    ],
  })[0].features.some((f) => f.id === 'moine-ombre-linceul-d-ombre'),
  false,
);

// PHB 2014 : Voie des quatre éléments — Disciple des éléments @3 (discipline
// supplémentaire aux niveaux 6/11/17 ; coûts en ki dans la description)
check(
  'voie des quatre éléments : Disciple des éléments acquis au niveau 3',
  findClassFeature('moine-quatre-elements-disciple')?.level,
  3,
);
check(
  'voie des quatre éléments : pas de compteur dédié (coûts ki décrits, jamais automatisés)',
  findClassFeature('moine-quatre-elements-disciple')?.resource ?? null,
  null,
);
check(
  'Moine/4 éléments @3 voit Disciple des éléments',
  featuresForCharacter({ characterClass: 'Moine', subclass: 'quatre-elements', level: 3 }).some(
    (f) => f.id === 'moine-quatre-elements-disciple',
  ),
  true,
);
check(
  'voie des quatre éléments : le pool ki alimente les disciplines (ki @5 = 5)',
  resourceMaxOf('moine-ki', mkChar({ characterClass: 'Moine', level: 5 })),
  5,
);

check(
  'sorcellerie @13 = 13',
  resourceMaxOf(
    'ensorceleur-source-de-magie',
    mkChar({ characterClass: 'Ensorceleur', level: 13 }),
  ),
  13,
);

// --- Ensorceleur : recharge & origine sauvage (PHB 2014) ---

// PHB 2014 : les points de sorcellerie se régagnent au repos LONG
check(
  'points de sorcellerie : recharge repos long',
  findClassFeature('ensorceleur-source-de-magie')?.resource?.reset,
  'long',
);
// PHB 2014 : Marée du chaos (Origine sauvage) — 1 utilisation / repos long
const ensorceleur = mkChar({ characterClass: 'Ensorceleur', level: 1, subclass: 'sauvage' });
check(
  'marée du chaos : 1 utilisation, recharge repos long',
  [
    resourceMaxOf('sauvage-maree-du-chaos', ensorceleur),
    findClassFeature('sauvage-maree-du-chaos')?.resource?.reset,
  ],
  [1, 'long'],
);

// Imposition des mains = 5 × niveau (PV, repos long) — capacité de NIVEAU 1 (PHB 2014)
check(
  'imposition des mains @6 = 30 PV',
  resourceMaxOf('paladin-imposition-des-mains', mkChar({ characterClass: 'Paladin', level: 6 })),
  30,
);
check(
  'imposition des mains acquise au niveau 1',
  findClassFeature('paladin-imposition-des-mains')?.level,
  1,
);

// Sens divin = 1 + MOD CHA (min 1)
check(
  'sens divin CHA 16 = 4',
  resourceMaxOf(
    'paladin-sens-divins',
    mkChar({ characterClass: 'Paladin', level: 3, charisma: 16 }),
  ),
  4,
);
check(
  'sens divin CHA 6 = 1 (min)',
  resourceMaxOf(
    'paladin-sens-divins',
    mkChar({ characterClass: 'Paladin', level: 3, charisma: 6 }),
  ),
  1,
);

// Inspiration bardique = MOD CHA min 1 ; recharge court dès le niv 5
check(
  'inspiration bardique CHA 18 = 4',
  resourceMaxOf(
    'barde-inspiration-bardique',
    mkChar({ characterClass: 'Barde', level: 3, charisma: 18 }),
  ),
  4,
);
check(
  'inspiration bardique CHA 5 = 1 (min)',
  resourceMaxOf(
    'barde-inspiration-bardique',
    mkChar({ characterClass: 'Barde', level: 3, charisma: 5 }),
  ),
  1,
);
check(
  'inspiration bardique : repos court dès le niv 5',
  findClassFeature('barde-inspiration-bardique')?.resource?.shortFromLevel,
  5,
);

// --- Barde : dés d'inspiration et du chant reposant (PHB 2014) ---

// PHB 2014 : dé d'Inspiration bardique 1d6 @1, 1d8 @5, 1d10 @10, 1d12 @15
check(
  'dé d’inspiration bardique : d6/d8/d10/d12 aux paliers 1/5/10/15 (PHB 2014)',
  [1, 5, 10, 15].map(bardicInspirationDie),
  ['1d6', '1d8', '1d10', '1d12'],
);
// PHB 2014 : dé du Chant reposant 1d6 @2, 1d8 @9, 1d10 @13, 1d12 @17
check(
  'dé du chant reposant : d6/d8/d10/d12 aux paliers 2/9/13/17 (PHB 2014)',
  [1, 2, 9, 13, 17].map(songOfRestDie),
  ['1d6', '1d6', '1d8', '1d10', '1d12'],
);

// Canalisation divine : 1/2@6/3@18 (Clerc & Paladin, repos court)
check(
  'canalisation clerc @2 = 1',
  resourceMaxOf('clerc-canalisation-divine', mkChar({ characterClass: 'Clerc', level: 2 })),
  1,
);
check(
  'canalisation clerc @6 = 2',
  resourceMaxOf('clerc-canalisation-divine', mkChar({ characterClass: 'Clerc', level: 6 })),
  2,
);
check(
  'canalisation paladin @18 = 3',
  resourceMaxOf('paladin-canalisation-divine', mkChar({ characterClass: 'Paladin', level: 18 })),
  3,
);

// --- Clerc : paliers complémentaires & compteurs de domaine (PHB 2014) ---

// PHB 2014 : canalisation divine clerc passe à 3 au niveau 18
check(
  'canalisation clerc @18 = 3',
  resourceMaxOf('clerc-canalisation-divine', mkChar({ characterClass: 'Clerc', level: 18 })),
  3,
);
// PHB 2014 : canalisation divine paladin passe à 2 au niveau 6
check(
  'canalisation paladin @6 = 2',
  resourceMaxOf('paladin-canalisation-divine', mkChar({ characterClass: 'Paladin', level: 6 })),
  2,
);
// PHB 2014 : Intervention divine — 1 utilisation, recharge repos long
const clerc = (level: number) => mkChar({ characterClass: 'Clerc', level });
check(
  'intervention divine @10 : 1 utilisation, recharge repos long',
  [
    resourceMaxOf('clerc-intervention-divine', clerc(10)),
    findClassFeature('clerc-intervention-divine')?.resource?.reset,
  ],
  [1, 'long'],
);
// PHB 2014 : domaines — Illumination protectrice (Lumière) = MOD SAG / RL
const clercDomaine = (wis: number) => mkChar({ characterClass: 'Clerc', level: 3, wisdom: wis });
check(
  'illumination protectrice : SAG 16 → 3, SAG 6 → 1 (min, PHB 2014)',
  [16, 6].map((wis) => resourceMaxOf('lumiere-illumination-protectrice', clercDomaine(wis))),
  [3, 1],
);
// PHB 2014 : Fureur de l'ouragan (Tempête) = MOD SAG / RL
check(
  'fureur de l’ouragan : SAG 14 → 2 (PHB 2014)',
  resourceMaxOf('tempete-fureur-ouragan', clercDomaine(14)),
  2,
);
// PHB 2014 : Prêtre de la guerre (Guerre) = MOD SAG / RL
check(
  'prêtre de la guerre : SAG 12 → 1 (PHB 2014)',
  resourceMaxOf('guerre-pretre-de-guerre', clercDomaine(12)),
  1,
);
// PHB 2014 : Visions du passé (Savoir @17) — 1 utilisation, recharge repos court
check(
  'visions du passé @17 : 1 utilisation, recharge repos court',
  [
    resourceMaxOf('savoir-visions-du-passe', clerc(17)),
    findClassFeature('savoir-visions-du-passe')?.resource?.reset,
  ],
  [1, 'short'],
);

// --- Paladin : rayon d'aura & capstones de serment (PHB 2014) ---

// PHB 2014 : rayon d'aura 10 pieds (3 m) ; Aura améliorée @18 → 30 pieds (9 m)
check('rayon d’aura : 3 m @6, 9 m @18 (PHB 2014)', [6, 17, 18].map(auraRadiusMeters), [3, 3, 9]);
const paladinOath = (sacredOath: string, id: string, level: number) => [
  resourceMaxOf(id, mkChar({ characterClass: 'Paladin', level, sacredOath })),
  findClassFeature(id)?.resource?.reset,
];
// PHB 2014 : Nimbe sacré (Dévotion @20) — 1 / repos long
check(
  'nimbe sacré (Dévotion @20) : 1 utilisation, recharge repos long',
  paladinOath('devotion', 'paladin-nimbe-sacre', 20),
  [1, 'long'],
);
// PHB 2014 : Sentinelle immortelle (Anciennes @15) — 1 / repos long
check(
  'sentinelle immortelle (Anciennes @15) : 1 utilisation, recharge repos long',
  paladinOath('anciennes', 'paladin-sentinelle-immortelle', 15),
  [1, 'long'],
);
// PHB 2014 : Ange vengeur (Vengeance @20) — 1 / repos long
check(
  'ange vengeur (Vengeance @20) : 1 utilisation, recharge repos long',
  paladinOath('vengeance', 'paladin-ange-vengeance', 20),
  [1, 'long'],
);

// --- Table demi-incantateur (PHB 2014) : Paladin & Rôdeur (les Clerc et
// Magicien suivent la table FULL, déjà couverte par l'oracle multiclassé). ---

// PHB 2014 : Paladin & Rôdeur — AUCUN emplacement au niv. 1, 2×niv.1 @2 …
const SRD_HALF_SLOTS: number[][] = [
  [0, 0, 0, 0, 0, 0, 0, 0, 0], // L1
  [2, 0, 0, 0, 0, 0, 0, 0, 0], // L2
  [3, 0, 0, 0, 0, 0, 0, 0, 0], // L3
  [3, 0, 0, 0, 0, 0, 0, 0, 0], // L4
  [4, 2, 0, 0, 0, 0, 0, 0, 0], // L5
  [4, 2, 0, 0, 0, 0, 0, 0, 0], // L6
  [4, 3, 0, 0, 0, 0, 0, 0, 0], // L7
  [4, 3, 0, 0, 0, 0, 0, 0, 0], // L8
  [4, 3, 2, 0, 0, 0, 0, 0, 0], // L9
  [4, 3, 2, 0, 0, 0, 0, 0, 0], // L10
  [4, 3, 3, 0, 0, 0, 0, 0, 0], // L11
  [4, 3, 3, 0, 0, 0, 0, 0, 0], // L12
  [4, 3, 3, 1, 0, 0, 0, 0, 0], // L13
  [4, 3, 3, 1, 0, 0, 0, 0, 0], // L14
  [4, 3, 3, 2, 0, 0, 0, 0, 0], // L15
  [4, 3, 3, 2, 0, 0, 0, 0, 0], // L16
  [4, 3, 3, 3, 1, 0, 0, 0, 0], // L17
  [4, 3, 3, 3, 1, 0, 0, 0, 0], // L18
  [4, 3, 3, 3, 2, 0, 0, 0, 0], // L19
  [4, 3, 3, 3, 2, 0, 0, 0, 0], // L20
];
check(
  'table demi-incantateur (Paladin/Rôdeur, PHB 2014) == SPELL_SLOTS_HALF',
  SPELL_SLOTS_HALF,
  SRD_HALF_SLOTS,
);

// Second souffle ×1 (court) ; Élan d'action 1→2@17 (court) ; Indomptable 1/2/3 (long)
check('second souffle = 1', resourceMaxOf('guerrier-second-souffle', mkChar({ level: 1 })), 1);
check(
  'sursaut d’activité @2 = 1',
  resourceMaxOf('guerrier-sursaut-activite', mkChar({ level: 2 })),
  1,
);
check(
  'sursaut d’activité @17 = 2',
  resourceMaxOf('guerrier-sursaut-activite', mkChar({ level: 17 })),
  2,
);
// PHB 2014 : dés de Supériorité martiale — 4 @3, 5 @7, 6 @15 (repos court)
check(
  'supériorité martiale : 4/5/6 dés aux paliers 3/7/15 (PHB 2014)',
  [3, 7, 15].map((lv) =>
    resourceMaxOf(
      'maitre-guerre-superiorite-martial',
      mkChar({ characterClass: 'Guerrier', level: lv, subclass: 'maitre-de-guerre' }),
    ),
  ),
  [4, 5, 6],
);
check('indomptable @9 = 1', resourceMaxOf('guerrier-indomptable', mkChar({ level: 9 })), 1);
check('indomptable @13 = 2', resourceMaxOf('guerrier-indomptable', mkChar({ level: 13 })), 2);
check('indomptable @17 = 3', resourceMaxOf('guerrier-indomptable', mkChar({ level: 17 })), 3);

// Génie éclair = MOD INT min 1 ; Toucher purificateur = MOD CHA min 1
check(
  'génie éclair INT 16 = 3',
  resourceMaxOf(
    'artificier-genie-eclair',
    mkChar({ characterClass: 'Artificier', level: 7, intelligence: 16 }),
  ),
  3,
);
check(
  'toucher purificateur CHA 12 = 1',
  resourceMaxOf(
    'paladin-toucher-purificateur',
    mkChar({ characterClass: 'Paladin', level: 14, charisma: 12 }),
  ),
  1,
);

// --- Artificier (Tasha — hors SRD 2014 : la classe n'y existe pas, valeurs TCE épinglées) ---

// TCE : table d'emplacements propre à l'artificier (2 dès le niv. 1,
// max niv. 5) — ni la table pleine, ni la table demi-incantateur.
const SRD_ARTIFICIER_SLOTS: number[][] = [
  [2, 0, 0, 0, 0, 0, 0, 0, 0], // L1
  [2, 0, 0, 0, 0, 0, 0, 0, 0], // L2
  [3, 0, 0, 0, 0, 0, 0, 0, 0], // L3
  [3, 0, 0, 0, 0, 0, 0, 0, 0], // L4
  [4, 2, 0, 0, 0, 0, 0, 0, 0], // L5
  [4, 2, 0, 0, 0, 0, 0, 0, 0], // L6
  [4, 3, 0, 0, 0, 0, 0, 0, 0], // L7
  [4, 3, 0, 0, 0, 0, 0, 0, 0], // L8
  [4, 3, 2, 0, 0, 0, 0, 0, 0], // L9
  [4, 3, 2, 0, 0, 0, 0, 0, 0], // L10
  [4, 3, 3, 0, 0, 0, 0, 0, 0], // L11
  [4, 3, 3, 0, 0, 0, 0, 0, 0], // L12
  [4, 3, 3, 1, 0, 0, 0, 0, 0], // L13
  [4, 3, 3, 1, 0, 0, 0, 0, 0], // L14
  [4, 3, 3, 2, 0, 0, 0, 0, 0], // L15
  [4, 3, 3, 2, 0, 0, 0, 0, 0], // L16
  [4, 3, 3, 3, 1, 0, 0, 0, 0], // L17
  [4, 3, 3, 3, 1, 0, 0, 0, 0], // L18
  [4, 3, 3, 3, 2, 0, 0, 0, 0], // L19
  [4, 3, 3, 3, 2, 0, 0, 0, 0], // L20
];
check(
  'emplacements artificier (TCE) == SPELL_SLOTS_ARTIFICIER',
  SPELL_SLOTS_ARTIFICIER,
  SRD_ARTIFICIER_SLOTS,
);
// TCE : Imprégnation d'objet — plus de compteur manuel (les objets imprégnés sont
// de vrais objets de l'inventaire) ; le plafond vient du catalogue des imprégnations
check(
  'imprégnation d’objet : 2/3/4/5/6 objets aux paliers 2/6/10/14/18 (TCE)',
  [2, 6, 10, 14, 18].map((lv) => artificerInfusedItems(lv)),
  [2, 3, 4, 5, 6],
);
check(
  'imprégnations connues : 4/6/8/10/12 aux paliers 2/6/10/14/18, 0 au niveau 1',
  [1, 2, 6, 10, 14, 18].map((lv) => artificerInfusionsKnown(lv)),
  [0, 4, 6, 8, 10, 12],
);
check(
  'imprégnation d’objet : gérée par la fiche, sans compteur',
  [
    findClassFeature('artificier-objets-infuses')?.native,
    findClassFeature('artificier-objets-infuses')?.resource,
  ],
  [true, undefined],
);
// TCE : Objet de stockage de sort — 2 × MOD INT, minimum 2 (repos long)
check(
  'objet de stockage de sort : INT 6 → 2 (min), INT 16 → 6 (TCE)',
  [6, 16].map((int) =>
    resourceMaxOf(
      'artificier-objet-receptacle',
      mkChar({ characterClass: 'Artificier', level: 11, intelligence: int }),
    ),
  ),
  [2, 6],
);
// TCE : Génie éclair — MOD INT, minimum 1 (repos long)
check(
  'génie éclair INT 6 = 1 (min, TCE)',
  resourceMaxOf(
    'artificier-genie-eclair',
    mkChar({ characterClass: 'Artificier', level: 7, intelligence: 6 }),
  ),
  1,
);
// TCE : Élixir expérimental — 1 @3, 2 @6, 3 @15 (repos long)
const artificier = (level: number) => mkChar({ characterClass: 'Artificier', level });
check(
  'élixir expérimental : 1/2/3 aux paliers 3/6/15 (TCE)',
  [3, 6, 15].map((lv) => resourceMaxOf('alchimiste-elixir-experimental', artificier(lv))),
  [1, 2, 3],
);
// TCE : Ingrédients revigorants — Restauration partielle gratuite MOD INT, min 1
check(
  'ingrédients revigorants : INT 16 → 3, INT 6 → 1 (min, TCE)',
  [16, 6].map((int) =>
    resourceMaxOf(
      'alchimiste-ingredients-revigorants',
      mkChar({ characterClass: 'Artificier', level: 9, intelligence: int }),
    ),
  ),
  [3, 1],
);
// TCE : Canon occulte — 1 utilisation, recharge repos long ; 2 avec Position
// fortifiée (niv. 15). Ses activations et son explosion sont des utilisations
// de sa réserve (compteur partagé) : elles se listent sous lui en Survie.
check(
  'canon occulte : 1 utilisation @3 et @14, 2 @15, recharge repos long (TCE)',
  [
    resourceMaxOf('artilleur-canon-occulte', artificier(3)),
    resourceMaxOf('artilleur-canon-occulte', artificier(14)),
    resourceMaxOf('artilleur-canon-occulte', artificier(15)),
    findClassFeature('artilleur-canon-occulte')?.resource?.reset,
  ],
  [1, 1, 2, 'long'],
);
const CANNON_USES = [
  'artilleur-canon-lance-flammes',
  'artilleur-canon-baliste',
  'artilleur-canon-protecteur',
  'artilleur-canon-explosif',
];
check(
  'canon occulte : ses 4 utilisations pointent vers lui, sans compteur propre',
  CANNON_USES.map((id) => [findClassFeature(id)?.pool, findClassFeature(id)?.resource ?? null]),
  CANNON_USES.map(() => ['artilleur-canon-occulte', null]),
);
check(
  'canon occulte : chaque activation porte ses jets (DD, attaque avec un sort, PV temporaires)',
  [
    findClassFeature('artilleur-canon-lance-flammes')?.description.includes('{{save_dc}}'),
    findClassFeature('artilleur-canon-baliste')?.description.includes('{{spell_attack}}'),
    findClassFeature('artilleur-canon-protecteur')?.description.includes('{{int_mod:abs}}'),
  ],
  [true, true, true],
);
// TCE : Défenseur d’acier — un défenseur par repos long ; sa réparation (3/jour)
// a son propre compteur ; morsure et parade sont ses utilisations.
check(
  'défenseur d’acier : 1 création / repos long, réparation 3 / repos long, 2 utilisations',
  [
    resourceMaxOf('forgeron-defenseur-acier', artificier(3)),
    findClassFeature('forgeron-defenseur-acier')?.resource?.reset,
    resourceMaxOf('forgeron-defenseur-reparation', artificier(3)),
    findClassFeature('forgeron-defenseur-reparation')?.resource?.reset,
    findClassFeature('forgeron-defenseur-morsure')?.pool,
    findClassFeature('forgeron-defenseur-parade')?.pool,
    findClassFeature('forgeron-defenseur-morsure')?.description.includes('{{spell_attack}}'),
  ],
  [1, 'long', 3, 'long', 'forgeron-defenseur-acier', 'forgeron-defenseur-acier', true],
);
// TCE : Décharge arcanique — MOD INT, min 1 (repos long)
check(
  'décharge arcanique : INT 16 → 3, INT 6 → 1 (min, TCE)',
  [16, 6].map((int) =>
    resourceMaxOf(
      'forgeron-decharge-arcanique',
      mkChar({ characterClass: 'Artificier', level: 9, intelligence: int }),
    ),
  ),
  [3, 1],
);

// --- Pact magic (RAW) ---

check('pacte L1 = 1×niv1', maxSpellSlots(1, 'pact'), [1, 0, 0, 0, 0, 0, 0, 0, 0]);
check('pacte L3 = 2×niv2', maxSpellSlots(3, 'pact'), [0, 2, 0, 0, 0, 0, 0, 0, 0]);
check('pacte L9 = 2×niv5', maxSpellSlots(9, 'pact'), [0, 0, 0, 0, 2, 0, 0, 0, 0]);
check('pacte L11 = 3×niv5', maxSpellSlots(11, 'pact'), [0, 0, 0, 0, 3, 0, 0, 0, 0]);
check('pacte L17 = 4×niv5', maxSpellSlots(17, 'pact'), [0, 0, 0, 0, 4, 0, 0, 0, 0]);
check('pacte L20 = 4×niv5', SPELL_SLOTS_PACT[19], [0, 0, 0, 0, 4, 0, 0, 0, 0]);

// --- Manifestations occultes (PHB 2014 : 2@2, 3@5, 4@7, 5@9, 6@12, 7@15, 8@18) ---

check(
  'manifestations @1 = 0 (feature au niv. 2 en 2014), @2 = 2',
  [eldritchInvocationsCount(1), eldritchInvocationsCount(2), eldritchInvocationsCount(4)],
  [0, 2, 2],
);
check(
  'manifestations @5-6 = 3, @7-8 = 4, @9 = 5',
  [
    eldritchInvocationsCount(5),
    eldritchInvocationsCount(7),
    eldritchInvocationsCount(9),
    eldritchInvocationsCount(12),
    eldritchInvocationsCount(15),
    eldritchInvocationsCount(18),
  ],
  [3, 4, 5, 6, 7, 8],
);

// --- Champion crit range ---

check('champion @1 = 20', criticalRange('Guerrier', 'champion', 1), 20);
check('champion @3 = 19', criticalRange('Guerrier', 'champion', 3), 19);
check('champion @15 = 18', criticalRange('Guerrier', 'champion', 15), 18);
check('guerrier sans archétype = 20', criticalRange('Guerrier', null, 10), 20);

// --- Prochaine acquisition ---

check(
  'guerrier niv 1 → prochaine acquisition niv 1 (second souffle)',
  nextClassFeatureGain({ characterClass: 'Guerrier', level: 0 })?.level,
  1,
);
check(
  'guerrier niv 4 → prochaine acquisition niv 5',
  nextClassFeatureGain({ characterClass: 'Guerrier', level: 4 })?.features.map((f) => f.id),
  ['guerrier-attaque-supplementaire'],
);
check(
  'roublard niv 20 → rien',
  nextClassFeatureGain({ characterClass: 'Roublard', level: 20 }),
  null,
);

// --- Multiclassage : {{invocations}} au niveau D'OCCULTISTE (SRD) ---

// SRD : « Un prérequis de niveau pour une manifestation réfère au niveau
// d'occultiste » — le gabarit {{invocations}} suit la ligne de classe, pas le
// niveau total (Occ5/Gue10 = 3 manifestations, pas 5).
const mcOccGue = mkChar({
  characterClass: 'Occultiste',
  level: 15,
  classes: [
    { classKey: 'Occultiste', level: 5, subclassKey: null, hitDiceUsed: 0, fightingStyle: null },
    { classKey: 'Guerrier', level: 10, subclassKey: null, hitDiceUsed: 0, fightingStyle: null },
  ],
});
check(
  '{{invocations}} multiclassé Occ5/Gue10 = 3 (niveau de CLASSE)',
  renderFeatureTemplate('{{invocations}}', mcOccGue),
  '3',
);
// Mono-classe : comportement inchangé (niveau total = niveau de classe).
check(
  '{{invocations}} mono-classe Occultiste 9 = 5',
  renderFeatureTemplate('{{invocations}}', mkChar({ characterClass: 'Occultiste', level: 9 })),
  '5',
);
check(
  '{{invocations}} mono-classe Occultiste 1 = 0 (PHB 2014 : aucune manifestation au niv. 1)',
  renderFeatureTemplate('{{invocations}}', mkChar({ characterClass: 'Occultiste', level: 1 })),
  '0',
);
check(
  'manifestations Occ5/Gue10 : eldritchInvocationsCount au niveau de classe',
  eldritchInvocationsCount(5),
  3,
);

// --- Multiclassage : variables de ressource au niveau de la CLASSE propriétaire ---

// Paladin 5 / Roublard 5 (niveau total 10) : soins 5×5 = 25 (pas 50), sournoise 3d6 (pas 5d6)
const mcPalRou = mkChar({
  characterClass: 'Paladin',
  level: 10,
  classes: [
    { classKey: 'Paladin', level: 5, subclassKey: null, hitDiceUsed: 0, fightingStyle: null },
    { classKey: 'Roublard', level: 5, subclassKey: null, hitDiceUsed: 0, fightingStyle: null },
  ],
});
check(
  '{{lay_on_hands}} multiclassé Pal5/Rou5 = 25 (niveau de CLASSE, pas 50)',
  renderFeatureTemplate('{{lay_on_hands}}', mcPalRou),
  '25',
);
check(
  '{{sneak_dice}} multiclassé Pal5/Rou5 = 3d6 (niveau de CLASSE, pas 5d6)',
  renderFeatureTemplate('{{sneak_dice}}', mcPalRou),
  '3d6',
);
// Barde 3 / Guerrier 7 (niveau total 10) : dé bardique d6 (pas d10)
const mcBarGue = mkChar({
  characterClass: 'Barde',
  level: 10,
  classes: [
    { classKey: 'Barde', level: 3, subclassKey: null, hitDiceUsed: 0, fightingStyle: null },
    { classKey: 'Guerrier', level: 7, subclassKey: null, hitDiceUsed: 0, fightingStyle: null },
  ],
});
check(
  '{{bardic_die}} multiclassé Bar3/Gue7 = 1d6 (niveau de CLASSE, pas 1d10)',
  renderFeatureTemplate('{{bardic_die}}', mcBarGue),
  '1d6',
);
check(
  '{{song_die}} multiclassé Bar3/Gue7 = 1d6 (niveau de CLASSE)',
  renderFeatureTemplate('{{song_die}}', mcBarGue),
  '1d6',
);
// Mono-classe : inchangé (niveau total = niveau de classe)
check(
  '{{lay_on_hands}} mono-classe Paladin 6 = 30',
  renderFeatureTemplate('{{lay_on_hands}}', mkChar({ characterClass: 'Paladin', level: 6 })),
  '30',
);
check(
  '{{sneak_dice}} mono-classe Roublard 9 = 5d6',
  renderFeatureTemplate('{{sneak_dice}}', mkChar({ characterClass: 'Roublard', level: 9 })),
  '5d6',
);
check(
  '{{bardic_die}} mono-classe Barde 10 = 1d10',
  renderFeatureTemplate('{{bardic_die}}', mkChar({ characterClass: 'Barde', level: 10 })),
  '1d10',
);

// --- Manifestations occultes : catalogue WARLOCK_INVOCATIONS (PHB 2014) ---

const SPELLS_SEED: Array<{ srdIndex: string }> = JSON.parse(
  readFileSync(resolve('data/spells-seed.json'), 'utf8'),
);
const spellSlugs = new Set(SPELLS_SEED.map((s) => s.srdIndex));
check('manifestations : 32 entrées PHB 2014', WARLOCK_INVOCATIONS.length, 32);
check(
  'manifestations : ids uniques',
  new Set(WARLOCK_INVOCATIONS.map((i) => i.id)).size,
  WARLOCK_INVOCATIONS.length,
);
check(
  'manifestations : ids préfixés occultiste-invo-',
  WARLOCK_INVOCATIONS.every((i) => i.id.startsWith('occultiste-invo-')),
  true,
);
check(
  'manifestations : prereqLevel >= 2 quand défini',
  WARLOCK_INVOCATIONS.every((i) => i.prereqLevel === undefined || i.prereqLevel >= 2),
  true,
);
// Chaque sort référencé par un effet existe dans le catalogue spells
const refSpells = WARLOCK_INVOCATIONS.flatMap((i) =>
  i.effect?.kind === 'at-will'
    ? i.effect.spells
    : i.effect?.kind === 'free-cast'
      ? [i.effect.spell]
      : [],
);
check(
  'manifestations : sorts référencés présents dans spells-seed',
  refSpells.filter((s) => !spellSlugs.has(s)),
  [],
);
// Lance occulte : 45 m (150 ft) en PHB 2014 — pas 90 m / 300 ft (règle 2024)
check(
  'Lance occulte : portée 45 m (150 ft, PHB 2014 p.111)',
  [
    findWarlockInvocation('occultiste-invo-lance-occulte')?.description.includes('45 mètres'),
    WARLOCK_INVOCATIONS_EN['occultiste-invo-lance-occulte']?.description.includes('150 feet'),
  ],
  [true, true],
);
// Sombre présage : le sort gratuit est malédiction (bestow-curse), pas maléfice (hex)
check(
  'Sombre présage : free-cast bestow-curse (PHB 2014 p.110)',
  findWarlockInvocation('occultiste-invo-sombre-presage')?.effect,
  { kind: 'free-cast', spell: 'bestow-curse' },
);
// free-cast ⇒ compteur 1/repos long ; compteur ⇒ free-cast
check(
  'manifestations : free-cast ⇒ compteur 1/RL',
  WARLOCK_INVOCATIONS.filter(
    (i) =>
      i.effect?.kind === 'free-cast' &&
      !(i.resource && i.resource.max() === 1 && i.resource.reset === 'long'),
  ).map((i) => i.id),
  [],
);
// Prérequis vérifiés AideDD (échantillon clé des paliers) :
check(
  'Buveuse de vie : niv 12 + Lame',
  [
    WARLOCK_INVOCATIONS.find((i) => i.id === 'occultiste-invo-buveuse-de-vie')?.prereqLevel,
    WARLOCK_INVOCATIONS.find((i) => i.id === 'occultiste-invo-buveuse-de-vie')?.prereqPact,
  ],
  [12, 'lame'],
);
check(
  'Lame assoiffée : niv 5 + Lame',
  [
    WARLOCK_INVOCATIONS.find((i) => i.id === 'occultiste-invo-lame-assoiffee')?.prereqLevel,
    WARLOCK_INVOCATIONS.find((i) => i.id === 'occultiste-invo-lame-assoiffee')?.prereqPact,
  ],
  [5, 'lame'],
);
check(
  'Chaînes des Carcères : niv 15 + Chaîne',
  [
    WARLOCK_INVOCATIONS.find((i) => i.id === 'occultiste-invo-chaines-des-carceres')?.prereqLevel,
    WARLOCK_INVOCATIONS.find((i) => i.id === 'occultiste-invo-chaines-des-carceres')?.prereqPact,
  ],
  [15, 'chaine'],
);
check(
  'Livre des secrets anciens : Grimoire (pas de palier)',
  [
    WARLOCK_INVOCATIONS.find((i) => i.id === 'occultiste-invo-livre-des-secrets-anciens')
      ?.prereqLevel ?? null,
    WARLOCK_INVOCATIONS.find((i) => i.id === 'occultiste-invo-livre-des-secrets-anciens')
      ?.prereqPact ?? null,
  ],
  [null, 'grimoire'],
);
// findWarlockInvocation
check(
  'findWarlockInvocation retrouve Décharge déchirante',
  findWarlockInvocation('occultiste-invo-decharge-dechirante')?.name,
  'Décharge déchirante',
);
check('findWarlockInvocation : id inconnu → null', findWarlockInvocation('inconnu'), null);

// --- B1 : invocationIdsOf (ids de manifestations connues depuis les features) ---

const feat = (
  id: number,
  catalogId: string | null,
): Parameters<typeof invocationIdsOf>[0][number] => ({
  catalogId,
});
check(
  'invocationIdsOf : ne garde que les catalog_id de manifestations',
  invocationIdsOf([
    feat(1, 'occultiste-invo-decharge-dechirante'),
    feat(2, null),
    feat(3, 'guerrier-second-souffle'),
    feat(4, 'occultiste-invo-lance-occulte'),
    { catalogId: undefined },
  ] as any),
  ['occultiste-invo-decharge-dechirante', 'occultiste-invo-lance-occulte'],
);
check(
  'invocationIdsOf : id inconnu de catalogue → ignoré (les traits libres ne comptent pas)',
  invocationIdsOf([
    feat(5, 'occultiste-invo-tres-inconnu'),
    feat(6, 'occultiste-invo-mille-visages'),
  ]),
  ['occultiste-invo-mille-visages'],
);
check('invocationIdsOf : liste vide → []', invocationIdsOf([]), []);
check(
  'invocationIdsOf : une ligne sans catalogId (trait libre) ne casse rien',
  invocationIdsOf([{ catalogId: null }, { catalogId: 'occultiste-invo-vision-occulte' }] as any),
  ['occultiste-invo-vision-occulte'],
);

// --- B2 : Décharge déchirante (+CHA) & rayons de Décharge occulte ---

check(
  'agonizingBlastBonus : 0 sans la manifestation (CHA 16)',
  agonizingBlastBonus(mkChar({ characterClass: 'Occultiste', level: 5, charisma: 16 }), []),
  0,
);
check(
  'agonizingBlastBonus : +3 avec la manifestation (CHA 16)',
  agonizingBlastBonus(mkChar({ characterClass: 'Occultiste', level: 5, charisma: 16 }), [
    'occultiste-invo-decharge-dechirante',
  ]),
  3,
);
check(
  'agonizingBlastBonus : mod brut, pas de clamp (CHA 6 → −2)',
  agonizingBlastBonus(mkChar({ characterClass: 'Occultiste', level: 5, charisma: 6 }), [
    'occultiste-invo-decharge-dechirante',
  ]),
  -2,
);
check(
  'agonizingBlastBonus : une AUTRE manifestation ne compte pas',
  agonizingBlastBonus(mkChar({ characterClass: 'Occultiste', level: 5, charisma: 16 }), [
    'occultiste-invo-lance-occulte',
  ]),
  0,
);
check(
  'eldritchBlastRays : 1/2/3/4 aux paliers 1/5/11/17 (niveau de CLASSE)',
  [1, 4, 5, 10, 11, 16, 17, 20].map(eldritchBlastRays),
  [1, 1, 2, 2, 3, 3, 4, 4],
);

// findClassFeature étendu aux manifestations (compteurs free-cast via POST + repos)
const voleurDef = findClassFeature('occultiste-invo-voleur-des-cinq-destinees');
check(
  'findClassFeature retrouve une manifestation free-cast avec compteur',
  [
    voleurDef?.name,
    voleurDef?.resource
      ? voleurDef.resource.max(5, { str: 0, dex: 0, con: 0, int: 0, wis: 0, cha: 0 })
      : null,
    voleurDef?.resource?.reset,
  ],
  ['Voleur des cinq destinées', 1, 'long'],
);
check(
  'findClassFeature : manifestation sans compteur → resource absent',
  findClassFeature('occultiste-invo-armure-d-ombres')?.resource ?? null,
  null,
);
check(
  'findClassFeature : manifestation sans prereqLevel → niveau 2',
  findClassFeature('occultiste-invo-mille-visages')?.level,
  2,
);
// Faveurs de pacte mutex dans CLASS_FEATURES
const pactIds = [
  'occultiste-faveur-lame',
  'occultiste-faveur-chaine',
  'occultiste-faveur-grimoire',
];
check(
  'faveurs de pacte mutex : 3 traits niveau 3 dans CLASS_FEATURES.Occultiste',
  CLASS_FEATURES.Occultiste.filter((f) => pactIds.includes(f.id))
    .map((f) => f.id)
    .sort(),
  [...pactIds].sort(),
);
check(
  'faveurs de pacte mutex : niveau 3 chacune',
  CLASS_FEATURES.Occultiste.filter((f) => pactIds.includes(f.id)).every((f) => f.level === 3),
  true,
);

// --- Occultiste : arcanums mystiques & compteurs de patron (PHB 2014) ---

// PHB 2014 : Arcanum mystique — sort de niv.6 @11, niv.7 @13, niv.8 @15, niv.9 @17
check(
  'arcanum mystique : niveaux d’acquisition 11/13/15/17',
  [
    'occultiste-arcanum-6',
    'occultiste-arcanum-7',
    'occultiste-arcanum-8',
    'occultiste-arcanum-9',
  ].map((id) => findClassFeature(id)?.level),
  [11, 13, 15, 17],
);
// PHB 2014 : chaque arcanum = 1 utilisation, recharge repos LONG (1 sort par repos)
const arcanumIds = [
  'occultiste-arcanum-6',
  'occultiste-arcanum-7',
  'occultiste-arcanum-8',
  'occultiste-arcanum-9',
];
const occ20 = mkChar({ characterClass: 'Occultiste', level: 20 });
check(
  'arcanum mystique : 1 utilisation chacun, recharge repos long',
  arcanumIds.map((id) => [resourceMaxOf(id, occ20), findClassFeature(id)?.resource?.reset]),
  arcanumIds.map(() => [1, 'long']),
);
// PHB 2014 : Maître occulte @20 — 1 arcanum de niv.6 supplémentaire / repos long
check(
  'maître occulte @20 : 1 utilisation, recharge repos long',
  [
    resourceMaxOf('occultiste-maitre-occulte', occ20),
    findClassFeature('occultiste-maitre-occulte')?.resource?.reset,
  ],
  [1, 'long'],
);
// PHB 2014 : compteurs de patron — 1 utilisation, recharge SRD (court sauf mention)
const occultistePatron = (subclass: string) =>
  mkChar({ characterClass: 'Occultiste', level: 20, subclass });
check(
  'présence féerique (Archée @1) : 1 utilisation, recharge repos court',
  [
    resourceMaxOf('archfee-presence-feerique', occultistePatron('archfee')),
    findClassFeature('archfee-presence-feerique')?.resource?.reset,
  ],
  [1, 'short'],
);
check(
  'chance du ténébreux (Fiélon @6) : 1 utilisation, recharge repos court',
  [
    resourceMaxOf('fielon-chance-du-tenebreux', occultistePatron('fielon')),
    findClassFeature('fielon-chance-du-tenebreux')?.resource?.reset,
  ],
  [1, 'short'],
);
check(
  'protection entropique (Grand ancien @6) : 1 utilisation, recharge repos court',
  [
    resourceMaxOf('grand-ancien-protection-entropique', occultistePatron('grand-ancien')),
    findClassFeature('grand-ancien-protection-entropique')?.resource?.reset,
  ],
  [1, 'short'],
);
// PHB 2014 : Traversée des enfers (Fiélon @14) — 1 / repos long
check(
  'traversée des enfers (Fiélon @14) : 1 utilisation, recharge repos long',
  [
    resourceMaxOf('fielon-traversee-des-enfers', occultistePatron('fielon')),
    findClassFeature('fielon-traversee-des-enfers')?.resource?.reset,
  ],
  [1, 'long'],
);

// --- Roublard : compteurs fin de progression (PHB 2014) ---

// PHB 2014 : Coup de chance @20 — 1 utilisation, recharge repos court OU long
const roublard20 = mkChar({ characterClass: 'Roublard', level: 20 });
check(
  'coup de chance @20 : 1 utilisation, recharge repos court',
  [
    resourceMaxOf('roublard-coup-de-chance', roublard20),
    findClassFeature('roublard-coup-de-chance')?.resource?.reset,
  ],
  [1, 'short'],
);
// PHB 2014 : Voleur de sort (Escroc arcanique @17) — 1 / repos long
const escroc17 = mkChar({ characterClass: 'Roublard', level: 20, subclass: 'escroc-arcanique' });
check(
  'voleur de sort (Escroc arcanique @17) : 1 utilisation, recharge repos long',
  [
    resourceMaxOf('escroc-arcanique-voleur-de-sort', escroc17),
    findClassFeature('escroc-arcanique-voleur-de-sort')?.resource?.reset,
  ],
  [1, 'long'],
);

// --- applyRest ---

const restChar = (over: Partial<Character> = {}) =>
  mkChar({
    characterClass: 'Guerrier',
    level: 9,
    maxHp: 80,
    currentHp: 42,
    tempHp: 5,
    hitDiceUsed: 4,
    exhaustion: 1,
    deathSaveSuccesses: 2,
    deathSaveFailures: 1,
    spellSlotsUsed: [1, 0, 0, 0, 0, 0, 0, 0, 0],
    ...over,
  });
const mkFeature = (
  id: number,
  catalogId: string | null,
  cur: number,
  max: number,
  resetType: 'short' | 'long' | 'none' | null = null,
): CharacterFeature => ({
  id,
  characterId: 1,
  title: catalogId ?? `manuel-${id}`,
  category: 'class',
  description: null,
  catalogId,
  resetType,
  counterMax: max,
  counterCurrent: cur,
  sortOrder: 0,
  createdAt: '',
});

const feats = [
  mkFeature(1, 'guerrier-second-souffle', 0, 1), // court
  mkFeature(2, 'guerrier-indomptable', 0, 1), // long
];

const longRest = applyRest(restChar(), feats, { type: 'long' });
check(
  'repos long : PV au max, temp 0, tous emplacements, ½ dés, épuisement −1, mort + concentration',
  {
    hp: longRest.characterPatch.currentHp,
    temp: longRest.characterPatch.tempHp,
    slots: longRest.characterPatch.spellSlotsUsed,
    dice: longRest.characterPatch.hitDiceUsed,
    exh: longRest.characterPatch.exhaustion,
    death: [longRest.characterPatch.deathSaveSuccesses, longRest.characterPatch.deathSaveFailures],
  },
  { hp: 80, temp: 0, slots: [0, 0, 0, 0, 0, 0, 0, 0, 0], dice: 0, exh: 0, death: [0, 0] },
);
check(
  'repos long : les deux compteurs rechargés (max recalculé au niv 9)',
  longRest.featureResets.map((r) => r.featureId),
  [1, 2],
);

// Repos court : le joueur lance ses dés — l'app COMPTE les dés et applique le
// soin annoncé (aucun lancer côté serveur, fonction déterministe)
const shortRest = applyRest(restChar(), feats, {
  type: 'short',
  hitDiceSpent: 2,
  healedHp: 15,
});
check(
  'repos court : 2 dés comptés, +15 PV appliqués, second souffle rechargé mais pas Inflexible',
  {
    dice: shortRest.characterPatch.hitDiceUsed,
    hp: shortRest.characterPatch.currentHp,
    spent: shortRest.diceSpent,
    healed: shortRest.healed,
    resets: shortRest.featureResets.map((r) => r.featureId),
  },
  { dice: 6, hp: 57, spent: 2, healed: 15, resets: [1] },
);
check(
  'repos court : soin plafonné aux PV max',
  applyRest(restChar(), [], { type: 'short', hitDiceSpent: 1, healedHp: 999 }).characterPatch
    .currentHp,
  80,
);
check(
  'repos court : dés sans soin annoncé → compteur seul, PV intacts',
  (() => {
    const r = applyRest(restChar(), [], { type: 'short', hitDiceSpent: 1 });
    return { dice: r.characterPatch.hitDiceUsed, hp: r.characterPatch.currentHp, healed: r.healed };
  })(),
  { dice: 5, hp: undefined, healed: 0 },
);

const pactChar = mkChar({
  characterClass: 'Occultiste',
  level: 5,
  pactSlotsUsed: [0, 2, 0, 0, 0, 0, 0, 0, 0],
});
const pactRest = applyRest(pactChar, [], { type: 'short' });
check(
  'occultiste : repos court restaure le POOL DE PACTE (séparé)',
  pactRest.characterPatch.pactSlotsUsed,
  [0, 0, 0, 0, 0, 0, 0, 0, 0],
);

// Non-pacte : un repos court ne restaure PAS les emplacements
const wizardChar = mkChar({
  characterClass: 'Magicien',
  level: 5,
  spellSlotsUsed: [2, 1, 0, 0, 0, 0, 0, 0, 0],
});
const wizardRest = applyRest(wizardChar, [], { type: 'short' });
check(
  'magicien : repos court ne touche pas aux emplacements',
  wizardRest.characterPatch.spellSlotsUsed,
  undefined,
);

// --- Traits manuels : cases « repos court / repos long » ---

const manual = [
  mkFeature(10, null, 0, 3, 'short'), // capacité maison, repos court
  mkFeature(11, null, 0, 2, 'long'), // capacité maison, repos long
  mkFeature(12, null, 0, 5, null), // rechargement manuel uniquement
];
const manualShort = applyRest(restChar(), manual, { type: 'short' });
check(
  'trait manuel « court » rechargé au repos court, « long » et « aucun » ignorés',
  manualShort.featureResets.map((r) => r.featureId),
  [10],
);
check('trait manuel « court » : restauré à son max stocké (3/3)', manualShort.featureResets[0], {
  featureId: 10,
  counterMax: 3,
  counterCurrent: 3,
});
const manualLong = applyRest(restChar(), manual, { type: 'long' });
check(
  'repos long : « court » et « long » rechargés, « aucun » toujours ignoré',
  manualLong.featureResets.map((r) => r.featureId),
  [10, 11],
);

// --- Data : Corps immortel du Druide @18 (RAW) ---
check(
  'druide Corps immortel @18 (RAW, pas 15)',
  findClassFeature('druide-corps-immortel')?.level,
  18,
);

// --- Druide : Forme sauvage (PHB 2014) ---

// PHB 2014 : CR max 1/4 @2, 1/2 @4, 1 @8
check(
  'forme sauvage : CR max 1/4 @2, 1/2 @4, 1 @8 (PHB 2014)',
  [2, 4, 8].map((lv) => wildShapeMaxCR(lv)),
  [0.25, 0.5, 1],
);
// PHB 2014 : Cercle de la Lune — CR = ⌊niv/3⌋, minimum 1
check(
  'forme sauvage Lune : CR ⌊niv/3⌋ min 1 (@3=1, @6=2, @9=3, @20=6)',
  [3, 6, 9, 20].map((lv) => wildShapeMaxCR(lv, 'lune')),
  [1, 2, 3, 6],
);
// PHB 2014 : nage possible dès le niv 4 (pas avant, sauf Lune dès le début
// pour les formes terrestres — la limite ici est la règle générale @4)
check(
  'forme sauvage : nage interdite @3, possible @4',
  [wildShapeCanSwim(3), wildShapeCanSwim(4)],
  [false, true],
);
// PHB 2014 : vol possible dès le niv 8
check(
  'forme sauvage : vol interdit @7, possible @8',
  [wildShapeCanFly(7), wildShapeCanFly(8)],
  [false, true],
);
// PHB 2014 : durée = ⌊niv/2⌋ heures (minimum 1)
check(
  'forme sauvage : durée ⌊niv/2⌋ h (@2=1, @6=3, @20=10)',
  [wildShapeDurationHours(2), wildShapeDurationHours(6), wildShapeDurationHours(20)],
  [1, 3, 10],
);
// ⚠ ÉCART SRD 2014 — bug candidat, NON corrigé (périmètre tests) : le SRD 5.1
// (Natural Recovery) autorise la Récupération naturelle LORS d'un repos court
// mais « you can't use this feature again until you finish a long rest » —
// soit max 1 entre deux repos LONGS. Le catalogue (reset 'short') recharge le
// compteur à CHAQUE repos court, ce qui autorise plusieurs emplois par jour.
// Le check épingle la valeur ACTUELLE pour rendre l'écart visible.
const druideRN = mkChar({ characterClass: 'Druide', level: 2, druidCircle: 'terre' });
const rnDejaUtilisee = () => [mkFeature(30, 'terre-recuperation-naturelle', 1, 1)];
// SRD 5.1 : utilisable LORS d'un repos court, une seule fois entre deux repos
// longs (« You can't use this feature again until you finish a long rest ») —
// correction 2026-11 (l'ancien reset 'short' permettait plusieurs emplois/jour).
check(
  'récupération naturelle : recharge repos long (SRD 5.1)',
  [
    findClassFeature('terre-recuperation-naturelle')?.resource?.reset,
    applyRest(druideRN, rnDejaUtilisee(), { type: 'short' }).featureResets.length,
    applyRest(druideRN, rnDejaUtilisee(), { type: 'short' }).featureResets.length,
    applyRest(druideRN, rnDejaUtilisee(), { type: 'long' }).featureResets.length,
  ],
  ['long', 0, 0, 1],
);

// --- Choix du joueur vs règle SRD du catalogue (le catalogue pré-remplit, le joueur décide) ---

// Recharge effective : null = règle SRD au niveau actuel (bardique 'long' < niv. 5)
check(
  'effectiveReset : Inspiration bardique suit le catalogue (long @3, short @5)',
  [
    effectiveFeatureReset({ catalogId: 'barde-inspiration-bardique', resetType: null }, 3),
    effectiveFeatureReset({ catalogId: 'barde-inspiration-bardique', resetType: null }, 5),
  ],
  ['long', 'short'],
);
check(
  'effectiveReset : le choix du joueur prime (override none/short)',
  [
    effectiveFeatureReset({ catalogId: 'barde-inspiration-bardique', resetType: 'none' }, 10),
    effectiveFeatureReset({ catalogId: 'moine-ki', resetType: 'long' }, 10),
    effectiveFeatureReset({ catalogId: null, resetType: null }, 10),
  ],
  ['none', 'long', null],
);

// Restauration arcanique (magicien) : 1×/jour après un repos court (PHB 2014 p.114)
check(
  'effectiveReset : Restauration arcanique recharge au repos court',
  [
    findClassFeature('magicien-recuperation-arcanique')?.resource?.reset,
    effectiveFeatureReset({ catalogId: 'magicien-recuperation-arcanique', resetType: null }, 1),
  ],
  ['short', 'short'],
);

// --- Magicien : compteurs des écoles (PHB 2014) ---
// Un compteur par capacité limitée : 1 utilisation au palier SRD, recharge SRD.
const magicienEcole = (subclass: string, level: number) =>
  mkChar({ characterClass: 'Magicien', level, subclass });
// PHB 2014 : Protection arcanique (Abjuration @2) — 1 / repos long
check(
  'protection arcanique @2 : 1 utilisation, recharge repos long',
  [
    resourceMaxOf('abjuration-protection-arcanique', magicienEcole('abjuration', 2)),
    findClassFeature('abjuration-protection-arcanique')?.resource?.reset,
  ],
  [1, 'long'],
);
// PHB 2014 : Double illusoire (Illusion @10) — 1 / repos court
check(
  'double illusoire @10 : 1 utilisation, recharge repos court',
  [
    resourceMaxOf('illusion-double-illusoire', magicienEcole('illusion', 10)),
    findClassFeature('illusion-double-illusoire')?.resource?.reset,
  ],
  [1, 'short'],
);
// PHB 2014 : Permutation (Invocation @6) — 1 / repos long
check(
  'permutation @6 : 1 utilisation, recharge repos long',
  [
    resourceMaxOf('invocation-permutation', magicienEcole('invocation', 6)),
    findClassFeature('invocation-permutation')?.resource?.reset,
  ],
  [1, 'long'],
);
// PHB 2014 : Métamorphe (Transmutation @10) — 1 / repos court
check(
  'métamorphe @10 : 1 utilisation, recharge repos court',
  [
    resourceMaxOf('transmutation-metamorphe', magicienEcole('transmutation', 10)),
    findClassFeature('transmutation-metamorphe')?.resource?.reset,
  ],
  [1, 'short'],
);
// PHB 2014 : Maître transmutateur (Transmutation @14) — 1 / repos long
check(
  'maître transmutateur @14 : 1 utilisation, recharge repos long',
  [
    resourceMaxOf('transmutation-maitre-transmutateur', magicienEcole('transmutation', 14)),
    findClassFeature('transmutation-maitre-transmutateur')?.resource?.reset,
  ],
  [1, 'long'],
);

// Récupération naturelle (cercle de la Terre) : SRD 5.1 — utilisable à l'occasion
// d'un repos court, une seule fois entre deux repos longs (l'app suit le SRD,
// diverge du PHB 2014 « short or long » — même politique que Plénitude physique).
check(
  'effectiveReset : Récupération naturelle recharge au repos long (SRD 5.1)',
  [
    findClassFeature('terre-recuperation-naturelle')?.resource?.reset,
    effectiveFeatureReset({ catalogId: 'terre-recuperation-naturelle', resetType: null }, 2),
    findClassFeature('terre-recuperation-naturelle')?.description.includes(
      'impossible avant un repos long',
    ),
  ],
  ['long', 'long', true],
);

// Override 'long' sur un trait de catalogue dont la règle SRD est 'short'
// (Second souffle) : le repos court ne le recharge PLUS, le repos long si.
const overridden = [
  ...feats, // 1: second souffle (SRD court), 2: Inflexible (SRD long)
  mkFeature(20, 'guerrier-second-souffle', 0, 1, 'long'), // n'écrase pas : id distinct
];
const overrideShort = applyRest(restChar(), overridden, { type: 'short' });
check(
  'override long sur Second souffle : ignoré au repos court',
  overrideShort.featureResets.map((r) => r.featureId),
  [1], // seul le Second souffle SRD (id 1) est rechargé ; l'override (20) non
);
const overrideLong = applyRest(restChar(), overridden, { type: 'long' });
check(
  'override long sur Second souffle : rechargé au repos long',
  overrideLong.featureResets.map((r) => r.featureId).includes(20),
  true,
);

// Override 'none' : jamais rechargé, même au repos long
const banned = applyRest(restChar(), [mkFeature(21, 'moine-ki', 0, 5, 'none')], {
  type: 'long',
});
check('override none : jamais rechargé (même repos long)', banned.featureResets.length, 0);

// Override sur un trait de catalogue : la formule SRD du max reste appliquée
// (Imposition des mains niv 6 → 30 PV, rechargés au repos court grâce à l'override)
const layOnHands = mkFeature(
  22,
  'paladin-imposition-des-mains',
  0,
  35, // max stocké volontairement faux : la formule doit gagner
  'short',
);
const lohRest = applyRest(mkChar({ characterClass: 'Paladin', level: 6 }), [layOnHands], {
  type: 'short',
});
check(
  'override + formule : Imposition des mains override court, max recalculé à 30',
  lohRest.featureResets[0],
  { featureId: 22, counterMax: 30, counterCurrent: 30 },
);

// Régression bardique : la règle SRD (long → court au niv. 5) s'applique sans override
const bardic5 = applyRest(
  mkChar({ characterClass: 'Barde', level: 5, charisma: 18 }),
  [mkFeature(23, 'barde-inspiration-bardique', 0, 4)],
  { type: 'short' },
);
check('bardique niv 5 : rechargée au repos court (palier SRD)', bardic5.featureResets.length, 1);
const bardic3 = applyRest(
  mkChar({ characterClass: 'Barde', level: 3, charisma: 18 }),
  [mkFeature(24, 'barde-inspiration-bardique', 0, 4)],
  { type: 'short' },
);
check('bardique niv 3 : PAS rechargée au repos court', bardic3.featureResets.length, 0);

// --- Couverture complète & placeholders (passe AideDD par agent) ---

// Wiring des colonnes dédiées : domaines/serments/cercles alimentent le catalogue
check(
  'Clerc/Vie @8 voit la Frappe divine du domaine',
  featuresForCharacter({ characterClass: 'Clerc', divineDomain: 'vie', level: 8 }).some(
    (f) => f.id === 'vie-frappe-divine',
  ),
  true,
);
check(
  'Paladin/Vengeance @20 voit l’Ange de la vengeance',
  featuresForCharacter({ characterClass: 'Paladin', sacredOath: 'vengeance', level: 20 }).some(
    (f) => f.id === 'paladin-ange-vengeance',
  ),
  true,
);
check(
  'Artificier/Artilleur @3 voit le Canon occulte',
  featuresForCharacter({ characterClass: 'Artificier', subclass: 'artilleur', level: 3 }).some(
    (f) => f.id === 'artilleur-canon-occulte',
  ),
  true,
);

// Placeholders : aucune description de catalogue ne laisse de {{...}} non rendu
// pour sa classe (les {{save_dc}} sont réservés aux classes à incantation —
// les non-lanceurs portent la formule littérale « 8 + {{prof}} + mod »).
const RENDER_CLASSES: Array<[string, Record<string, unknown>]> = [
  ['Artificier', { subclass: 'alchimiste', intelligence: 16 }],
  ['Barbare', { subclass: 'berserker', charisma: 12 }],
  ['Barde', { subclass: 'savoir', charisma: 14 }],
  ['Clerc', { divineDomain: 'tempete', wisdom: 14 }],
  ['Druide', { druidCircle: 'lune', wisdom: 14 }],
  ['Ensorceleur', { subclass: 'draconique', charisma: 14 }],
  ['Guerrier', { subclass: 'maitre-de-guerre', strength: 16 }],
  ['Magicien', { subclass: 'evocation', intelligence: 16 }],
  ['Moine', { subclass: 'main-ouverte', wisdom: 14 }],
  ['Occultiste', { subclass: 'fielon', charisma: 14 }],
  ['Paladin', { sacredOath: 'vengeance', charisma: 14 }],
  ['Rôdeur', { subclass: 'chasseur', wisdom: 14 }],
  ['Roublard', { subclass: 'assassin', dexterity: 16 }],
];
const mkRenderChar = (cls: string, over: Record<string, unknown>): Character =>
  mkChar({ characterClass: cls, ...over });
for (const [cls, over] of RENDER_CLASSES) {
  const ch = mkRenderChar(cls, over);
  const all = featuresForCharacter(ch as never);
  const unrendered: string[] = [];
  for (const f of all) {
    const rendered = renderFeatureTemplate(f.description, ch);
    const leftover = rendered.match(/\{\{[^}]+\}\}/g);
    if (leftover) unrendered.push(`${f.id}: ${leftover.join(',')}`);
  }
  check(`placeholders rendus — ${cls} (${all.length} capacités)`, unrendered, []);
}

// --- Ressources partagées : un compteur, plusieurs utilisations ---
// `pool` = id du catalogue de la capacité dont le COMPTEUR sert de réserve à
// l'utilisation. Le catalogue fait foi pour la liaison ; Survie n'a rien à
// migrer sur les fiches existantes (groupFeaturePools dérive tout).
const EVERY_FEATURE: ClassFeatureDef[] = [
  ...Object.values(CLASS_FEATURES).flat(),
  ...Object.values(CLASS_SUBCLASSES)
    .flat()
    .flatMap((s) => s.features),
];
const poolUses = EVERY_FEATURE.filter((f) => f.pool !== undefined);
check(
  'ressources partagées : 34 utilisations taguées (28 d’origine + canon occulte 4 + défenseur d’acier 2)',
  poolUses.length,
  34,
);
const POOL_SIZES: Record<string, number> = {
  'clerc-canalisation-divine': 11,
  'paladin-canalisation-divine': 3,
  'moine-ki': 7,
  'ensorceleur-source-de-magie': 4,
  'barde-inspiration-bardique': 2,
  'barbare-rage': 1,
  'artilleur-canon-occulte': 4,
  'forgeron-defenseur-acier': 2,
};
for (const [poolId, size] of Object.entries(POOL_SIZES)) {
  check(
    `ressources partagées : ${poolId} porte ${size} utilisations`,
    poolUses.filter((f) => f.pool === poolId).length,
    size,
  );
  check(
    `ressources partagées : ${poolId} existe et porte un compteur`,
    !!findClassFeature(poolId)?.resource,
    true,
  );
}
check(
  'ressources partagées : chaque utilisation pointe vers un porteur à compteur',
  poolUses.filter((f) => !findClassFeature(f.pool as string)?.resource).map((f) => f.id),
  [],
);
check(
  'ressources partagées : aucune utilisation ne porte son propre compteur',
  poolUses.filter((f) => f.resource).map((f) => f.id),
  [],
);
check(
  'ressources partagées : les récupérations ne sont pas des utilisations',
  [
    'moine-perfection-de-soi',
    'ensorceleur-restauration-sorciere',
    'barde-inspiration-superieure',
    'moine-frappes-de-ki',
  ].filter((id) => findClassFeature(id)?.pool !== undefined),
  [],
);

// groupFeaturePools : la jointure pure (porteurs = lignes à compteur ; lien
// manuel d'abord, sinon `pool` du catalogue ; orphelines omises).
const mkPoolRow = (
  id: number,
  catalogId: string | null,
  counterMax: number | null,
  poolOwnerId?: number,
) => ({ id, catalogId, counterMax, poolOwnerId });
const pools = groupFeaturePools([
  mkPoolRow(1, 'clerc-canalisation-divine', 2),
  mkPoolRow(2, 'lumiere-conduit-radiance', null),
  mkPoolRow(3, null, null, 1),
  mkPoolRow(4, 'clerc-renvoi-morts-vivants', null),
  mkPoolRow(5, 'moine-ki', 5),
  mkPoolRow(6, 'clerc-renvoi-morts-vivants', 3),
  mkPoolRow(7, 'savoir-mots-cinglants', null),
  mkPoolRow(8, null, null, 99),
]);
check(
  'groupFeaturePools : porteur 1 → 2 utilisations catalogue + 1 manuelle, dans l’ordre des lignes',
  pools.get(1)?.map((u) => u.id),
  [2, 3, 4],
);
check('groupFeaturePools : porteur sans utilisation absent de la carte', pools.has(5), false);
check(
  'groupFeaturePools : une ligne à compteur n’est jamais une utilisation',
  [...pools.values()].flat().some((u) => u.id === 6),
  false,
);
check(
  'groupFeaturePools : utilisation sans porteur (catalogue ou lien mort) omise',
  [...pools.values()].flat().filter((u) => u.id === 7 || u.id === 8).length,
  0,
);

// --- Artificier — automatisations (sorts de spécialité, Forgeron de guerre,
// expertise au niveau de classe, imprégnations, effets moteur, gabarits) ---

// Sorts de spécialité : la même mécanique que domaine / cercle / serment.
check(
  'sorts d’alchimiste @3 : niveau 1 seulement',
  bonusPreparedSpells('Artificier', 'alchimiste', 3),
  [{ level: 1, names: ['Healing Word', 'Ray of sickness'] }],
);
check(
  'sorts d’alchimiste : paliers 5/9/13/17 → 2/3/4/5 groupes',
  [5, 9, 13, 17].map((lv) => bonusPreparedSpells('Artificier', 'alchimiste', lv).length),
  [2, 3, 4, 5],
);
check(
  'sorts de spécialité : sous-classe inconnue ou absente → rien',
  [bonusPreparedSpells('Artificier', 'armurier', 20), bonusPreparedSpells('Artificier', null, 20)],
  [[], []],
);
check(
  'sorts d’artilleur @9 : boule de feu et mur de vent (niveau 3)',
  bonusPreparedSpells('Artificier', 'artilleur', 9)[2]?.names,
  ['Fireball', 'Wind Wall'],
);
// Chaque nom de la table existe au catalogue, au niveau de sort annoncé — ces sorts
// sont des sorts d'artificier POUR le personnage : ils ne figurent pas forcément
// sur la liste générale (Boule de feu n'y est pas), la route les trouve par nom.
const seedSpells = JSON.parse(
  readFileSync(resolve(import.meta.dirname, '../data/spells-seed.json'), 'utf8'),
) as Array<{ name: string; level: number; classes: string[] }>;
const seedByName = new Map(seedSpells.map((s) => [s.name.toLowerCase(), s]));
const specialistRows: string[] = [];
for (const spec of ARTIFICER_SPECIALISTS) {
  for (const [lvl, names] of Object.entries(spec.spells)) {
    for (const name of names) {
      const row = seedByName.get(name.toLowerCase());
      if (!row) specialistRows.push(`${spec.key}: absent du seed — ${name}`);
      else if (row.level !== Number(lvl))
        specialistRows.push(`${spec.key}: niveau ${row.level} ≠ ${lvl} — ${name}`);
    }
  }
}
check('sorts de spécialité : 30 présents au seed, au bon niveau', specialistRows, []);
check(
  'liste de sorts d’artificier : 89 sorts étiquetés (page AideDD + Convocation d’artificiel)',
  seedSpells.filter((s) => s.classes.includes('Artificier')).length,
  89,
);

// Forgeron de guerre : Apte au combat (3) + Attaque supplémentaire (5).
const smith = (level: number, over: Partial<Character> = {}) =>
  mkChar({ characterClass: 'Artificier', level, subclass: 'forgeron-de-guerre', ...over });
check(
  'forgeron de guerre : attaque supplémentaire @5 (pas @4, pas les autres spécialités)',
  [
    extraAttacksOf(smith(5)),
    extraAttacksOf(smith(4)),
    extraAttacksOf(mkChar({ characterClass: 'Artificier', level: 5, subclass: 'alchimiste' })),
    extraAttacksOf(mkChar({ characterClass: 'Artificier', level: 20 })),
  ],
  [2, 1, 1, 1],
);
check(
  'forgeron de guerre : armes de guerre @3 (pas @2, pas les autres spécialités)',
  [
    effectiveWeaponProficiencies(smith(3)).martial,
    effectiveWeaponProficiencies(smith(2)).martial,
    effectiveWeaponProficiencies(
      mkChar({ characterClass: 'Artificier', level: 3, subclass: 'alchimiste' }),
    ).martial,
  ],
  [true, false, false],
);
const smithSword = {
  category: 'weapon',
  name: 'Longsword +1',
  nameFr: 'Épée longue +1',
  rarity: 'uncommon',
  magicBonus: 1,
  damageDice: '1d8',
  damageType: 'slashing',
  properties: ['versatile'],
};
const smithMundane = {
  ...smithSword,
  name: 'Longsword',
  nameFr: 'Épée longue',
  rarity: 'none',
  magicBonus: 0,
};
const smithStats = computeWeaponStats(smithSword, smith(5, { intelligence: 16 }));
check(
  'forgeron de guerre : arme magique → Intelligence (attaque et dégâts)',
  [smithStats?.ability, smithStats?.attackBonus, smithStats?.damageStr, smithStats?.proficient],
  ['intelligence', 7, '1d8+4', true],
);
check(
  'forgeron de guerre : arme ordinaire → Force',
  computeWeaponStats(smithMundane, smith(5, { intelligence: 16 }))?.ability,
  'strength',
);
check(
  'forgeron de guerre : INT ne remplace que si elle est meilleure (INT 8, FOR 16)',
  computeWeaponStats(smithSword, smith(5, { intelligence: 8, strength: 16 }))?.ability,
  'strength',
);
// Le remplacement porte sur l'attaque ET les dégâts : un gabarit « +DEX »
// (arme finesse ou à distance) suit l'Intelligence retenue, comme « +FOR ».
const smithRapier = {
  ...smithSword,
  name: 'Rapier +1',
  nameFr: 'Rapière +1',
  damageDice: '1d8+DEX+magie',
  properties: ['finesse'],
};
const smithFencer = smith(5, { intelligence: 18, dexterity: 12 });
check(
  'forgeron de guerre : un gabarit « +DEX » suit l’Intelligence retenue (attaque et dégâts)',
  [
    computeWeaponStats(smithRapier, smithFencer)?.ability,
    computeWeaponStats(smithRapier, smithFencer)?.attackBonus,
    computeWeaponStats(smithRapier, smithFencer)?.damageStr,
    // L'arme ORDINAIRE de la même fiche garde sa Dextérité.
    computeWeaponStats(
      {
        ...smithRapier,
        name: 'Rapier',
        nameFr: 'Rapière',
        rarity: 'none',
        magicBonus: 0,
        damageDice: '1d8+DEX',
      },
      smithFencer,
    )?.damageStr,
  ],
  ['intelligence', 8, '1d8+5', '1d8+1'],
);
check(
  'alchimiste : arme magique → Force (pas d’Apte au combat)',
  computeWeaponStats(
    smithSword,
    mkChar({ characterClass: 'Artificier', level: 5, subclass: 'alchimiste', intelligence: 16 }),
  )?.ability,
  'strength',
);

// Expertise de l'outillage : niveau D'ARTIFICIER, pas classe de départ + total.
const classLines = (cleric: number, artificier: number) => [
  { classKey: 'Clerc', level: cleric },
  { classKey: 'Artificier', level: artificier },
];
check(
  'expertise de l’outillage : Clerc 5/Artificier 6 → oui ; Artificier 1/Clerc 9 → non ; Artificier 6 → oui',
  [
    hasAutomaticToolExpertise(
      mkChar({ characterClass: 'Clerc', level: 11, classes: classLines(5, 6) }),
    ),
    hasAutomaticToolExpertise(
      mkChar({ characterClass: 'Artificier', level: 10, classes: classLines(9, 1) }),
    ),
    hasAutomaticToolExpertise(mkChar({ characterClass: 'Artificier', level: 6 })),
    hasAutomaticToolExpertise(mkChar({ characterClass: 'Artificier', level: 5 })),
  ],
  [true, false, true, false],
);

// Gabarits : modificateur sans signe, variables artificier, aucun double signe.
const tplChar = mkChar({ characterClass: 'Artificier', level: 9, intelligence: 16 });
const PACT_BOONS_ELSEWHERE = [
  'occultiste-faveur-lame',
  'occultiste-faveur-chaine',
  'occultiste-faveur-grimoire',
];
check(
  'gabarits : {{int_mod:abs}} sans signe, {{int_mod}} signé, save:/skill: intacts',
  [
    renderFeatureTemplate('1d8+{{int_mod:abs}} / {{int_mod}}', tplChar),
    renderFeatureTemplate('{{save:int}} {{skill:perception}} {{inconnu}}', tplChar),
  ],
  ['1d8+3 / +3', '+3 +0 {{inconnu}}'],
);
check(
  'gabarits artificier : stockage 6, canon 45, défenseur 50 (niv. 9, INT 16)',
  renderFeatureTemplate('{{stored_spell_uses}} {{cannon_hp}} {{defender_hp}}', tplChar),
  '6 45 50',
);
// L'homoncule suit le niveau D'ARTIFICIER : {{level}} (niveau total) donnait
// 1 + mod INT + 10 à un Artificier 2/Magicien 8 au lieu de 1 + mod INT + 2.
check(
  'gabarits artificier : PV de l’homoncule = 1 + mod INT + niveau d’artificier (pas le total)',
  [
    renderFeatureTemplate('{{homunculus_hp}}', tplChar),
    renderFeatureTemplate(
      '{{homunculus_hp}}',
      mkChar({
        characterClass: 'Artificier',
        level: 10,
        intelligence: 18,
        classes: [
          { classKey: 'Artificier', level: 2 },
          { classKey: 'Magicien', level: 8 },
        ],
      }),
    ),
  ],
  ['13', '7'],
);
const doubled: string[] = [];
for (const [cls, list] of Object.entries(CLASS_FEATURES)) {
  for (const f of list) {
    const out = renderFeatureTemplate(f.description, mkChar({ characterClass: cls, level: 20 }));
    if (/\+\+|× [+-]/.test(out)) doubled.push(f.id);
  }
}
for (const [cls, subs] of Object.entries(CLASS_SUBCLASSES)) {
  for (const sub of subs) {
    for (const f of sub.features) {
      const out = renderFeatureTemplate(
        f.description,
        mkChar({ characterClass: cls, level: 20, subclass: sub.key }),
      );
      if (/\+\+|× [+-]/.test(out)) doubled.push(f.id);
    }
  }
}
check('gabarits : aucun double signe dans tout le catalogue', doubled, []);

// Imprégnations : catalogue, paliers, bonus, correspondance EN.
check(
  'imprégnations : 10 entrées, ids uniques, préfixe artificier-imp-',
  [ARTIFICER_INFUSIONS.length, new Set(ARTIFICER_INFUSIONS.map((i) => i.id)).size],
  [10, 10],
);
check(
  'imprégnations : chaque id a sa version anglaise (nom + description)',
  ARTIFICER_INFUSIONS.filter((i) => !ARTIFICER_INFUSIONS_EN[i.id]?.name?.trim()).map((i) => i.id),
  [],
);
check(
  'imprégnations : bonus +1, +2 au niveau 10 pour les « améliorées » seulement',
  [
    infusionBonusAt(findArtificerInfusion('artificier-imp-arme-amelioree')?.effect, 3),
    infusionBonusAt(findArtificerInfusion('artificier-imp-arme-amelioree')?.effect, 10),
    infusionBonusAt(findArtificerInfusion('artificier-imp-arme-boomerang')?.effect, 20),
    infusionBonusAt(findArtificerInfusion('artificier-imp-bouclier-repulsif')?.effect, 20),
    infusionBonusAt(findArtificerInfusion('artificier-imp-serviteur-homoncule')?.effect, 20),
    infusionBonusAt(undefined, 20),
  ],
  [1, 2, 1, 1, 0, 0],
);
check(
  'imprégnations : prérequis niveau 6 ×4, répétable = Réplique d’objet magique seule',
  [
    ARTIFICER_INFUSIONS.filter((i) => i.prereqLevel === 6)
      .map((i) => i.id)
      .sort(),
    ARTIFICER_INFUSIONS.filter((i) => i.repeatable).map((i) => i.id),
  ],
  [
    [
      'artificier-imp-arme-radiante',
      'artificier-imp-armure-resistante',
      'artificier-imp-bottes-du-sentier-sinueux',
      'artificier-imp-bouclier-repulsif',
    ],
    ['artificier-imp-replique-d-objet-magique'],
  ],
);
check(
  'imprégnations : résolues par le catalogue de traits (niveau 2, sans compteur, classe Artificier)',
  [
    findClassFeature('artificier-imp-arme-amelioree')?.level,
    findClassFeature('artificier-imp-arme-amelioree')?.resource,
    findClassFeatureClass('artificier-imp-arme-amelioree'),
    isArtificerInfusionId('artificier-imp-arme-amelioree'),
    isArtificerInfusionId('occultiste-invo-armure-d-ombres'),
  ],
  [2, undefined, 'Artificier', true, false],
);

// Effets moteur : lancers gratuits au compteur du trait, sort stocké, table d'élixir.
check(
  'effets : restauration partielle gratuite (Alchimiste 9), sort stocké (niv. 11)',
  [
    findClassFeature('alchimiste-ingredients-revigorants')?.effects,
    findClassFeature('artificier-objet-receptacle')?.effects,
  ],
  [[{ kind: 'free-cast', spell: 'lesser-restoration' }], [{ kind: 'stored-spell' }]],
);
// Maîtrise chimique (AideDD) : « une fois que vous avez lancé l'un ou l'autre de
// ces sorts avec cette capacité, vous ne pouvez plus lancer ce sort de cette
// manière avant d'avoir terminé un repos long » — un lancer PAR sort : deux
// compteurs de 1, jamais une réserve partagée de 2.
check(
  'maîtrise chimique : capacité passive sans compteur, un compteur de 1 par sort (TCE)',
  [
    findClassFeature('alchimiste-maitrise-chimique')?.resource ?? null,
    findClassFeature('alchimiste-maitrise-chimique')?.effects ?? null,
    findClassFeature('alchimiste-maitrise-chimique-restauration')?.effects,
    resourceMaxOf('alchimiste-maitrise-chimique-restauration', tplChar),
    findClassFeature('alchimiste-maitrise-chimique-restauration')?.resource?.reset,
    findClassFeature('alchimiste-maitrise-chimique-guerison')?.effects,
    resourceMaxOf('alchimiste-maitrise-chimique-guerison', tplChar),
  ],
  [
    null,
    null,
    [{ kind: 'free-cast', spell: 'greater-restoration' }],
    1,
    'long',
    [{ kind: 'free-cast', spell: 'heal' }],
    1,
  ],
);
// Catalogue anglais : chaque capacité a sa version anglaise (les faveurs de pacte
// sont traduites dans warlockInvocations.en.ts). Le générateur lit id / level /
// name à la suite : une ligne `pool:` entre level et name doit passer aussi.
// Les entrées hors 5e.tools (canon occulte, défenseur d'acier, maîtrise chimique)
// ont UNE source, lue par le générateur et par ce contrôle : le catalogue généré
// doit la porter à l'identique, sinon la prochaine régénération l'écraserait.
const HAND_WRITTEN_EN = JSON.parse(
  readFileSync(
    resolve(import.meta.dirname, '../scripts/i18n/class-features-en.handwritten.json'),
    'utf8',
  ),
) as Record<string, { name: string; description: string }>;
check(
  'catalogue EN : les entrées hors 5e.tools du générateur sont portées à l’identique',
  Object.keys(HAND_WRITTEN_EN).filter(
    (id) => JSON.stringify(CLASS_FEATURES_EN[id]) !== JSON.stringify(HAND_WRITTEN_EN[id]),
  ),
  [],
);
check(
  'catalogue EN : chaque capacité du catalogue a sa version anglaise',
  EVERY_FEATURE.map((f) => f.id).filter(
    (id) => !CLASS_FEATURES_EN[id] && !PACT_BOONS_ELSEWHERE.includes(id),
  ),
  [],
);
check(
  'élixir expérimental : table d6 de 6 lignes rendables',
  [
    findClassFeature('alchimiste-elixir-experimental')?.rollTable?.die,
    (findClassFeature('alchimiste-elixir-experimental')?.rollTable?.rows ?? []).map((r) =>
      renderFeatureTemplate(r, tplChar),
    )[0],
  ],
  [6, 'Soins : le buveur regagne 2d4+3 PV.'],
);

// Feuille d'incantation : aperçus de spécialité (Artilleur 5, Alchimiste 5),
// bonus du focaliseur imprégné, table d'élixir, éligibilité des objets.
const specialist = (subclass: string, level: number, intelligence = 16): Character =>
  mkChar({ characterClass: 'Artificier', level, subclass, intelligence });
const artificerSpell = ['Artificier', 'Magicien'];
check(
  'arme à feu arcanique : 1d8 sur un sort d’artificier (Artilleur 5+), rien avant 5 ni hors artificier',
  [
    arcaneFirearmDie(specialist('artilleur', 5), artificerSpell, 'Artificier'),
    arcaneFirearmDie(specialist('artilleur', 4), artificerSpell, 'Artificier'),
    arcaneFirearmDie(specialist('artilleur', 5), artificerSpell, null),
    arcaneFirearmDie(specialist('artilleur', 5), ['Magicien'], 'Magicien'),
    arcaneFirearmDie(specialist('alchimiste', 5), artificerSpell, 'Artificier'),
    arcaneFirearmDie(
      mkChar({ characterClass: 'Magicien', level: 10, subclass: 'artilleur' }),
      artificerSpell,
      null,
    ),
  ],
  [8, 0, 8, 0, 0, 0],
);
check(
  'érudit alchimique : mod INT (min +1) aux soins et dégâts acide/feu/nécrotique/poison, rien ailleurs',
  [
    alchemicalSavantBonus(specialist('alchimiste', 5), artificerSpell, 'Artificier', {
      healing: true,
    }),
    alchemicalSavantBonus(specialist('alchimiste', 5), artificerSpell, 'Artificier', {
      healing: false,
      damageTypeEn: 'fire',
    }),
    alchemicalSavantBonus(specialist('alchimiste', 5), artificerSpell, 'Artificier', {
      healing: false,
      damageTypeEn: 'necrotic',
    }),
    alchemicalSavantBonus(specialist('alchimiste', 5), artificerSpell, 'Artificier', {
      healing: false,
      damageTypeEn: 'thunder',
    }),
    alchemicalSavantBonus(specialist('alchimiste', 5), artificerSpell, 'Artificier', {
      healing: false,
    }),
    alchemicalSavantBonus(specialist('alchimiste', 5, 8), artificerSpell, 'Artificier', {
      healing: true,
    }),
    alchemicalSavantBonus(specialist('alchimiste', 4), artificerSpell, 'Artificier', {
      healing: true,
    }),
    alchemicalSavantBonus(specialist('alchimiste', 5), ['Magicien'], 'Magicien', { healing: true }),
  ],
  [3, 3, 3, 0, 0, 1, 0, 0],
);
check(
  'aperçu de dégâts : la clé anglaise du type sert l’érudit alchimique',
  spellDamageAtLevel(
    {
      level: 0,
      damageJson: JSON.stringify({
        damage_type: { index: 'fire' },
        damage_at_character_level: { '1': '1d10', '5': '2d10' },
      }),
    },
    0,
    5,
  ),
  { dice: '2d10', typeFr: 'de feu', typeEn: 'fire', addsModifier: false },
);
check(
  'un sort n’est d’artificier que sur une fiche d’artificier',
  [
    castAsArtificer(specialist('alchimiste', 5), ['Artificier'], 'Artificier'),
    castAsArtificer(mkChar({ characterClass: 'Clerc', level: 5 }), ['Artificier'], 'Artificier'),
  ],
  [true, false],
);
const FOCUS = 'artificier-imp-focaliseur-arcanique-ameliore';
const focusItem = (magicBonus: number, equipped = true) => ({
  item: { infusionId: FOCUS, magicBonus },
  equipped,
});
check(
  'focaliseur arcanique amélioré : +1/+2 aux attaques avec un sort, jamais l’arme imprégnée',
  [
    infusedFocusAttackBonus([
      focusItem(2),
      { item: { infusionId: 'artificier-imp-arme-amelioree', magicBonus: 2 }, equipped: true },
      { item: { infusionId: null, magicBonus: 3 }, equipped: true },
    ]),
    infusedFocusAttackBonus([
      { item: { infusionId: 'artificier-imp-arme-amelioree', magicBonus: 2 }, equipped: true },
    ]),
    infusedFocusAttackBonus([]),
  ],
  [2, 0, 0],
);
check(
  'focaliseur arcanique amélioré : seulement TENU, deux objets identiques ne se cumulent pas',
  [
    // Au fond du sac : rien.
    infusedFocusAttackBonus([focusItem(2, false)]),
    // Deux artificiers ont imprégné un focaliseur, les deux sont tenus : le
    // plus puissant s'applique (effets combinés), jamais +1 +2.
    infusedFocusAttackBonus([focusItem(1), focusItem(2), focusItem(1)]),
  ],
  [0, 2],
);
// Table d'élixir : 200 lancers restent dans la table et servent leur ligne.
const elixirTable = findClassFeature('alchimiste-elixir-experimental')?.rollTable;
const drawn = new Set<number>();
let tableOk = !!elixirTable;
if (elixirTable) {
  for (let i = 0; i < 200; i++) {
    const r = rollFeatureTable(elixirTable);
    drawn.add(r.roll);
    if (r.text !== elixirTable.rows[r.roll - 1]) tableOk = false;
  }
}
check(
  'élixir expérimental : 200 lancers de d6 servent chacun sa ligne, les 6 faces tombent',
  [tableOk, [...drawn].sort()],
  [true, [1, 2, 3, 4, 5, 6]],
);
// Éligibilité des objets (API et fiche lisent la même règle).
const armeAme = findArtificerInfusion('artificier-imp-arme-amelioree')!;
const boomerang = findArtificerInfusion('artificier-imp-arme-boomerang')!;
const defense = findArtificerInfusion('artificier-imp-defense-amelioree')!;
const focaliseur = findArtificerInfusion('artificier-imp-focaliseur-arcanique-ameliore')!;
const resistante = findArtificerInfusion('artificier-imp-armure-resistante')!;
const repulsif = findArtificerInfusion('artificier-imp-bouclier-repulsif')!;
const epee = { category: 'weapon', name: 'Longsword', magicBonus: 0, rarity: 'none' };
const cotte = { category: 'armor', name: 'Chain mail', magicBonus: 0, rarity: 'none' };
const bouclier = {
  category: 'armor',
  name: 'Shield',
  nameFr: 'Bouclier',
  magicBonus: 0,
  rarity: 'none',
};
// Bouclier custom au nom arbitraire : seul sa famille explicite le dit.
const ecusGraves = { category: 'armor', name: 'Écus gravés', magicBonus: 0, rarity: 'none' };
const dague = { ...epee, name: 'Dagger', properties: ['finesse', 'thrown'] };
check(
  'éligibilité : non magique, pas deux fois, arme / lancer / armure / focaliseur',
  [
    infusionTargetProblem(armeAme, epee),
    infusionTargetProblem(armeAme, { ...epee, magicBonus: 1 }),
    infusionTargetProblem(armeAme, { ...epee, rarity: 'rare', magicBonus: null }),
    infusionTargetProblem(armeAme, { ...epee, infusionId: armeAme.id, rarity: 'rare' }),
    infusionTargetProblem(armeAme, { ...epee, category: 'armor' }),
    infusionTargetProblem(boomerang, epee),
    infusionTargetProblem(boomerang, dague),
    infusionTargetProblem(defense, { ...epee, category: 'armor' }),
    infusionTargetProblem(defense, epee),
    infusionTargetProblem(focaliseur, { category: 'gear', name: 'Baguette', nameFr: 'Baguette' }),
    infusionTargetProblem(focaliseur, { category: 'gear', name: 'Wand', nameFr: 'Baguette' }),
    infusionTargetProblem(focaliseur, { category: 'gear', name: 'Orb', nameFr: 'Orbe' }),
    infusionTargetProblem(focaliseur, epee),
    // Armure résistante : une armure, SANS les boucliers ; Bouclier répulsif :
    // un bouclier, JAMAIS une armure ; Défense améliorée : les deux.
    infusionTargetProblem(resistante, cotte),
    infusionTargetProblem(resistante, bouclier),
    infusionTargetProblem(repulsif, bouclier),
    infusionTargetProblem(repulsif, cotte),
    infusionTargetProblem(defense, bouclier),
    infusionTargetProblem(repulsif, { ...ecusGraves, armorFamily: 'shield' }),
    infusionTargetProblem(repulsif, ecusGraves),
  ],
  [
    null,
    'magical',
    'magical',
    'already-infused',
    'not-weapon',
    'not-thrown',
    null,
    null,
    'not-armor',
    null,
    null,
    'not-focus',
    'not-focus',
    null,
    'not-body-armor',
    null,
    'not-shield',
    null,
    null,
    'not-shield',
  ],
);

console.log(failures === 0 ? '\n✅ All class-feature checks pass' : `\n❌ ${failures} failure(s)`);
process.exit(failures === 0 ? 0 : 1);
