/**
 * Épingle la numérotation STABLE des mobs groupés (combatDisplay.ts) :
 * le numéro est le rang d'INSERTION (id croissant), pas la position
 * d'affichage — la mort d'un membre (sortCombatants l'envoie en fin de
 * liste) ne renumérote jamais les survivants.
 *
 * Run: npx tsx scripts/test-combat-labels.ts
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import i18next from 'i18next';
import { COMBAT_OUTCOMES, isCombatOutcome } from '../packages/shared/src/index.ts';

const HERE = dirname(fileURLToPath(import.meta.url));

type C = {
  id: number;
  name: string;
  groupId: number | null;
  defeated?: boolean;
};

// Réplique minimale du type Combatant consommé par les helpers.
function asCombatant(c: C): any {
  return { ...c };
}

// Import du module web — tsx résout le chemin .ts du repo.
function loadModule() {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('../apps/web/src/combatDisplay.ts') as typeof import('../apps/web/src/combatDisplay.ts');
}
const { numberedCombatantLabels, groupMemberNumber, circularTurnOrder, combatOutcomeLabel } =
  loadModule();
function loadTableModel() {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('../apps/web/src/pages/table/tableModel.ts') as typeof import('../apps/web/src/pages/table/tableModel.ts');
}
const { pickTableEncounter, buildTableBoard, tableDensity, tableCamps } = loadTableModel();

function check(name: string, fn: () => void) {
  fn();
  console.log(`  ✓ ${name}`);
}

console.log('Numérotation des mobs groupés — stabilité');

check('ordre affiché = ordre insertion : Gobelin 1, 2, 3', () => {
  const cs = [
    { id: 11, name: 'Gobelin', groupId: 100 },
    { id: 12, name: 'Gobelin', groupId: 100 },
    { id: 13, name: 'Gobelin', groupId: 100 },
  ].map(asCombatant);
  assert.deepEqual(numberedCombatantLabels(cs), ['Gobelin 1', 'Gobelin 2', 'Gobelin 3']);
});

check('mort du n°2 (vaincus en fin de liste) : les survivants gardent 1 et 3', () => {
  // Après le tri serveur, le vaincu (id 12) est en fin de liste.
  const cs = [
    { id: 11, name: 'Gobelin', groupId: 100 },
    { id: 13, name: 'Gobelin', groupId: 100 },
    { id: 12, name: 'Gobelin', groupId: 100, defeated: true },
  ].map(asCombatant);
  const labels = numberedCombatantLabels(cs);
  assert.deepEqual(labels, ['Gobelin 1', 'Gobelin 3', 'Gobelin 2']);
  // Le mort garde SON numéro, les vivants ne bougent pas.
  assert.equal(labels[0], 'Gobelin 1');
  assert.equal(labels[1], 'Gobelin 3');
});

check('groupes distincts : compteurs indépendants', () => {
  const cs = [
    { id: 1, name: 'Zombi', groupId: 7 },
    { id: 2, name: 'Gobelin', groupId: 8 },
    { id: 3, name: 'Zombi', groupId: 7 },
    { id: 4, name: 'Gobelin', groupId: 8 },
  ].map(asCombatant);
  assert.deepEqual(numberedCombatantLabels(cs), ['Zombi 1', 'Gobelin 1', 'Zombi 2', 'Gobelin 2']);
});

check('groupe réduit à 1 vivant + 1 mort : numéro du vivant inchangé', () => {
  const cs = [
    { id: 21, name: 'Orque', groupId: 30 },
    { id: 22, name: 'Orque', groupId: 30, defeated: true },
  ].map(asCombatant);
  assert.equal(groupMemberNumber(cs, cs[0]), 1);
  assert.equal(groupMemberNumber(cs, cs[1]), 2);
  assert.equal(numberedCombatantLabels(cs)[0], 'Orque 1');
});

check('sans groupe : nom seul', () => {
  const cs = [{ id: 5, name: 'Acerérak', groupId: null }].map(asCombatant);
  assert.deepEqual(numberedCombatantLabels(cs), ['Acerérak']);
});

console.log('Ordre circulaire & modèle écran de table');

check('ordre circulaire : courant en tête, filet au rebouclage, déjà servis après', () => {
  const cs = [
    { id: 1, name: 'Lyra', groupId: null },
    { id: 2, name: 'Gobelin', groupId: 10 },
    { id: 3, name: 'Gobelin', groupId: 10 },
    { id: 4, name: 'Orrik', groupId: null },
  ].map(asCombatant);
  const items = circularTurnOrder(cs, 1, true);
  assert.deepEqual(
    items.map((it) => (it.kind === 'round' ? '|' : it.c.id)),
    [2, 3, 4, '|', 1],
  );
});

check('ordre circulaire : quand le premier tient le tour, aucun filet', () => {
  const cs = [
    { id: 1, name: 'Lyra', groupId: null },
    { id: 2, name: 'Orrik', groupId: null },
  ].map(asCombatant);
  const items = circularTurnOrder(cs, 0, true);
  assert.deepEqual(
    items.map((it) => (it.kind === 'round' ? '|' : it.c.id)),
    [1, 2],
  );
});

check('pickTableEncounter : ignore setup et ended, suit le dernier actif touché', () => {
  const encs: any[] = [
    { id: 3, status: 'setup' },
    { id: 2, status: 'active' },
    { id: 1, status: 'active' },
    { id: 4, status: 'ended' },
  ];
  assert.equal(pickTableEncounter(encs, null)?.id, 2);
  assert.equal(pickTableEncounter(encs, 1)?.id, 1);
  // Si le dernier touché vient de se terminer (id 4), retombe sur l'actif le plus récent
  assert.equal(pickTableEncounter(encs, 4)?.id, 2);
  // L'affichée reste affichée quand la liste se rafraîchit sans événement nommé
  assert.equal(pickTableEncounter(encs, null, 1)?.id, 1);
  // Aucune rencontre active → null (couverture)
  assert.equal(pickTableEncounter([{ id: 3, status: 'setup' } as any], 3), null);
});

check(
  'buildTableBoard : groupes dédupliqués dans la colonne, Ensuite exact, pas de filet orphelin',
  () => {
    const enc: any = {
      id: 1,
      partyId: 1,
      name: 'Embuscade',
      round: 3,
      turnIndex: 1,
      status: 'active',
      createdAt: '2026-12-14',
      combatants: [
        {
          id: 1,
          type: 'player',
          name: 'Lyra',
          groupId: null,
          initiative: 18,
          hitPoints: 34,
          maxHitPoints: 44,
          conditions: [],
          defeated: false,
          nameHidden: false,
          cardColor: null,
        },
        {
          id: 10,
          type: 'monster',
          name: 'Gobelin',
          groupId: 99,
          initiative: 16,
          hitPoints: null,
          maxHitPoints: null,
          feeling: 1,
          conditions: [],
          defeated: false,
          nameHidden: false,
          cardColor: '#dcfce7',
        },
        {
          id: 12,
          type: 'monster',
          name: 'Gobelin',
          groupId: 99,
          initiative: 16,
          hitPoints: null,
          maxHitPoints: null,
          feeling: 3,
          conditions: [],
          defeated: false,
          nameHidden: false,
          cardColor: '#dcfce7',
        },
        {
          id: 2,
          type: 'player',
          name: 'Orrik',
          groupId: null,
          initiative: 14,
          hitPoints: 0,
          maxHitPoints: 38,
          conditions: [],
          defeated: false,
          nameHidden: false,
          cardColor: null,
        },
        // Gobelin 11 mort en fin de liste : il rejoint son groupe dans l'ordre du
        // tour — ni second créneau ni filet orphelin.
        {
          id: 11,
          type: 'monster',
          name: 'Gobelin',
          groupId: 99,
          initiative: 16,
          hitPoints: null,
          maxHitPoints: null,
          feeling: 0,
          conditions: [],
          defeated: true,
          nameHidden: false,
          cardColor: '#dcfce7',
        },
      ],
    };
    const board = buildTableBoard(enc);
    assert.deepEqual(
      board.spine.map((s) =>
        s.kind === 'round'
          ? `R${s.nextRound}`
          : `${s.label}:${s.isCurrent ? 'C' : s.isNext ? 'N' : s.served ? 'S' : '.'}`,
      ),
      ['Gobelin:C', 'Orrik:N', 'R4', 'Lyra:S'],
    );
    assert.equal(board.currentSlot?.label, 'Gobelin');
    assert.equal(board.nextSlot?.label, 'Orrik');
    // Camp héros : Orrik à 0 PV → dying
    assert.equal(board.heroes.find((h) => h.combatant.name === 'Orrik')?.dying, true);
    // Camp adversaires : Gobelins rangés par id (10, 11, 12 → 1, 2, 3), même mort
    assert.deepEqual(
      board.adversaries[0].members.map((m) => m.label),
      ['Gobelin 1', 'Gobelin 2', 'Gobelin 3'],
    );
    assert.equal(board.adversaries[0].defeated, false);
  },
);

check(
  'buildTableBoard : le vaincu d un groupe COURANT reste dans son groupe (ni second créneau ni filet)',
  () => {
    const enc: any = {
      id: 1,
      partyId: 1,
      name: 'Test',
      round: 1,
      turnIndex: 0,
      status: 'active',
      createdAt: '2026-12-14',
      combatants: [
        {
          id: 10,
          type: 'monster',
          name: 'Gobelin',
          groupId: 99,
          initiative: 16,
          hitPoints: null,
          maxHitPoints: null,
          feeling: 3,
          conditions: [],
          defeated: false,
          nameHidden: false,
          cardColor: null,
        },
        {
          id: 1,
          type: 'player',
          name: 'Lyra',
          groupId: null,
          initiative: 12,
          hitPoints: 20,
          maxHitPoints: 20,
          conditions: [],
          defeated: false,
          nameHidden: false,
          cardColor: null,
        },
        {
          id: 11,
          type: 'monster',
          name: 'Gobelin',
          groupId: 99,
          initiative: 16,
          hitPoints: null,
          maxHitPoints: null,
          feeling: 0,
          conditions: [],
          defeated: true,
          nameHidden: false,
          cardColor: null,
        },
      ],
    };
    const board = buildTableBoard(enc);
    assert.equal(
      board.spine.some((s) => s.kind === 'round'),
      false,
    );
    assert.equal(board.nextSlot?.label, 'Lyra');
  },
);

/** Un combattant minimal — seuls les champs que le modèle de l'écran lit. */
function fighter(
  id: number,
  name: string,
  initiative: number,
  extra: Record<string, unknown> = {},
) {
  return {
    id,
    name,
    initiative,
    type: 'monster',
    groupId: null,
    hitPoints: null,
    maxHitPoints: null,
    feeling: 3,
    conditions: [],
    defeated: false,
    nameHidden: false,
    cardColor: null,
    ...extra,
  };
}
/** La colonne du tour en une ligne : C courant, N ensuite, S servi, ✝ tombé. */
function spineOf(board: any): string[] {
  return board.spine.map((s: any) => {
    if (s.kind === 'round') return `R${s.nextRound}`;
    const mark = s.isCurrent ? 'C' : s.isNext ? 'N' : s.served ? 'S' : s.defeated ? '✝' : '.';
    return `${s.label}${s.count > 1 ? `×${s.count}` : ''}:${mark}`;
  });
}

console.log('Colonne du tour — un groupe à moitié tombé');

// Le serveur range les vaincus en FIN de liste. Lu tel quel, un groupe dont un
// membre est tombé était coupé en deux : son mort devenait son représentant et
// se posait AVANT le filet — le groupe lu « à jouer » alors qu'il avait servi,
// et le filet de manche disparaissait (revue de finition, 2026-12).
check('groupe à moitié tombé, déjà servi : UN créneau, sous le filet, en encre pâle', () => {
  const enc: any = {
    id: 1,
    partyId: 1,
    name: 'Le pont des os',
    round: 1,
    turnIndex: 3,
    status: 'active',
    createdAt: '2026-12-14',
    combatants: [
      fighter(21, 'Ombre', 18, { groupId: 7, nameHidden: true, cardColor: '#dcfce7' }),
      fighter(22, 'Ombre', 18, { groupId: 7, nameHidden: true }),
      fighter(23, 'Ombre', 18, { groupId: 7, nameHidden: true }),
      fighter(1, 'Kael', 15, { type: 'player' }),
      fighter(2, 'Mira', 12, { type: 'player' }),
      fighter(31, 'Kobold', 9, { groupId: 8 }),
      fighter(32, 'Kobold', 9, { groupId: 8 }),
      fighter(3, 'Vesper', 7, { type: 'player' }),
      fighter(20, 'Ombre', 18, {
        groupId: 7,
        nameHidden: true,
        defeated: true,
        cardColor: '#fee2e2',
      }),
    ],
  };
  const board = buildTableBoard(enc);
  assert.deepEqual(spineOf(board), [
    'Kael:C',
    'Mira:N',
    'Kobold×2:.',
    'Vesper:.',
    'R2',
    'Ombre×3:S',
  ]);
  assert.equal(board.currentSlot?.label, 'Kael');
  assert.equal(board.nextSlot?.label, 'Mira');
  // Le créneau parle pour un VIVANT du groupe : sa marque de couleur, pas celle du tombé.
  assert.equal(board.spine[5].cardColor, '#dcfce7');
  assert.equal(board.spine[5].nameHidden, true);
});

// Même initiative, départage par le BONUS : un groupe masqué à 16 (bonus 2)
// dont un membre est tombé, un héros à 16 (bonus 0) qui joue après lui. Le
// serveur range le vaincu en fin de liste, derrière le héros — lues à
// initiative seule, les lignes gardaient l'ordre du serveur : la rotation
// ouvrait sur le mort du groupe (un créneau à part, « tombé ») et repoussait
// ses vivants après le filet, qu'ils traversaient sans y laisser de créneau.
check(
  'initiatives égales : le bonus du serveur garde le groupe contigu, le filet à sa place',
  () => {
    const enc: any = {
      id: 1,
      partyId: 1,
      name: 'Le guet',
      round: 1,
      turnIndex: 2,
      status: 'active',
      createdAt: '2026-12-14',
      combatants: [
        fighter(21, 'Spectre', 16, { groupId: 7, nameHidden: true, initiativeBonus: 2 }),
        fighter(22, 'Spectre', 16, { groupId: 7, nameHidden: true, initiativeBonus: 2 }),
        fighter(5, 'Kael', 16, { type: 'player', initiativeBonus: 0 }),
        fighter(6, 'Mira', 14, { type: 'player', initiativeBonus: 0 }),
        fighter(20, 'Spectre', 16, {
          groupId: 7,
          nameHidden: true,
          initiativeBonus: 2,
          defeated: true,
        }),
      ],
    };
    const board = buildTableBoard(enc);
    assert.deepEqual(spineOf(board), ['Kael:C', 'Mira:N', 'R2', 'Spectre×2:S']);
    assert.equal(board.currentSlot?.label, 'Kael');
  },
);

check('un vaincu seul garde son rang : servi après le filet quand il avait joué', () => {
  const enc: any = {
    id: 1,
    partyId: 1,
    name: 'Test',
    round: 4,
    turnIndex: 0,
    status: 'active',
    createdAt: '2026-12-14',
    combatants: [
      fighter(1, 'Lyra', 15, { type: 'player' }),
      fighter(2, 'Orrik', 10, { type: 'player' }),
      fighter(3, 'Squelette', 20, { defeated: true }),
    ],
  };
  const board = buildTableBoard(enc);
  assert.deepEqual(spineOf(board), ['Lyra:C', 'Orrik:N', 'R5', 'Squelette:S']);
});

check('un vaincu seul qui n avait pas joué reste avant le filet, barré', () => {
  const enc: any = {
    id: 1,
    partyId: 1,
    name: 'Test',
    round: 4,
    turnIndex: 0,
    status: 'active',
    createdAt: '2026-12-14',
    combatants: [
      fighter(1, 'Lyra', 15, { type: 'player' }),
      fighter(3, 'Squelette', 5, { defeated: true }),
      fighter(2, 'Orrik', 10, { type: 'player' }),
    ],
  };
  const board = buildTableBoard(enc);
  assert.deepEqual(spineOf(board), ['Lyra:C', 'Orrik:N', 'Squelette:✝']);
});

console.log('Paliers de densité & camps visibles');

check(
  'densité : ≤ 5 combattants = sparse, au-delà = normal, ≥ 6 héros ou ≥ 7 monstres = dense',
  () => {
    assert.equal(tableDensity(1, 1), 'sparse');
    assert.equal(tableDensity(3, 2), 'sparse'); // 5 : la marche tient encore
    assert.equal(tableDensity(4, 2), 'normal');
    assert.equal(tableDensity(6, 1), 'dense'); // 6 héros
    assert.equal(tableDensity(1, 7), 'dense'); // 7 monstres
    assert.equal(tableDensity(0, 0), 'sparse');
  },
);

check('camps : un camp vide ne laisse pas un tiers blanc', () => {
  assert.equal(tableCamps(3, 2), 'both');
  assert.equal(tableCamps(3, 0), 'heroes'); // duel entre personnages, défi d habileté
  assert.equal(tableCamps(0, 4), 'foes');
  assert.equal(tableCamps(0, 0), 'none');
});

check('camps & densité se lisent sur le modèle : un combat sans monstres', () => {
  const enc: any = {
    id: 1,
    partyId: 1,
    name: 'Négociation',
    round: 1,
    turnIndex: 0,
    status: 'active',
    createdAt: '2026-12-14',
    combatants: [
      fighter(1, 'Lyra', 18, { type: 'player' }),
      fighter(2, 'Orrik', 10, { type: 'player' }),
    ],
  };
  const board = buildTableBoard(enc);
  assert.equal(tableCamps(board.heroes.length, board.adversaries.length), 'heroes');
  assert.equal(tableDensity(board.heroes.length, 0), 'sparse');
});

console.log('Camps — qui vient ensuite');

// Le « Ensuite » des camps suit celui de la colonne du tour : la carte du
// créneau qui joue après le courant porte le repère — un héros, la CARTE d'un
// groupe (jamais ses membres), un monstre seul — même au-delà du filet.
check('isNext des camps : la carte du créneau suivant, tour après tour', () => {
  const enc: any = {
    id: 1,
    partyId: 1,
    name: 'Le guet',
    round: 1,
    turnIndex: 0,
    status: 'active',
    createdAt: '2026-12-14',
    combatants: [
      fighter(21, 'Ombre', 18, { groupId: 7 }),
      fighter(22, 'Ombre', 18, { groupId: 7 }),
      fighter(1, 'Kael', 15, { type: 'player' }),
      fighter(2, 'Mira', 12, { type: 'player' }),
      fighter(31, 'Kobold', 9),
    ],
  };
  const camps = (turnIndex: number): string[] => {
    const board = buildTableBoard({ ...enc, turnIndex });
    const mark = (e: any): string => `${e.key}:${e.isCurrent ? 'C' : e.isNext ? 'N' : '.'}`;
    return [...board.heroes.map(mark), '|', ...board.adversaries.map(mark)];
  };
  assert.deepEqual(camps(0), ['c-1:N', 'c-2:.', '|', 'g-7:C', 'c-31:.']);
  assert.deepEqual(camps(2), ['c-1:C', 'c-2:N', '|', 'g-7:.', 'c-31:.']);
  assert.deepEqual(camps(3), ['c-1:.', 'c-2:C', '|', 'g-7:.', 'c-31:N']);
  // Le courant clôt le tour : son suivant est déjà servi, de l'autre côté du filet.
  assert.deepEqual(camps(4), ['c-1:.', 'c-2:.', '|', 'g-7:N', 'c-31:C']);
});

console.log('Issue du combat — l’échelle et son libellé');

// L'ordre de COMBAT_OUTCOMES est le contrat d'affichage (choix du MD, registre
// des rencontres, écran de table) : du triomphe au désastre, six issues.
check('échelle : six issues du triomphe au désastre, sans doublon', () => {
  assert.deepEqual(
    [...COMBAT_OUTCOMES],
    ['epic_win', 'win', 'stop', 'flee', 'loss', 'terrible_loss'],
  );
  assert.equal(new Set(COMBAT_OUTCOMES).size, 6);
  assert.equal(isCombatOutcome('win'), true);
  assert.equal(isCombatOutcome('bogus'), false);
  assert.equal(isCombatOutcome(null), false);
  assert.equal(isCombatOutcome(undefined), false);
});

check('libellé : la clé i18n dérive de la valeur partagée', () => {
  const t = (key: string) => key;
  assert.equal(combatOutcomeLabel('epic_win', t), 'combat.issue.epic_win');
  assert.equal(combatOutcomeLabel('terrible_loss', t), 'combat.issue.terrible_loss');
});

// Le choix du MD et le registre parlent le même mot dans les DEUX langues : une
// issue sans libellé (ou sans aide) dans un catalogue ferait une clé nue à l'écran.
check('catalogue : chaque issue a son libellé et son aide, en FR et en EN', () => {
  for (const locale of ['fr', 'en']) {
    const dict = JSON.parse(
      readFileSync(resolve(HERE, `../apps/web/src/i18n/locales/${locale}.json`), 'utf8'),
    );
    for (const outcome of COMBAT_OUTCOMES) {
      assert.ok(dict[`combat.issue.${outcome}`], `${locale}: combat.issue.${outcome}`);
      assert.ok(dict[`combat.issue.${outcome}.aide`], `${locale}: combat.issue.${outcome}.aide`);
    }
    assert.ok(dict['combat.terminee.issue.tour.created'], `${locale}: ligne du registre`);
  }
});

// La tête du registre compte les combats en cours. Le pluriel français (CLDR)
// range 0 au SINGULIER : une forme `_one` qui écrivait « 1 » en dur affichait
// « 1 combat en cours » quand aucun combat ne l'était. Le singulier porte donc
// {{count}} — tranché par le vrai moteur de pluriel d'i18next, avec les options
// de l'app, pas par la forme de la chaîne.
check('registre : « 0 combat en cours » quand aucun combat ne l’est', () => {
  const fr = JSON.parse(
    readFileSync(resolve(HERE, '../apps/web/src/i18n/locales/fr.json'), 'utf8'),
  );
  const i18n = i18next.createInstance();
  i18n.init({
    lng: 'fr',
    resources: { fr: { translation: fr } },
    interpolation: { escapeValue: false },
    initImmediate: false, // ressources en ligne : `t` répond sans attendre
  });
  assert.equal(i18n.t('combat.registre.en.cours', { count: 0 }), '0 combat en cours');
  assert.equal(i18n.t('combat.registre.en.cours', { count: 1 }), '1 combat en cours');
  assert.equal(i18n.t('combat.registre.en.cours', { count: 2 }), '2 combats en cours');
});

console.log('Tous les tests passent.');
