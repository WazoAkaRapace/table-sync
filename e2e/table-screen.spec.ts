/**
 * Écran de table (/party/:id/combat/table) — la boucle « repos → combat →
 * repos », SANS toucher à l'écran.
 *
 * La tablette du MD (viewport paysage 1180×820) repose sur le splash de
 * l'app. Un combat démarre côté API (le MD pilote depuis son portable) → la
 * couverture se lève et le combat apparaît, rédigé pour la table : les
 * monstres au nom masqué lisent « Créature inconnue », le vrai nom ne figure
 * nulle part dans la page ; les personnages gardent leurs PV. Le tour
 * avance → l'ordre se réordonne tout seul. Le combat se termine → la
 * couverture se repose.
 *
 * La rencontre de chaque spec est créée puis supprimée : rien de l'état
 * seedé (Embuscade gobeline en attente) n'est touché.
 *
 * LE VERDICT (un combat se termine → son issue s'écrit à la table) s'épingle
 * ici en LOGIQUE seulement : quel mot pour quelle issue, quand il se tait,
 * ce que les lecteurs d'écran entendent, ce que le repos sème — et ce qu'il
 * fait d'une correction (elle se prononce, le motif de l'ancienne issue se
 * tait) ou d'un combat qui le reprend (il se referme, son motif se coupe).
 * Jamais le geste — ni image, ni chronomètre.
 */
import { expect, type Locator, type Page } from 'playwright/test';
import { gm } from './combat-state';
import { WEB_BASE } from './env';
import { gmTest, playerTest, seed } from './fixtures';

gmTest.use({ viewport: { width: 1180, height: 820 } });

const kioskUrl = () => `${WEB_BASE}/party/${seed().partyId}/combat/table`;
const cover = (page: Page) => page.locator('#ts-splash.ts-splash--cover');

/** La liste des rencontres du groupe, telle que l'écran la relit. */
const isEncounterList = (url: string, method: string): boolean =>
  method === 'GET' && /\/api\/parties\/\d+\/encounters(\?|$)/.test(url);

/**
 * La vraie API de veille dépend du matériel et du mode du navigateur : on la
 * remplace par un témoin qui compte les demandes — l'écran le demande en
 * silence, sans jamais afficher de note s'il est refusé.
 */
async function stubWakeLock(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const calls: string[] = [];
    (window as unknown as { __wakeCalls: string[] }).__wakeCalls = calls;
    Object.defineProperty(navigator, 'wakeLock', {
      configurable: true,
      value: {
        request: (type: string) => {
          calls.push(type);
          return Promise.resolve({
            released: false,
            release: () => Promise.resolve(),
            addEventListener() {},
            removeEventListener() {},
          });
        },
      },
    });
  });
}

/** Ouvre l'écran au repos : session éveillée, liste lue une fois, couverture posée. */
async function openKiosk(page: Page): Promise<void> {
  const listRead = page.waitForResponse((r) => isEncounterList(r.url(), r.request().method()), {
    timeout: 15_000,
  });
  await page.goto(kioskUrl());
  await listRead;
  await expect(cover(page)).toBeVisible();
}

/** Attend que l'écran ait RELU la liste (un événement qu'il vient de recevoir). */
function nextListRead(page: Page): Promise<void> {
  return page
    .waitForResponse((r) => isEncounterList(r.url(), r.request().method()), {
      timeout: 10_000,
    })
    .then(() => undefined);
}

const SPINE_CLASS = {
  '': null,
  now: 'table-spine-row--now',
  next: 'table-spine-row--next',
  served: 'table-spine-row--served',
  round: 'table-spine-round',
} as const;

/**
 * La colonne du tour, DANS L'ORDRE DU DOM : un item par créneau ou filet,
 * « état:texte » — « now:Mira », « next:Kobold », « :Vesper » (à jouer, ni
 * courant ni suivant), « round:Tour 2 », « served:Créature inconnue ». C'est
 * la vérité de l'écran : qui joue, qui vient ensuite, qui a servi.
 */
async function expectSpine(order: Locator, expected: string[]): Promise<void> {
  const rows = order.locator('.table-spine-row, .table-spine-round');
  await expect(rows).toHaveCount(expected.length);
  for (const [i, item] of expected.entries()) {
    const [state, text] = item.split(':');
    const row = rows.nth(i);
    const cls = SPINE_CLASS[state as keyof typeof SPINE_CLASS];
    if (cls) await expect(row).toHaveClass(new RegExp(cls));
    if (state === 'served') await expect(row).not.toHaveClass(/table-spine-row--(?:now|next)/);
    await expect(row).toContainText(text);
  }
}

/**
 * Monte une rencontre dédiée : un groupe masqué, un kobold marqué, deux
 * héroïnes. Le second bloc prend un AUTRE slug : une nouvelle fournée du même
 * monstre rejoint le groupe existant (et hérite de son masque et de son
 * initiative) — les deux blocs ne feraient qu'un. `maskedIds` : les deux
 * spectres, dans l'ordre d'insertion.
 */
async function stageFight(): Promise<{ id: number; miraHp: string; maskedIds: number[] }> {
  const s = seed();
  const { encounter } = await gm<{ encounter: { id: number } }>(
    'POST',
    `/api/parties/${s.partyId}/encounters`,
    { name: 'Garde du trône' },
  );
  const id = encounter.id;
  await gm('POST', `/api/encounters/${id}/combatants/monster`, {
    monsterSlug: 'gobelin',
    count: 2,
    name: 'Spectre encapuchonné',
    nameHidden: true,
  });
  await gm('POST', `/api/encounters/${id}/combatants/monster`, {
    monsterSlug: 'kobold',
    count: 1,
  });
  await gm('POST', `/api/encounters/${id}/combatants/player`, {
    characterIds: [s.clerc.id, s.occultiste.id],
  });
  type Row = {
    id: number;
    name: string;
    characterId: number | null;
    monsterSlug: string | null;
    hitPoints: number | null;
    maxHitPoints: number | null;
  };
  const { encounter: full } = await gm<{ encounter: { combatants: Row[] } }>(
    'GET',
    `/api/encounters/${id}`,
  );
  const byName = (name: string) => full.combatants.find((c) => c.name === name);
  const byChar = (charId: number) => full.combatants.find((c) => c.characterId === charId);
  const masked = byName('Spectre encapuchonné');
  const plain = full.combatants.find((c) => c.monsterSlug === 'kobold');
  const mira = byChar(s.clerc.id);
  const vesper = byChar(s.occultiste.id);
  if (!masked || !plain || !mira || !vesper)
    throw new Error('Écran de table : combattants absents');
  await gm('PATCH', `/api/encounters/${id}/combatants/${masked.id}/initiative`, {
    initiative: 16,
  });
  await gm('PATCH', `/api/encounters/${id}/combatants/${mira.id}/initiative`, {
    initiative: 14,
  });
  await gm('PATCH', `/api/encounters/${id}/combatants/${plain.id}/initiative`, {
    initiative: 12,
  });
  await gm('PATCH', `/api/encounters/${id}/combatants/${vesper.id}/initiative`, {
    initiative: 10,
  });
  await gm('PATCH', `/api/combatants/${masked.id}`, {
    conditions: [{ name: 'Étourdi', duration: 2 }],
  });
  await gm('PATCH', `/api/combatants/${plain.id}`, { cardColor: '#dcfce7' });
  const maskedIds = full.combatants.filter((c) => c.name === 'Spectre encapuchonné');
  return {
    id,
    miraHp: `${mira.hitPoints}/${mira.maxHitPoints}`,
    maskedIds: maskedIds.map((c) => c.id),
  };
}

/**
 * Force l'ordre qui tuait le direct en silence. Au boot par cookie, l'objet
 * `user` est remplacé (cache → /me) ; si ça tombe moins de 300 ms après
 * l'accusé `connected` du premier socket, ce remplacement rejoue l'effet de
 * connexion, dont le cleanup vidait le minuteur du debounce SANS le remettre
 * à zéro — plus aucun événement n'était distribué jusqu'au rechargement.
 *
 * L'ordre est FORCÉ, pas espéré : la réponse de /me est tenue jusqu'à ce que
 * la page ait reçu son premier accusé `connected` (un témoin posé sur le
 * constructeur de sockets). Un délai fixe ne garantissait rien — un socket qui
 * s'ouvre plus tard que lui inversait l'ordre, et la régression n'était plus
 * exercée.
 */
async function delaySessionWake(page: Page): Promise<void> {
  await page.addInitScript(() => {
    (window as unknown as { __tsConnected: boolean }).__tsConnected = false;
    window.WebSocket = new Proxy(window.WebSocket, {
      construct(target, args) {
        const socket = new target(...(args as [string | URL, string | string[]]));
        socket.addEventListener('message', (event: MessageEvent) => {
          if (typeof event.data === 'string' && event.data.includes('"connected"')) {
            (window as unknown as { __tsConnected: boolean }).__tsConnected = true;
          }
        });
        return socket;
      },
    });
  });
  await page.route('**/api/auth/me', async (route) => {
    if (route.request().method() !== 'GET') return route.continue();
    const response = await route.fetch();
    await page.waitForFunction(
      () => (window as unknown as { __tsConnected: boolean }).__tsConnected,
      null,
      { timeout: 15_000 },
    );
    await route.fulfill({ response });
  });
}

/**
 * La suite partage UNE base : combat.spec, end-turn.spec, initiative-strip.spec
 * et sync.spec laissent l'embuscade seedée ACTIVE — et l'écran de table, lui,
 * suivrait ce combat au lieu de reposer sur sa couverture. Le temps d'une
 * spec, on passe ces combats en préparation (le PATCH ne touche qu'au
 * statut : manche et tour restent), puis on les rend tels quels aux specs
 * suivantes, qui comptent dessus.
 */
async function suspendActiveEncounters(): Promise<number[]> {
  const { encounters } = await gm<{ encounters: { id: number; status: string }[] }>(
    'GET',
    `/api/parties/${seed().partyId}/encounters`,
  );
  const active = encounters.filter((e) => e.status === 'active').map((e) => e.id);
  for (const id of active) await gm('PATCH', `/api/encounters/${id}`, { status: 'setup' });
  return active;
}

async function resumeEncounters(ids: number[]): Promise<void> {
  for (const id of ids) await gm('PATCH', `/api/encounters/${id}`, { status: 'active' });
}

gmTest('écran de table : repos → combat → repos, sans y toucher', async ({ page }) => {
  await stubWakeLock(page);
  let encounterId: number | null = null;
  let suspended: number[] = [];
  try {
    // ---------- Repos : le splash couvre l'écran ----------
    suspended = await suspendActiveEncounters();
    await openKiosk(page);
    await expect(page.locator('.table-root')).toHaveCount(0);
    expect(
      await page.evaluate(() => (window as unknown as { __wakeCalls: string[] }).__wakeCalls),
    ).toContain('screen');

    // Une rencontre en PRÉPARATION ne se montre jamais (l'embuscade reste une
    // embuscade) — même une fois que l'écran l'a vue passer dans la liste.
    // L'attente s'arme AVANT la mise en place : un PATCH émet son événement
    // avant de répondre, la relecture peut passer pendant que `stageFight`
    // tourne encore — armée après, elle attendrait la sonde (30 s) pour rien.
    const relist = nextListRead(page);
    const staged = await stageFight();
    encounterId = staged.id;
    await relist;
    await expect(cover(page)).toBeVisible();
    await expect(page.getByText('Garde du trône')).toHaveCount(0);

    // ---------- Le combat démarre : la couverture se lève ----------
    await gm('POST', `/api/encounters/${encounterId}/next-turn`); // setup → actif
    await expect(cover(page)).toHaveCount(0, { timeout: 20_000 });
    await expect(page.locator('header.table-band')).toContainText('Garde du trône');
    await expect(page.locator('.table-band-round')).toHaveText('Tour 1');

    // Rédaction « table » : les héros avec leurs chiffres (tels que la fiche
    // les porte — la suite partagée a pu les changer), les monstres à l'état apparent.
    const s = seed();
    const heroes = page.getByRole('region', { name: 'Les héros' });
    await expect(heroes).toContainText(s.clerc.name);
    await expect(heroes).toContainText(staged.miraHp);
    await expect(heroes).toContainText(s.occultiste.name);
    const foes = page.getByRole('region', { name: 'Les adversaires' });
    await expect(foes).toContainText('Créature inconnue');
    await expect(foes).toContainText('Étourdi');
    // Le kobold n'est pas masqué : son nom se lit, sa vie reste un état apparent.
    await expect(foes).toContainText('Kobold');
    await expect(page.getByText('Spectre encapuchonné')).toHaveCount(0);
    await expect(page.locator('body')).not.toContainText('Spectre');

    // L'ordre du tour : le groupe masqué joue, Mira vient ensuite.
    const order = page.getByRole('region', { name: 'Ordre du tour' });
    const current = order.locator("[aria-current='true']");
    await expect(current).toContainText('Créature inconnue');
    await expect(current).toContainText('×2');
    const next = order.locator('.table-spine-row--next');
    await expect(next).toContainText('Ensuite');
    await expect(next).toContainText(s.clerc.name);

    // Le groupe masqué tombe à moitié PENDANT son tour : il reste UN créneau,
    // toujours courant — ni second créneau ni filet. Le spectre qui tenait le
    // tour est tombé : son suivant de bande a pris le créneau.
    await gm('PATCH', `/api/combatants/${staged.maskedIds[0]}`, { hitPoints: 0 });
    await expect(foes).toContainText('1 · vaincu');
    await expect(foes.locator('.table-name', { hasText: 'Créature inconnue' })).not.toContainText(
      '×2',
    );
    await expectSpine(order, [
      'now:Créature inconnue',
      `next:${s.clerc.name}`,
      ':Kobold',
      `:${s.occultiste.name}`,
    ]);

    // ---------- Le tour avance : l'écran suit ----------
    await gm('POST', `/api/encounters/${encounterId}/next-turn`);
    await expect(order.locator("[aria-current='true']")).toContainText(s.clerc.name);
    await expect(heroes.locator("[aria-current='true']")).toContainText(s.clerc.name);
    // L'ordre s'enroule : le groupe masqué, déjà servi ce tour-ci, attend le suivant.
    await expect(page.locator('.table-band-round')).toHaveText('Tour 1');
    // Le serveur range le vaincu en FIN de liste : lus tels quels, le mort du
    // groupe devenait son représentant et se posait AVANT le filet — le groupe
    // lu « à jouer », le filet de manche repoussé (revue de finition).
    await expectSpine(order, [
      `now:${s.clerc.name}`,
      'next:Kobold',
      `:${s.occultiste.name}`,
      'round:Tour 2',
      'served:Créature inconnue',
    ]);
    await expect(order.locator('.table-spine-row--served')).not.toContainText('×2');

    // ---------- Un monstre placé AVANT le courant tombe : le tour ne bouge pas ----------
    // Soirée du 2026-12-14 (9 gobelins, 6 PJ) : le rang du tour est une POSITION
    // dans une liste qui se re-trie à chaque mort — lu seul, il glissait d'un
    // cran, et la bande s'emparait du tour du joueur. La rencontre retient
    // désormais le combattant du tour (routes/lib/turn.ts) : le second
    // spectre tombe pendant le tour de Mira, Mira le garde — colonne et nom
    // en grand ne changent pas d'un poil.
    await gm('PATCH', `/api/combatants/${staged.maskedIds[1]}`, { hitPoints: 0 });
    await expect(foes).toContainText('2 · vaincu');
    await expectSpine(order, [
      `now:${s.clerc.name}`,
      'next:Kobold',
      `:${s.occultiste.name}`,
      'round:Tour 2',
      'served:Créature inconnue',
    ]);
    await expect(order.locator("[aria-current='true']")).toContainText(s.clerc.name);
    await expect(page.locator('.table-turn')).toContainText(s.clerc.name);

    // ---------- Le combat se termine : la couverture se repose ----------
    await gm('PATCH', `/api/encounters/${encounterId}`, { status: 'ended' });
    await expect(cover(page)).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('.table-root')).toHaveCount(0);
  } finally {
    if (encounterId !== null) await gm('DELETE', `/api/encounters/${encounterId}`);
    await resumeEncounters(suspended);
  }
});

/**
 * Le carillon du tour d'un joueur : un FAUX AudioContext qui compte les notes
 * démarrées. Ce qu'on prouve, c'est QUI fait sonner (joueur vs monstre) et
 * QUAND (transition de tour, apparition d'un combat) — pas le timbre. Le
 * compteur est lu à chaque étape : « silence » = compteur inchangé, « sonne »
 * = compteur qui monte.
 *
 * Les motifs du verdict, eux, peuvent se taire : le faux contexte compte aussi
 * les voix COUPÉES — un gain qui a fondu vers le silence, puis s'est rendu.
 * Rendu sans fondu, c'est un motif qui a fini tout seul : il ne compte pas.
 */
async function stubAudio(page: Page): Promise<void> {
  await page.addInitScript(() => {
    (window as unknown as { __tsNotes: number[] }).__tsNotes = [];
    const notes = (window as unknown as { __tsNotes: number[] }).__tsNotes;
    const cuts: number[] = [];
    (window as unknown as { __tsCuts: number[] }).__tsCuts = cuts;
    const param = () => {
      let ramps = 0;
      return {
        get ramped(): boolean {
          return ramps > 0;
        },
        value: 0,
        setValueAtTime: () => undefined,
        linearRampToValueAtTime: () => {
          ramps += 1;
        },
        exponentialRampToValueAtTime: () => undefined,
        setTargetAtTime: () => undefined,
      };
    };
    const wire = () => ({ connect: () => undefined });
    class FakeAudioContext {
      state = 'running';
      currentTime = 0;
      sampleRate = 44100;
      destination = {};
      resume(): Promise<void> {
        return Promise.resolve();
      }
      createOscillator() {
        return {
          type: '',
          frequency: param(),
          detune: param(),
          connect: () => undefined,
          start: () => notes.push(1),
          stop: () => undefined,
        };
      }
      createGain() {
        const gain = param();
        return {
          gain,
          connect: () => undefined,
          // La voix d'un motif, coupée : son gain a fondu avant de se rendre.
          disconnect: () => {
            if (gain.ramped) cuts.push(1);
          },
        };
      }
      // La voix du verdict (voice.ts) : la salle, les filtres et le garde-fou
      // sont des fils nus — seuls les oscillateurs comptent, comme pour le carillon.
      createBiquadFilter() {
        return { type: '', frequency: param(), Q: param(), ...wire() };
      }
      createConvolver() {
        return { buffer: null, ...wire() };
      }
      createDynamicsCompressor() {
        return {
          threshold: param(),
          knee: param(),
          ratio: param(),
          attack: param(),
          release: param(),
          ...wire(),
        };
      }
      createBuffer(_channels: number, length: number) {
        return { getChannelData: () => new Float32Array(length) };
      }
      createBufferSource() {
        return { buffer: null, ...wire(), start: () => undefined, stop: () => undefined };
      }
    }
    (window as unknown as { AudioContext: unknown }).AudioContext = FakeAudioContext;
    (window as unknown as { webkitAudioContext: unknown }).webkitAudioContext = FakeAudioContext;
  });
}

gmTest(
  'écran de table : le carillon annonce le tour des joueurs, jamais celui des monstres',
  async ({ page }) => {
    await stubAudio(page);
    await stubWakeLock(page);
    const notes = (): Promise<number> =>
      page.evaluate(() => (window as unknown as { __tsNotes: number[] }).__tsNotes.length);
    const s = seed();
    let encounterId: number | null = null;
    let nextEncounterId: number | null = null;
    let suspended: number[] = [];
    try {
      suspended = await suspendActiveEncounters();
      await openKiosk(page);
      const order = page.getByRole('region', { name: 'Ordre du tour' });
      const current = order.locator("[aria-current='true']");

      // ---------- Le combat s'affiche sur un tour de monstre : silence ----------
      const staged = await stageFight();
      encounterId = staged.id;
      await gm('POST', `/api/encounters/${encounterId}/next-turn`); // setup → actif
      await expect(current).toContainText('Créature inconnue', { timeout: 20_000 });
      expect(await notes()).toBe(0);

      // ---------- Le tour passe à Mira : le carillon sonne ----------
      await gm('POST', `/api/encounters/${encounterId}/next-turn`);
      await expect(current).toContainText(s.clerc.name);
      await expect.poll(notes).toBeGreaterThan(0);

      // ---------- L'ordre bouge pendant le tour de Mira : pas un son de plus ----------
      // Le rang du tour est une POSITION dans une liste qui se re-trie ; le
      // tour reste à son combattant (#369). Le carillon suit le COMBATTANT,
      // pas sa position : kobold remonté au-dessus de Mira, elle garde le
      // tour, l'écran se re-trie — et rien ne sonne.
      const { encounter: full } = await gm<{
        encounter: { combatants: { id: number; monsterSlug: string | null }[] };
      }>('GET', `/api/encounters/${encounterId}`);
      const kobold = full.combatants.find((c) => c.monsterSlug === 'kobold');
      if (!kobold) throw new Error('Écran de table : kobold absent');
      const afterMira = await notes();
      const relist = nextListRead(page);
      await gm('PATCH', `/api/encounters/${encounterId}/combatants/${kobold.id}/initiative`, {
        initiative: 15,
      });
      await relist;
      // L'écran a BIEN re-trié : le kobold passe derrière (manche 2), le
      // suivant de Mira est désormais Vesper — et pourtant, aucun son.
      await expect(order.locator('.table-spine-row--next')).toContainText(s.occultiste.name);
      await expect(current).toContainText(s.clerc.name);
      expect(await notes()).toBe(afterMira);

      // ---------- Le tour passe à Vesper : le carillon recommence ----------
      await gm('POST', `/api/encounters/${encounterId}/next-turn`);
      await expect(current).toContainText(s.occultiste.name);
      await expect.poll(notes).toBeGreaterThan(afterMira);
      const afterVesper = await notes();

      // ---------- Retour au groupe masqué (manche 2) : silence ----------
      await gm('POST', `/api/encounters/${encounterId}/next-turn`);
      await expect(current).toContainText('Créature inconnue');
      await expect(page.locator('.table-band-round')).toHaveText('Tour 2');
      expect(await notes()).toBe(afterVesper);

      // ---------- Un combat qui S'AFFICHE sur un tour de joueur sonne aussi ----------
      // Le combat se termine (la couverture se repose), un nouveau combat est
      // ouvert sur Mira (initiative du groupe masqué descendue) : son tour est
      // annoncé dès l'apparition du combat, sans attendre une transition.
      await gm('PATCH', `/api/encounters/${encounterId}`, { status: 'ended' });
      await expect(cover(page)).toBeVisible({ timeout: 15_000 });
      const encore = await stageFight();
      nextEncounterId = encore.id;
      const masked = encore.maskedIds[0];
      await gm('PATCH', `/api/encounters/${encore.id}/combatants/${masked}/initiative`, {
        initiative: 2,
      });
      const beforeEncore = await notes();
      await gm('POST', `/api/encounters/${encore.id}/next-turn`); // setup → actif
      await expect(current).toContainText(s.clerc.name, { timeout: 20_000 });
      await expect(page.locator('.table-band-round')).toHaveText('Tour 1');
      await expect.poll(notes).toBeGreaterThan(beforeEncore);
    } finally {
      for (const id of [encounterId, nextEncounterId]) {
        if (id !== null) await gm('DELETE', `/api/encounters/${id}`);
      }
      await resumeEncounters(suspended);
    }
  },
);

gmTest('écran de table : le direct survit au réveil de session du boot', async ({ page }) => {
  await stubWakeLock(page);
  await delaySessionWake(page);
  let encounterId: number | null = null;
  let suspended: number[] = [];
  try {
    suspended = await suspendActiveEncounters();
    await openKiosk(page);
    encounterId = (await stageFight()).id;
    await gm('POST', `/api/encounters/${encounterId}/next-turn`); // setup → actif
    // Par le DIRECT, et vite : la sonde de sécurité ne passe que toutes les
    // 30 s — un événement avalé laisserait la couverture posée.
    await expect(cover(page)).toHaveCount(0, { timeout: 8_000 });
    await expect(page.locator('header.table-band')).toContainText('Garde du trône');
  } finally {
    if (encounterId !== null) await gm('DELETE', `/api/encounters/${encounterId}`);
    await resumeEncounters(suspended);
  }
});

gmTest('écran de table : page jamais chargée, le secours reste accessible', async ({ page }) => {
  await stubWakeLock(page);
  // Le module de l'écran ne se télécharge jamais (réseau coupé à mi-page,
  // version changée entre-temps). Sur un accès direct, la gravure de
  // démarrage est retenue jusqu'à ce que la page la réclame — elle ne viendra
  // pas : le secours de la route doit se montrer, découvert.
  let blocked = true;
  await page.route(/\/pages\/table\/TableCombatScreen\.tsx/, (route) =>
    blocked ? route.abort('failed') : route.continue(),
  );
  try {
    await page.goto(kioskUrl());
    const retry = page.getByRole('button', { name: 'Réessayer' });
    await expect(retry).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('#ts-splash')).toHaveCount(0, { timeout: 15_000 });
    // Le réseau revient : « Recharger la page » rend l'écran, couverture comprise.
    // (Un module paresseux qui a échoué garde son échec — seul un rechargement
    // le reprend.)
    blocked = false;
    await page.getByRole('button', { name: 'Recharger la page' }).click();
    await expect(cover(page)).toBeVisible({ timeout: 15_000 });
  } finally {
    await page.unroute(/\/pages\/table\/TableCombatScreen\.tsx/);
  }
});

gmTest(
  'écran de table : après un rechargement, la couverture reste peinte pendant son retrait',
  async ({ page }) => {
    await stubWakeLock(page);
    // Un rechargement dans la session : le splash du boot est masqué d'avance
    // (html.ts-calm). La couverture ne vit plus que par sa classe — l'inversion
    // la retire, la gravure doit rester affichée jusqu'au bout de son retrait.
    await page.addInitScript(() => sessionStorage.setItem('ts-splash-played', '1'));
    let encounterId: number | null = null;
    let suspended: number[] = [];
    try {
      suspended = await suspendActiveEncounters();
      await openKiosk(page);
      encounterId = (await stageFight()).id;
      await gm('POST', `/api/encounters/${encounterId}/next-turn`); // setup → actif
      await expect(page.locator('#ts-splash.ts-splash--reverse')).toBeVisible({
        timeout: 15_000,
      });
      await expect(cover(page)).toHaveCount(0, { timeout: 15_000 });
      await expect(page.locator('header.table-band')).toContainText('Garde du trône');
    } finally {
      if (encounterId !== null) await gm('DELETE', `/api/encounters/${encounterId}`);
      await resumeEncounters(suspended);
    }
  },
);

playerTest('écran de table : réservé au MD, jamais de couverture', async ({ page }) => {
  await page.goto(kioskUrl());
  await expect(
    page.getByRole('heading', { name: "L'écran de table est réservé au MD" }),
  ).toBeVisible();
  await expect(page.locator('#ts-splash')).toHaveCount(0);
});

gmTest('écran de table : la porte du registre reste dans l app', async ({ page }) => {
  await stubWakeLock(page);
  let suspended: number[] = [];
  try {
    suspended = await suspendActiveEncounters();
    await page.goto(`${WEB_BASE}/party/${seed().partyId}/combat`);
    // Le splash du boot est parti : la couverture de l'écran de table devra
    // se reposer sur le CLONE qu'il en a gardé (le chemin d'une navigation dans l'app).
    await expect(page.locator('#ts-splash')).toHaveCount(0, { timeout: 15_000 });
    await page.getByRole('link', { name: 'Écran de table' }).click();
    // MÊME onglet : l'URL change, aucune page de plus.
    await expect(page).toHaveURL(/\/combat\/table$/);
    expect(page.context().pages().length).toBe(1);
    await expect(cover(page)).toBeVisible({ timeout: 15_000 });
    // Le retour de navigateur rend le traqueur, couverture retirée.
    await page.goBack();
    await expect(page).toHaveURL(/\/combat$/);
    await expect(cover(page)).toHaveCount(0, { timeout: 15_000 });
    await expect(page.getByRole('link', { name: 'Écran de table' })).toBeVisible();
  } finally {
    await resumeEncounters(suspended);
  }
});

/** Ouvre une rencontre dédiée déjà ACTIVE : la couverture s'est levée sur elle. */
async function openFightOnKiosk(page: Page, name: string): Promise<void> {
  await expect(cover(page)).toHaveCount(0, { timeout: 20_000 });
  await expect(page.locator('header.table-band')).toContainText(name);
}

gmTest(
  'écran de table : paliers de densité, camp vide, nom du tour et hors ligne',
  async ({ page }) => {
    await stubWakeLock(page);
    const s = seed();
    let created: number[] = [];
    let suspended: number[] = [];
    try {
      suspended = await suspendActiveEncounters();
      await openKiosk(page);
      const staged = await stageFight();
      created.push(staged.id);
      await gm('POST', `/api/encounters/${staged.id}/next-turn`); // setup → actif
      await openFightOnKiosk(page, 'Garde du trône');

      const root = page.locator('.table-root');
      const cols = page.locator('.table-cols');
      const band = page.locator('header.table-band');
      const turn = page.locator('.table-turn');
      // Cinq combattants : un combat court se lit PLUS GRAND, le nom du tour
      // s'affiche en grand au-dessus des colonnes, qui vient ensuite sous lui,
      // et aucune note de veille.
      await expect(root).toHaveAttribute('data-density', 'sparse');
      await expect(cols).toHaveAttribute('data-camps', 'both');
      await expect(turn).toBeVisible();
      await expect(turn).not.toHaveAttribute('data-out', '');
      await expect(turn).toHaveAttribute('data-size', 'grand');
      await expect(turn.locator('.table-turn-name')).toContainText('Créature inconnue');
      await expect(turn.locator('.table-turn-name')).toContainText('×2');
      await expect(turn.locator('.table-turn-next')).toContainText('Ensuite');
      await expect(turn.locator('.table-turn-next')).toContainText(s.clerc.name);
      await expect(band.locator('.table-band-status')).toBeEmpty();

      // Un renfort rejoint le groupe des kobolds : six combattants, palier courant.
      await gm('POST', `/api/encounters/${staged.id}/combatants/monster`, {
        monsterSlug: 'kobold',
        count: 1,
      });
      await expect(root).toHaveAttribute('data-density', 'normal', { timeout: 10_000 });

      // ---------- Le cadre se resserre : le nom cède par ordre de sacrifice ----------
      // Retour de table (2026-12) : le nom en grand est ce que la table lit en
      // premier, il reste TANT qu'il peut. La ligne « Ensuite » se retire d'abord,
      // le nom descend d'un cran, puis sort du flux et laisse la place au combat.
      const level = (): Promise<number> =>
        page.evaluate(async () => {
          // Deux images : la décision est reprise par un ResizeObserver.
          await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
          const block = document.querySelector<HTMLElement>('.table-turn')!;
          if (block.hasAttribute('data-out')) return 3;
          const hidden = block.querySelector('.table-turn-next')?.hasAttribute('data-out');
          return block.dataset.size === 'petit' ? 2 : hidden ? 1 : 0;
        });
      const ladder: number[] = [];
      // Des pas de 10 px : chaque cran de sacrifice occupe au moins 26 px de
      // cadre (la ligne « Ensuite » en fait 42) — aucun ne peut être sauté.
      for (let height = 820; height >= 340; height -= 10) {
        await page.setViewportSize({ width: 1024, height });
        ladder.push(await level());
      }
      // Chaque cran se rend, dans l'ordre, sans jamais reculer.
      expect(ladder[0]).toBe(0);
      expect(ladder.at(-1)).toBe(3);
      expect(ladder).toEqual([...ladder].sort((a, b) => a - b));
      expect(new Set(ladder)).toEqual(new Set([0, 1, 2, 3]));
      await page.setViewportSize({ width: 1180, height: 820 });
      await expect(turn).not.toHaveAttribute('data-out', '');

      // ---------- Un camp vide ne laisse pas un tiers blanc ----------
      await gm('PATCH', `/api/encounters/${staged.id}`, { status: 'ended' });
      await expect(cover(page)).toBeVisible({ timeout: 15_000 });

      // Duel entre personnages : héros et ordre du tour, pas de colonne d'adversaires.
      const { encounter: duel } = await gm<{ encounter: { id: number } }>(
        'POST',
        `/api/parties/${s.partyId}/encounters`,
        { name: 'Négociation à l’auberge' },
      );
      created.push(duel.id);
      await gm('POST', `/api/encounters/${duel.id}/combatants/player`, {
        characterIds: [s.clerc.id, s.occultiste.id],
      });
      await gm('POST', `/api/encounters/${duel.id}/next-turn`);
      await openFightOnKiosk(page, 'Négociation à l’auberge');
      await expect(cols).toHaveAttribute('data-camps', 'heroes');
      await expect(page.getByRole('region', { name: 'Les adversaires' })).toHaveCount(0);
      await expect(page.getByRole('region', { name: 'Les héros' })).toBeVisible();

      // Embuscade sans héros : le camp des adversaires et l'ordre du tour.
      await gm('PATCH', `/api/encounters/${duel.id}`, { status: 'ended' });
      await expect(cover(page)).toBeVisible({ timeout: 15_000 });
      const { encounter: trap } = await gm<{ encounter: { id: number } }>(
        'POST',
        `/api/parties/${s.partyId}/encounters`,
        { name: 'Piège de la crypte' },
      );
      created.push(trap.id);
      await gm('POST', `/api/encounters/${trap.id}/combatants/monster`, {
        monsterSlug: 'gobelin',
        count: 3,
      });
      await gm('POST', `/api/encounters/${trap.id}/next-turn`);
      await openFightOnKiosk(page, 'Piège de la crypte');
      await expect(cols).toHaveAttribute('data-camps', 'foes');
      await expect(page.getByRole('region', { name: 'Les héros' })).toHaveCount(0);
      await expect(page.getByRole('region', { name: 'Les adversaires' })).toContainText('Gobelin');

      // ---------- Hors ligne : le bandeau le dit, le combat reste à l'écran ----------
      await page.context().setOffline(true);
      await expect(band.locator('.table-band-offline')).toBeVisible();
      await expect(cols).toHaveAttribute('data-camps', 'foes');
      await page.context().setOffline(false);
    } finally {
      for (const id of created) await gm('DELETE', `/api/encounters/${id}`);
      await resumeEncounters(suspended);
    }
  },
);

/** Ce que l'écran peint du bloc « à qui le tour » et du combat, tel quel. */
type Laid = {
  name: string;
  next: string;
  box: string;
  scene: number;
  spine: number;
  heroes: string;
  divider: number;
  reserved: number;
};

const laid = (page: Page): Promise<Laid> =>
  page.evaluate(() => {
    const block = document.querySelector<HTMLElement>('.table-turn')!;
    const rect = block.getBoundingClientRect();
    const spine = document.querySelector<HTMLElement>('.table-spine')!;
    let bottom = 0;
    for (const row of spine.querySelectorAll<HTMLElement>(':scope > li'))
      bottom = Math.max(bottom, row.offsetTop + row.offsetHeight);
    const tenth = (n: number): number => Math.round(n * 10) / 10;
    return {
      name: block.querySelector('.table-turn-name')?.textContent?.trim() ?? '',
      next: block.querySelector('.table-turn-next')?.textContent?.trim() ?? '',
      box: [rect.x, rect.y, rect.width, rect.height].map(tenth).join(),
      scene: tenth(document.querySelector('.table-scene')!.getBoundingClientRect().top),
      spine: bottom,
      heroes: [
        ...document
          .querySelector('#table-col-heroes')!
          .parentElement!.querySelectorAll<HTMLElement>('.table-card'),
      ]
        .map((card) => card.offsetHeight)
        .join(),
      divider: spine.querySelectorAll(':scope > .table-spine-round').length,
      reserved: spine.querySelectorAll(':scope > .table-spine-void').length,
    };
  });

gmTest(
  'écran de table : le nom en grand reste, et ne bouge pas, du premier tour au dernier',
  async ({ page }) => {
    await stubWakeLock(page);
    const s = seed();
    let encounterId: number | null = null;
    let suspended: number[] = [];
    try {
      suspended = await suspendActiveEncounters();
      await openKiosk(page);
      encounterId = (await stageFight()).id;
      await gm('POST', `/api/encounters/${encounterId}/next-turn`); // setup → actif
      await openFightOnKiosk(page, 'Garde du trône');

      const heroes = page.getByRole('region', { name: 'Les héros' });
      const foes = page.getByRole('region', { name: 'Les adversaires' });
      const turn = page.locator('.table-turn');
      /** La relève de la colonne et le glissement de la scène achevés. */
      const settle = (): Promise<void> => page.waitForTimeout(1500);

      // Retour de table (2026-12, première soirée) : le nom en grand
      // apparaissait par instants et s'effaçait au tour d'un joueur. La
      // hauteur du combat dépendait de QUI joue — le repère « En jeu » qui
      // grandissait sa carte, l'étiquette d'un groupe masqué qui se repliait
      // dans la pilule, le filet « Tour 2 » qui n'existait pas au premier tour
      // — et le nom franchissait son seuil d'un tour à l'autre.
      // Premier tour : le groupe masqué ouvre la marche. Le filet de manche
      // n'est pas encore posé — sa place l'est.
      await expect(turn.locator('.table-turn-name')).toContainText('Créature inconnue');
      await expect(turn.locator('.table-turn-next')).toContainText('Ensuite');
      await expect(turn.locator('.table-turn-next')).toContainText(s.clerc.name);
      await expect(foes.locator('.table-card--now .table-rowmark--now')).toHaveText('En jeu');
      // Qui vient ensuite prépare son tour : SA carte le dit, dans son camp.
      await expect(heroes.locator('.table-card--next')).toHaveCount(1);
      await expect(heroes.locator('.table-card--next')).toContainText(s.clerc.name);
      await expect(heroes.locator('.table-card--next .table-rowmark--next')).toHaveText('Ensuite');
      await settle();
      const first = await laid(page);
      expect(first.reserved).toBe(1);
      expect(first.divider).toBe(0);

      // Quatre passages de tour, jusqu'à ce que l'ordre se referme sur lui-même :
      // le nom change — jamais sa place, ni celle du combat.
      const names = [s.clerc.name, 'Kobold', s.occultiste.name, 'Créature inconnue'];
      const after = ['Kobold', s.occultiste.name, 'Créature inconnue', s.clerc.name];
      for (const [i, name] of names.entries()) {
        await gm('POST', `/api/encounters/${encounterId}/next-turn`);
        await expect(turn.locator('.table-turn-name')).toContainText(name);
        await expect(turn.locator('.table-turn-next')).toContainText(after[i]);
        await settle();
        const now = await laid(page);
        expect(now.name).toContain(name);
        expect(now.next).toContain(after[i]);
        expect(now.box).toBe(first.box);
        expect(Math.abs(now.scene - first.scene)).toBeLessThan(0.6);
        expect(now.spine).toBe(first.spine);
        expect(now.heroes).toBe(first.heroes);
        await expect(turn).not.toHaveAttribute('data-out', '');
        await expect(turn).toHaveAttribute('data-size', 'grand');
        // Le filet s'est posé — dans la place qui lui était gardée ; l'ordre
        // refermé sur lui-même (le groupe masqué rouvre la marche), il cède
        // sa place au créneau vide.
        expect(now.divider).toBe(i === names.length - 1 ? 0 : 1);
        expect(now.reserved).toBe(i === names.length - 1 ? 1 : 0);
      }
    } finally {
      if (encounterId !== null) await gm('DELETE', `/api/encounters/${encounterId}`);
      await resumeEncounters(suspended);
    }
  },
);

/** La place d'une rangée dans sa colonne, telle que défilée. */
type InList = { overflow: number; current: number[]; next: number[]; list: number[] };

const inList = (page: Page): Promise<InList> =>
  page.evaluate(async () => {
    // Deux images : la décision de cadrage suit le rendu.
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    const spine = document.querySelector<HTMLElement>('.table-spine')!;
    const box = (el: Element | null): number[] => {
      const r = (el ?? spine).getBoundingClientRect();
      return [r.top, r.bottom];
    };
    let bottom = 0;
    for (const row of spine.querySelectorAll<HTMLElement>(':scope > li'))
      bottom = Math.max(bottom, row.offsetTop + row.offsetHeight);
    return {
      overflow: bottom - spine.clientHeight,
      current: box(spine.querySelector(":scope > li[data-turn='now']")),
      next: box(spine.querySelector(":scope > li[data-turn='next']")),
      list: box(null),
    };
  });

gmTest(
  'écran de table : le courant ET son suivant restent dans la colonne qui défile',
  async ({ page }) => {
    await stubWakeLock(page);
    let encounterId: number | null = null;
    let suspended: number[] = [];
    try {
      suspended = await suspendActiveEncounters();
      await openKiosk(page);
      encounterId = (await stageFight()).id;
      await gm('POST', `/api/encounters/${encounterId}/next-turn`); // setup → actif
      await openFightOnKiosk(page, 'Garde du trône');

      // Un cadre qu'on raccourcit jusqu'à ce que la colonne du tour déborde —
      // à peine : le courant et son suivant tiennent ensemble dans la colonne.
      let framed = false;
      for (let height = 560; height >= 240 && !framed; height -= 10) {
        await page.setViewportSize({ width: 1180, height });
        const seen = await inList(page);
        if (seen.overflow <= 0) continue;
        framed = true;
        await page.waitForTimeout(1500);
        const first = await inList(page);
        for (const row of [first.current, first.next]) {
          expect(row[0]).toBeGreaterThanOrEqual(first.list[0] - 1);
          expect(row[1]).toBeLessThanOrEqual(first.list[1] + 1);
        }
      }
      expect(framed).toBe(true);

      // Le tour passe : le suivant devient le courant, un autre le remplace —
      // tous les deux en vue, sans que la page ne bouge.
      await gm('POST', `/api/encounters/${encounterId}/next-turn`);
      await expect(page.locator('.table-turn-name')).toContainText(seed().clerc.name);
      await page.waitForTimeout(1500);
      const second = await inList(page);
      expect(second.overflow).toBeGreaterThan(0);
      for (const row of [second.current, second.next]) {
        expect(row[0]).toBeGreaterThanOrEqual(second.list[0] - 1);
        expect(row[1]).toBeLessThanOrEqual(second.list[1] + 1);
      }
    } finally {
      if (encounterId !== null) await gm('DELETE', `/api/encounters/${encounterId}`);
      await resumeEncounters(suspended);
    }
  },
);

/** Un nom qui ne tient dans aucune colonne — entier dans la page, jamais tronqué. */
const LONG_NAME = "L'Archimage Vallombrome, seigneur des marécages";

/**
 * Monte un combat où l'héroïne joue, l'Archimage — au nom trop long — vient
 * ensuite, un gobelin après lui. Rend l'identifiant de la rencontre, active.
 */
async function stageLongNameFight(): Promise<number> {
  const s = seed();
  const { encounter } = await gm<{ encounter: { id: number } }>(
    'POST',
    `/api/parties/${s.partyId}/encounters`,
    { name: 'La crypte de l’Archimage' },
  );
  await gm('POST', `/api/encounters/${encounter.id}/combatants/monster`, {
    monsterSlug: 'kobold',
    count: 1,
    name: LONG_NAME,
  });
  await gm('POST', `/api/encounters/${encounter.id}/combatants/monster`, {
    monsterSlug: 'gobelin',
    count: 1,
  });
  await gm('POST', `/api/encounters/${encounter.id}/combatants/player`, {
    characterIds: [s.clerc.id],
  });
  const { encounter: full } = await gm<{
    encounter: { combatants: { id: number; name: string; characterId: number | null }[] };
  }>('GET', `/api/encounters/${encounter.id}`);
  const byName = (name: string) => full.combatants.find((c) => c.name === name);
  const heroine = full.combatants.find((c) => c.characterId === s.clerc.id);
  const archmage = byName(LONG_NAME);
  const goblin = byName('Gobelin');
  if (!heroine || !archmage || !goblin) throw new Error('Écran de table : combattants absents');
  const initiatives: [number, number][] = [
    [heroine.id, 20],
    [archmage.id, 10],
    [goblin.id, 8],
  ];
  for (const [id, initiative] of initiatives)
    await gm('PATCH', `/api/encounters/${encounter.id}/combatants/${id}/initiative`, {
      initiative,
    });
  await gm('POST', `/api/encounters/${encounter.id}/next-turn`); // setup → actif
  return encounter.id;
}

gmTest('écran de table : un nom trop long tient sur une ligne et défile', async ({ page }) => {
  await stubWakeLock(page);
  let encounterId: number | null = null;
  let suspended: number[] = [];
  try {
    suspended = await suspendActiveEncounters();
    await openKiosk(page);
    encounterId = await stageLongNameFight();
    await openFightOnKiosk(page, 'La crypte de l’Archimage');

    const heroes = page.getByRole('region', { name: 'Les héros' });
    const foes = page.getByRole('region', { name: 'Les adversaires' });
    const order = page.getByRole('region', { name: 'Ordre du tour' });

    // Sous le nom en grand : qui vient ensuite, sur UNE ligne, entière.
    const next = page.locator('.table-turn-next');
    await expect(next).toContainText('Ensuite');
    await expect(next).toContainText('marécages');
    expect(await next.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(4);

    // Sur sa carte : le nom entier, une seule ligne — la même hauteur que
    // celle d'un nom court (la place verticale est au nom de qui joue).
    const long = foes.locator('.table-name', { hasText: 'marécages' });
    await expect(long).toContainText(LONG_NAME);
    const heights = await Promise.all(
      [long, heroes.locator('.table-name')].map((name) =>
        name.evaluate((el) => el.getBoundingClientRect().height),
      ),
    );
    expect(Math.abs(heights[0] - heights[1])).toBeLessThanOrEqual(1);

    // Ce qui dépasse après le plancher défile : lecture du début, puis voyage.
    const run = long.locator('.table-marquee[data-marquee] .table-marquee-run');
    await expect(run).toHaveCount(1);
    const place = (): Promise<string> => run.evaluate((el) => getComputedStyle(el).transform);
    const atRest = await place();
    await expect.poll(place, { timeout: 8000, intervals: [200] }).not.toBe(atRest);

    // Dans la colonne du tour : même loi. Le créneau de l'Archimage a la
    // hauteur de celui du gobelin, et son nom défile aussi.
    const slot = order.locator('.table-spine-row--next');
    await expect(slot.locator('.table-marquee[data-marquee]')).toHaveCount(1);
    await expect(slot).toContainText('marécages');
    const rows = await order
      .locator(
        '.table-spine-row--next, .table-spine-row:not(.table-spine-row--next):not(.table-spine-row--now)',
      )
      .evaluateAll((els) => els.map((el) => el.offsetHeight));
    expect(new Set(rows).size).toBe(1);
  } finally {
    if (encounterId !== null) await gm('DELETE', `/api/encounters/${encounterId}`);
    await resumeEncounters(suspended);
  }
});

gmTest.describe('écran de table en motion réduite', () => {
  gmTest.use({ reducedMotion: 'reduce' });

  gmTest('un nom trop long se replie au lieu de défiler', async ({ page }) => {
    await stubWakeLock(page);
    let encounterId: number | null = null;
    let suspended: number[] = [];
    try {
      suspended = await suspendActiveEncounters();
      await openKiosk(page);
      encounterId = await stageLongNameFight();
      await openFightOnKiosk(page, 'La crypte de l’Archimage');

      // Rien ne rétrécit ni ne défile : le nom se replie, entier, sur plusieurs
      // lignes — comme il l'a toujours fait. Le nom en grand, lui, reste.
      const foes = page.getByRole('region', { name: 'Les adversaires' });
      const long = foes.locator('.table-name', { hasText: 'marécages' });
      await expect(long).toContainText(LONG_NAME);
      await expect(page.locator('.table-marquee[data-marquee]')).toHaveCount(0);
      const lines = await long
        .locator('.table-marquee-run')
        .evaluate(
          (el) => el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight),
        );
      expect(lines).toBeGreaterThan(1.5);
      await expect(page.locator('.table-turn')).not.toHaveAttribute('data-out', '');
    } finally {
      if (encounterId !== null) await gm('DELETE', `/api/encounters/${encounterId}`);
      await resumeEncounters(suspended);
    }
  });
});

gmTest('écran de table : en anglais, le masque et les états se disent aussi', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('dnd-inv-lang', 'en'));
  await stubWakeLock(page);
  let encounterId: number | null = null;
  let suspended: number[] = [];
  try {
    suspended = await suspendActiveEncounters();
    await openKiosk(page);
    encounterId = (await stageFight()).id;
    await gm('POST', `/api/encounters/${encounterId}/next-turn`); // setup → actif
    await openFightOnKiosk(page, 'Garde du trône');

    // Le nom masqué est une constante serveur en français, l'état une valeur
    // stockée en français : l'écran les dit dans SA langue, partout à la fois.
    const foes = page.getByRole('region', { name: 'The adversaries' });
    await expect(foes).toContainText('Unknown creature');
    await expect(foes).toContainText('Stunned');
    await expect(page.locator('body')).not.toContainText('Créature inconnue');
    const order = page.getByRole('region', { name: 'Turn order' });
    await expect(order.locator("[aria-current='true']")).toContainText('Unknown creature');
    await expect(order.locator('.table-spine-row--next')).toContainText('Up next');
  } finally {
    if (encounterId !== null) await gm('DELETE', `/api/encounters/${encounterId}`);
    await resumeEncounters(suspended);
  }
});

gmTest.describe('écran de table en portrait (820×1180)', () => {
  gmTest.use({ viewport: { width: 820, height: 1180 } });

  gmTest('les colonnes s’empilent, la page ne défile jamais toute seule', async ({ page }) => {
    await stubWakeLock(page);
    let encounterId: number | null = null;
    let suspended: number[] = [];
    try {
      suspended = await suspendActiveEncounters();
      await openKiosk(page);
      encounterId = (await stageFight()).id;
      // Deux groupes de plus, à part : les colonnes empilées dépassent l'écran —
      // sans quoi la page tiendrait debout et « ne défile pas » ne prouverait rien.
      // (Les noms sur une ligne ont rendu de la place : un adversaire de plus
      // ne suffit plus à faire déborder la page.)
      await gm('POST', `/api/encounters/${encounterId}/combatants/monster`, {
        monsterSlug: 'troll',
        count: 3,
      });
      await gm('POST', `/api/encounters/${encounterId}/combatants/monster`, {
        monsterSlug: 'kobold',
        count: 2,
      });
      await gm('POST', `/api/encounters/${encounterId}/next-turn`); // setup → actif
      await openFightOnKiosk(page, 'Garde du trône');
      await gm('POST', `/api/encounters/${encounterId}/next-turn`); // l'ordre s'enroule
      await expect(page.locator('.table-spine-round')).toHaveCount(1);

      // La colonne du tour d'abord, puis les camps : la page défile (personne
      // ne lit un écran posé à plat), mais d'elle-même jamais. Un
      // `scrollIntoView` naïf y envoyait le bandeau de nuit hors du cadre.
      const spine = page.getByRole('region', { name: 'Ordre du tour' });
      await expect(spine.locator("[aria-current='true']")).toContainText(seed().clerc.name);
      await expect(page.getByRole('region', { name: 'Les adversaires' })).toBeAttached();
      await page.waitForTimeout(800);
      const laid = await page.evaluate(() => {
        const top = (sel: string) => document.querySelector(sel)!.getBoundingClientRect().top;
        const band = document.querySelector('header.table-band')!.getBoundingClientRect();
        return {
          scrollY: window.scrollY,
          spine: top('.table-spine-col'),
          heroes: document.querySelector('.table-col')!.getBoundingClientRect().top,
          scrollable: document.documentElement.scrollHeight > window.innerHeight,
          bandTop: band.top,
          bandBottom: band.bottom,
          vh: window.innerHeight,
        };
      });
      expect(laid.scrollY).toBe(0);
      expect(laid.scrollable).toBe(true);
      expect(laid.bandTop).toBeGreaterThanOrEqual(0);
      expect(laid.bandBottom).toBeLessThanOrEqual(laid.vh);
      expect(laid.spine).toBeLessThan(laid.heroes);

      // Le tour avance : le courant reste centré dans SA colonne, la page ne bouge pas.
      await gm('POST', `/api/encounters/${encounterId}/next-turn`);
      await expect(spine.locator("[aria-current='true']")).toContainText('Kobold');
      await page.waitForTimeout(800);
      expect(await page.evaluate(() => window.scrollY)).toBe(0);
    } finally {
      if (encounterId !== null) await gm('DELETE', `/api/encounters/${encounterId}`);
      await resumeEncounters(suspended);
    }
  });
});

// ── Le verdict ───────────────────────────────────────────────────────────────

/** Ce que l'écran prononce pour chaque issue : son mot, et la partition qu'il lit. */
const SAID: readonly (readonly [outcome: string, word: string, punctuation: string])[] = [
  ['epic_win', 'Victoire épique', 'ring'],
  ['win', 'Victoire', 'under'],
  ['stop', 'Sans suite', 'broken'],
  ['flee', 'Fuite', 'trail'],
  ['loss', 'Défaite', 'over'],
  ['terrible_loss', 'Défaite terrible', 'close'],
];

/**
 * Un témoin dans la page : le verdict est-il APPARU, et qu'a dit le statut ?
 * L'HISTOIRE, pas l'instant — un verdict qui n'avait pas à se prononcer ne se
 * prouve pas par une attente.
 */
async function watchVerdict(page: Page): Promise<void> {
  await page.evaluate(() => {
    const history = { words: [] as string[], status: [] as string[] };
    (window as unknown as { __verdict: typeof history }).__verdict = history;
    const read = (): void => {
      for (const word of document.querySelectorAll('.table-verdict-ink')) {
        const text = word.textContent ?? '';
        if (text && !history.words.includes(text)) history.words.push(text);
      }
      const said = document.querySelector('.table-band [role="status"]')?.textContent ?? '';
      if (said && history.status.at(-1) !== said) history.status.push(said);
    };
    new MutationObserver(read).observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
    });
  });
}

const verdictHistory = (page: Page): Promise<{ words: string[]; status: string[] }> =>
  page.evaluate(
    () => (window as unknown as { __verdict: { words: string[]; status: string[] } }).__verdict,
  );

/** Ce qu'a joué le faux contexte : les notes démarrées, les voix coupées. */
const soundLog = (page: Page): Promise<{ notes: number; cuts: number }> =>
  page.evaluate(() => ({
    notes: (window as unknown as { __tsNotes: number[] }).__tsNotes.length,
    cuts: (window as unknown as { __tsCuts: number[] }).__tsCuts.length,
  }));

/** Le champ qui respire : assez de poussières pour vivre, jamais assez pour bruire. */
async function expectBreathing(rest: Locator): Promise<void> {
  const count = await rest.locator('.tmote--idle').count();
  expect(count).toBeGreaterThanOrEqual(10);
  expect(count).toBeLessThanOrEqual(30);
  // Les six poussières de la gravure restent, intactes.
  await expect(rest.locator('.tmote:not(.tmote--idle)')).toHaveCount(6);
}

/**
 * Monte un combat et le démarre : l'écran le montre, au tour du groupe masqué
 * — la couverture LEVÉE. Le bandeau est rangé dessous avant que la couverture
 * ne se lève (elle attend son plancher de 1,75 s) : un combat terminé avant
 * ce lever ne passerait jamais par le verdict.
 */
async function showFight(page: Page): Promise<number> {
  const staged = await stageFight();
  await gm('POST', `/api/encounters/${staged.id}/next-turn`); // setup → actif
  await expect(page.locator('header.table-band')).toContainText('Garde du trône', {
    timeout: 20_000,
  });
  await expect(cover(page)).toHaveCount(0, { timeout: 20_000 });
  return staged.id;
}

/** Attend que l'écran ait appris (par la liste) que cette rencontre est terminée. */
function learnedEnd(page: Page, encounterId: number): Promise<void> {
  return page
    .waitForResponse(
      async (r) => {
        if (!isEncounterList(r.url(), r.request().method())) return false;
        const body = await r.json().catch(() => null);
        return (
          body?.encounters?.some(
            (e: { id: number; status: string }) => e.id === encounterId && e.status === 'ended',
          ) ?? false
        );
      },
      { timeout: 15_000 },
    )
    .then(() => undefined);
}

gmTest(
  'écran de table : le verdict prononce l’issue — et un combat qui reprend l’écran le referme',
  async ({ page }) => {
    await stubWakeLock(page);
    let encounterId: number | null = null;
    let suspended: number[] = [];
    try {
      suspended = await suspendActiveEncounters();
      await openKiosk(page);
      // Au repos, la gravure du boot — réclamée — respire déjà.
      await expectBreathing(cover(page));
      encounterId = await showFight(page);
      const band = page.locator('header.table-band');
      const word = page.locator('.table-verdict-ink');
      const saying = page.locator('.table-verdict-saying');
      const status = page.locator('.table-band [role="status"]');
      const order = page.getByRole('region', { name: 'Ordre du tour' });

      for (const [outcome, text, punctuation] of SAID) {
        await gm('PATCH', `/api/encounters/${encounterId}`, { status: 'ended', outcome });
        await expect(word).toHaveText(text, { timeout: 15_000 });
        await expect(saying).toHaveAttribute('data-punctuation', punctuation);
        // Le verdict parle SUR le combat, qui reste figé dessous : la table lit
        // encore le nom de la rencontre.
        await expect(band).toContainText('Garde du trône');
        // La couche du verdict est muette pour les lecteurs d'écran : le statut
        // dit l'issue.
        await expect(status).toHaveText(`Le combat est terminé : ${text}.`);
        // Le combat est fini : les repères « En jeu » et « Ensuite » des cartes
        // ont fondu pour l'œil — ils se taisent aussi pour les lecteurs
        // d'écran. (Le « Ensuite » du nom en grand, lui, est né muet.)
        const marks = page.locator('.table-cols .table-rowmark');
        expect(await marks.count()).toBeGreaterThan(0);
        for (const mark of await marks.all()) {
          await expect(mark).toHaveAttribute('aria-hidden', 'true');
        }

        // Un combat qui reprend l'écran referme le verdict : le plateau revient,
        // sans verdict — et ses repères reparlent.
        await gm('PATCH', `/api/encounters/${encounterId}`, { status: 'active' });
        await expect(word).toHaveCount(0, { timeout: 15_000 });
        await expect(order).toBeVisible();
        await expect(marks.first()).not.toHaveAttribute('aria-hidden', 'true');
      }

      // La dernière issue reste : le verdict se referme seul, la couverture se
      // repose — et respire à son tour.
      await gm('PATCH', `/api/encounters/${encounterId}`, { status: 'ended', outcome: 'stop' });
      await expect(word).toHaveText('Sans suite', { timeout: 15_000 });
      await expect(cover(page)).toBeVisible({ timeout: 20_000 });
      await expect(page.locator('.table-verdict')).toHaveCount(0);
      await expectBreathing(cover(page));
    } finally {
      if (encounterId !== null) await gm('DELETE', `/api/encounters/${encounterId}`);
      await resumeEncounters(suspended);
    }
  },
);

gmTest(
  'écran de table : sans issue, le combat se referme sans verdict — les lecteurs d’écran l’entendent',
  async ({ page }) => {
    await stubWakeLock(page);
    let encounterId: number | null = null;
    let suspended: number[] = [];
    try {
      suspended = await suspendActiveEncounters();
      await openKiosk(page);
      encounterId = await showFight(page);
      await watchVerdict(page);

      await gm('PATCH', `/api/encounters/${encounterId}`, { status: 'ended' });
      await expect(cover(page)).toBeVisible({ timeout: 15_000 });
      const history = await verdictHistory(page);
      expect(history.words).toEqual([]);
      expect(history.status).toContain('Le combat est terminé.');
      await expectBreathing(cover(page));
    } finally {
      if (encounterId !== null) await gm('DELETE', `/api/encounters/${encounterId}`);
      await resumeEncounters(suspended);
    }
  },
);

gmTest(
  'écran de table : une correction d’issue re-prononce le verdict, l’effacement le referme',
  async ({ page }) => {
    await stubWakeLock(page);
    let encounterId: number | null = null;
    let suspended: number[] = [];
    try {
      suspended = await suspendActiveEncounters();
      await openKiosk(page);
      encounterId = await showFight(page);
      await watchVerdict(page);
      const word = page.locator('.table-verdict-ink');
      const saying = page.locator('.table-verdict-saying');

      await gm('PATCH', `/api/encounters/${encounterId}`, { status: 'ended', outcome: 'win' });
      await expect(word).toHaveText('Victoire', { timeout: 15_000 });
      await expect(cover(page)).toBeVisible({ timeout: 20_000 });

      // Le MD corrige depuis le registre : le combat est refermé depuis quelques
      // secondes, sa clôture est encore fraîche — l'autre issue se prononce.
      await gm('PATCH', `/api/encounters/${encounterId}`, { outcome: 'loss' });
      await expect(word).toHaveText('Défaite', { timeout: 15_000 });
      await expect(saying).toHaveAttribute('data-punctuation', 'over');
      await expect(cover(page)).toBeVisible({ timeout: 20_000 });

      // L'issue est effacée : le pont — rien ne se prononce, l'écran le dit.
      await gm('PATCH', `/api/encounters/${encounterId}`, { outcome: null });
      await expect
        .poll(async () => (await verdictHistory(page)).status, { timeout: 15_000 })
        .toContain('Le combat est terminé.');
      await expect(cover(page)).toBeVisible({ timeout: 15_000 });
      expect((await verdictHistory(page)).words).toEqual(['Victoire', 'Défaite']);
    } finally {
      if (encounterId !== null) await gm('DELETE', `/api/encounters/${encounterId}`);
      await resumeEncounters(suspended);
    }
  },
);

gmTest(
  'écran de table : une correction pendant la lecture coupe le motif et prononce l’autre issue',
  async ({ page }) => {
    await stubAudio(page);
    await stubWakeLock(page);
    let encounterId: number | null = null;
    let suspended: number[] = [];
    try {
      suspended = await suspendActiveEncounters();
      await openKiosk(page);
      encounterId = await showFight(page);
      await watchVerdict(page);
      const word = page.locator('.table-verdict-ink');
      const status = page.locator('.table-band [role="status"]');

      await gm('PATCH', `/api/encounters/${encounterId}`, { status: 'ended', outcome: 'win' });
      await expect(word).toHaveText('Victoire', { timeout: 15_000 });
      await expect.poll(async () => (await soundLog(page)).notes).toBeGreaterThan(0);
      const first = await soundLog(page);

      // Le MD reprend son choix pendant la lecture : le motif de la victoire se
      // tait, celui de la défaite prend la suite — jamais l'un sur l'autre.
      await gm('PATCH', `/api/encounters/${encounterId}`, { outcome: 'loss' });
      await expect(word).toHaveText('Défaite', { timeout: 15_000 });
      await expect(status).toHaveText('Le combat est terminé : Défaite.');
      await expect
        .poll(
          async () => {
            const log = await soundLog(page);
            return log.cuts === 1 && log.notes > first.notes;
          },
          { timeout: 15_000 },
        )
        .toBe(true);
      await expect(cover(page)).toBeVisible({ timeout: 20_000 });
      expect((await verdictHistory(page)).words).toEqual(['Victoire', 'Défaite']);
    } finally {
      if (encounterId !== null) await gm('DELETE', `/api/encounters/${encounterId}`);
      await resumeEncounters(suspended);
    }
  },
);

gmTest(
  'écran de table : une correction pendant la fermeture du verdict se prononce quand même',
  async ({ page }) => {
    await stubWakeLock(page);
    let encounterId: number | null = null;
    let suspended: number[] = [];
    try {
      suspended = await suspendActiveEncounters();
      await openKiosk(page);
      encounterId = await showFight(page);
      await watchVerdict(page);
      const word = page.locator('.table-verdict-ink');
      const status = page.locator('.table-band [role="status"]');

      await gm('PATCH', `/api/encounters/${encounterId}`, { status: 'ended', outcome: 'win' });
      await expect(word).toHaveText('Victoire', { timeout: 15_000 });

      // Le verdict se referme : le MD corrige PENDANT le fondu de la page —
      // au bord même de la fermeture, image par image, pour arriver dans la
      // fenêtre des 600 ms même sur une machine lente. La correction doit
      // alors repartir de la phrase : le verdict revient à sa lecture au lieu
      // de laisser l'ancienne clôture l'effacer. (Si elle déborde la fenêtre,
      // le verdict s'est refermé : il se remonte depuis la couverture et
      // reprend sa lecture pareil — le test ne raterait que si la correction
      // ne se prononçait pas.)
      await page.waitForFunction(
        () => document.querySelector('.table-verdict')?.getAttribute('data-beat') === 'closing',
        null,
        { polling: 'raf', timeout: 15_000 },
      );
      await gm('PATCH', `/api/encounters/${encounterId}`, { outcome: 'loss' });

      // L'ancienne clôture ne l'efface pas : la correction se prononce — et
      // l'écran rend la couverture après l'avoir laissée lire.
      await expect(word).toHaveText('Défaite', { timeout: 15_000 });
      await expect(page.locator('.table-verdict')).toHaveAttribute('data-beat', 'saying', {
        timeout: 15_000,
      });
      await expect(status).toHaveText('Le combat est terminé : Défaite.');
      await expect(cover(page)).toBeVisible({ timeout: 20_000 });
      expect((await verdictHistory(page)).words).toEqual(['Victoire', 'Défaite']);
    } finally {
      if (encounterId !== null) await gm('DELETE', `/api/encounters/${encounterId}`);
      await resumeEncounters(suspended);
    }
  },
);

gmTest(
  'écran de table : un combat que l’écran ne montrait pas se termine en silence',
  async ({ page }) => {
    await stubWakeLock(page);
    let encounterId: number | null = null;
    let otherId: number | null = null;
    let suspended: number[] = [];
    try {
      suspended = await suspendActiveEncounters();
      await openKiosk(page);
      encounterId = await showFight(page);
      await watchVerdict(page);

      // Un AUTRE combat — en préparation, jamais montré à l'écran — se termine
      // côté MD avec la plus belle issue.
      const s = seed();
      const { encounter } = await gm<{ encounter: { id: number } }>(
        'POST',
        `/api/parties/${s.partyId}/encounters`,
        { name: 'Siège de la citadelle' },
      );
      otherId = encounter.id;
      await gm('PATCH', `/api/encounters/${otherId}`, { status: 'ended', outcome: 'epic_win' });
      await learnedEnd(page, otherId);

      // L'écran ne bouge pas : son combat continue, aucun verdict ne se prononce.
      await expect(page.locator('header.table-band')).toContainText('Garde du trône');
      await expect(page.getByRole('region', { name: 'Ordre du tour' })).toBeVisible();
      await expect(page.locator('.table-verdict')).toHaveCount(0);
      expect((await verdictHistory(page)).words).toEqual([]);
    } finally {
      for (const id of [encounterId, otherId]) {
        if (id !== null) await gm('DELETE', `/api/encounters/${id}`);
      }
      await resumeEncounters(suspended);
    }
  },
);

gmTest(
  'écran de table : le verdict a sa voix, la reprise du combat la coupe, le pont se tait',
  async ({ page }) => {
    await stubAudio(page);
    await stubWakeLock(page);
    let encounterId: number | null = null;
    let suspended: number[] = [];
    try {
      suspended = await suspendActiveEncounters();
      await openKiosk(page);
      encounterId = await showFight(page);
      const word = page.locator('.table-verdict-ink');
      const order = page.getByRole('region', { name: 'Ordre du tour' });
      // Le groupe masqué joue : silence.
      expect(await soundLog(page)).toEqual({ notes: 0, cuts: 0 });

      // Le verdict sonne — le timbre n'est jamais épinglé, seulement QU'il sonne.
      // Sa clôture naturelle ne coupe rien : le motif finit sous la couverture.
      await gm('PATCH', `/api/encounters/${encounterId}`, { status: 'ended', outcome: 'win' });
      await expect(word).toHaveText('Victoire', { timeout: 15_000 });
      await expect.poll(async () => (await soundLog(page)).notes).toBeGreaterThan(0);
      await expect(cover(page)).toBeVisible({ timeout: 20_000 });
      const said = await soundLog(page);
      expect(said.cuts).toBe(0);

      // Le combat revient : la couverture se lève, sans un son de plus (toujours
      // le tour du groupe masqué : pas de carillon).
      await gm('PATCH', `/api/encounters/${encounterId}`, { status: 'active' });
      await expect(cover(page)).toHaveCount(0, { timeout: 15_000 });
      await expect(order).toBeVisible();
      expect(await soundLog(page)).toEqual(said);

      // Un autre verdict sonne — et un combat qui le reprend PENDANT qu'il
      // parle le referme, et coupe son motif : le son du verdict ne joue pas
      // sur le combat revenu.
      await gm('PATCH', `/api/encounters/${encounterId}`, { status: 'ended', outcome: 'loss' });
      await expect(word).toHaveText('Défaite', { timeout: 15_000 });
      await expect.poll(async () => (await soundLog(page)).notes).toBeGreaterThan(said.notes);
      await gm('PATCH', `/api/encounters/${encounterId}`, { status: 'active' });
      await expect(word).toHaveCount(0, { timeout: 15_000 });
      await expect(order).toBeVisible();
      await expect.poll(async () => (await soundLog(page)).cuts).toBe(1);

      // Sans issue, le pont ne sonne pas : à la clôture du pont (plus tard que
      // l'instant où un motif partirait), rien n'a joué ni coupé.
      const before = await soundLog(page);
      await gm('PATCH', `/api/encounters/${encounterId}`, { status: 'ended' });
      await expect(cover(page)).toBeVisible({ timeout: 15_000 });
      expect(await soundLog(page)).toEqual(before);
    } finally {
      if (encounterId !== null) await gm('DELETE', `/api/encounters/${encounterId}`);
      await resumeEncounters(suspended);
    }
  },
);

gmTest.describe('écran de table en motion réduite — le verdict', () => {
  gmTest.use({ reducedMotion: 'reduce' });

  gmTest('le verdict s’écrit d’une pièce, et la couverture ne sème rien', async ({ page }) => {
    await stubWakeLock(page);
    let encounterId: number | null = null;
    let suspended: number[] = [];
    try {
      suspended = await suspendActiveEncounters();
      await openKiosk(page);
      await expect(cover(page).locator('.tmote--idle')).toHaveCount(0);
      encounterId = await showFight(page);

      await gm('PATCH', `/api/encounters/${encounterId}`, {
        status: 'ended',
        outcome: 'epic_win',
      });
      await expect(page.locator('.table-verdict-ink')).toHaveText('Victoire épique', {
        timeout: 15_000,
      });
      await expect(page.locator('.table-band [role="status"]')).toHaveText(
        'Le combat est terminé : Victoire épique.',
      );
      await expect(cover(page)).toBeVisible({ timeout: 20_000 });
      await expect(cover(page).locator('.tmote--idle')).toHaveCount(0);
    } finally {
      if (encounterId !== null) await gm('DELETE', `/api/encounters/${encounterId}`);
      await resumeEncounters(suspended);
    }
  });
});
