/**
 * Combat tracker: encounters, combatants (monsters grouped + players
 * multi-add), initiative, PATCH combatant (HP/temp-HP/concentration
 * mirrors, conditions sync), next-turn expiry, hidden-character purge,
 * deletes. Covers every .prepare site in routes/combat.ts and the two
 * condition-mirror helpers in routes/lib/conditions.ts.
 */
import { COMBAT_OUTCOMES } from '@table-sync/shared';
import {
  api,
  createCharacter,
  createParty,
  eq,
  type Fixtures,
  ok,
  type ServerHandle,
} from './harness.ts';

export async function run(base: string, fx: Fixtures, srv: ServerHandle): Promise<void> {
  const P = fx.partyId;

  // ---------- create encounter ----------
  let r = await api(base, 'POST', `/api/parties/${P}/encounters`, {
    token: fx.player.token,
    body: { name: 'X' },
  });
  eq(r.status, 403, 'create encounter non-GM → 403');
  r = await api(base, 'POST', `/api/parties/${P}/encounters`, { token: fx.gm.token, body: {} });
  eq(r.status, 400, 'create encounter no name → 400');

  r = await api(base, 'POST', `/api/parties/${P}/encounters`, {
    token: fx.gm.token,
    body: { name: 'Embuscade' },
  });
  eq(r.status, 201, 'create encounter');
  const enc = r.data.encounter;
  eq(enc.status, 'setup', 'starts in setup');

  // ---------- add monsters (grouped) ----------
  const goblin =
    srv.query(
      "SELECT slug, hit_dice FROM monsters WHERE name_fr LIKE '%obelin%' AND hit_dice IS NOT NULL LIMIT 1",
    ) ?? srv.query('SELECT slug, hit_dice FROM monsters WHERE hit_dice IS NOT NULL LIMIT 1');

  r = await api(base, 'POST', `/api/encounters/${enc.id}/combatants/monster`, {
    token: fx.gm.token,
    body: {},
  });
  eq(r.status, 400, 'add monster no slug → 400');
  r = await api(base, 'POST', `/api/encounters/${enc.id}/combatants/monster`, {
    token: fx.gm.token,
    body: { monsterSlug: 'pas-un-monstre' },
  });
  eq(r.status, 404, 'add unknown monster → 404');
  r = await api(base, 'POST', `/api/encounters/${enc.id}/combatants/monster`, {
    token: fx.player.token,
    body: { monsterSlug: goblin.slug },
  });
  eq(r.status, 403, 'add monster non-GM → 403');

  r = await api(base, 'POST', `/api/encounters/${enc.id}/combatants/monster`, {
    token: fx.gm.token,
    body: { monsterSlug: goblin.slug, count: 2 },
  });
  eq(r.status, 201, 'add 2 goblins');
  eq(r.data.combatants.length, 2, 'two combatants created');
  const gob1 = r.data.combatants[0];
  const gob2 = r.data.combatants[1];
  eq(gob1.groupId, gob2.groupId, 'goblins share a group');

  // same slug again → joins the existing group
  r = await api(base, 'POST', `/api/encounters/${enc.id}/combatants/monster`, {
    token: fx.gm.token,
    body: { monsterSlug: goblin.slug, count: 1, name: 'Gobelin éclaireur' },
  });
  eq(r.status, 201, 'third goblin joins group');
  eq(r.data.combatants[0].groupId, gob1.groupId, 'inherits group id');

  // ---------- add players ----------
  r = await api(base, 'POST', `/api/encounters/${enc.id}/combatants/player`, {
    token: fx.gm.token,
    body: {},
  });
  eq(r.status, 400, 'add player no ids → 400');
  r = await api(base, 'POST', `/api/encounters/${enc.id}/combatants/player`, {
    token: fx.player.token,
    body: { characterId: fx.charAlya.id },
  });
  eq(r.status, 403, 'add player non-GM → 403');
  r = await api(base, 'POST', `/api/encounters/${enc.id}/combatants/player`, {
    token: fx.gm.token,
    body: { characterId: 999999 },
  });
  eq(r.status, 404, 'add unknown character → 404');
  r = await api(base, 'POST', `/api/encounters/${enc.id}/combatants/player`, {
    token: fx.gm.token,
    body: { characterId: fx.charSecret.id },
  });
  eq(r.status, 400, 'hidden character cannot join a fight');

  const oParty = await createParty(base, fx.outsider.token, 'Hors-groupe');
  const oChar = await createCharacter(base, fx.outsider.token, oParty.id, { name: 'Étranger' });
  r = await api(base, 'POST', `/api/encounters/${enc.id}/combatants/player`, {
    token: fx.gm.token,
    body: { characterId: oChar.id },
  });
  eq(r.status, 400, 'character from another party → 400');

  r = await api(base, 'POST', `/api/encounters/${enc.id}/combatants/player`, {
    token: fx.gm.token,
    body: { characterIds: [fx.charAlya.id, fx.charBran.id] },
  });
  eq(r.status, 201, 'multi-add players');
  const alyaCombatant = r.data.combatants.find((c: any) => c.characterId === fx.charAlya.id);
  const branCombatant = r.data.combatants.find((c: any) => c.characterId === fx.charBran.id);
  ok(alyaCombatant && branCombatant, 'both players in the fight');
  eq(alyaCombatant.hitPoints, 20, 'combatant hp from sheet');

  // ---------- encounter list & detail ----------
  r = await api(base, 'GET', `/api/parties/${P}/encounters`, { token: fx.gm.token });
  eq(r.status, 200, 'GM encounter list');
  ok(r.data.encounters[0].roster.length > 0, 'roster aggregated');
  eq(r.data.encounters[0].combatantCount, 5, 'all combatants counted');
  // Le CombatWidget polle cette liste toutes les 30 s : ETag → 304 quand le
  // corps est stable. Le hash couvre le corps SERVI : deux lecteurs ne PARTAGENT
  // un ETag que si leurs corps sont octets pour octets identiques (aucune fuite
  // possible — si le corps diffère, l'ETag diffère et le 304 ne vient pas).
  // GOTCHA fixture : quand le joueur appartient à TOUTES les rencontres, sa
  // liste est byte-identique à celle du MD → même ETag → son GET conditionnel
  // répond 304 légitimement. Ne JAMAIS assert 200 cross-appelant ici (cet
  // assert a avorté le module au milieu du flux membership → 409 en cascade
  // dans correspondance + websocket sync).
  const listEtag = r.headers?.get('etag');
  ok(!!listEtag, 'encounter list carries an ETag');
  if (listEtag) {
    const r304 = await api(base, 'GET', `/api/parties/${P}/encounters`, {
      token: fx.gm.token,
      headers: { 'If-None-Match': listEtag },
    });
    eq(r304.status, 304, 'encounter list revalidates to 304');
  }

  r = await api(base, 'GET', `/api/parties/${P}/encounters`, { token: fx.player.token });
  ok(
    r.data.encounters.some((e: any) => e.id === enc.id),
    'player sees fights they are in',
  );

  await api(base, 'POST', '/api/parties/join', {
    token: fx.player2.token,
    body: { inviteCode: fx.inviteCode },
  });
  r = await api(base, 'GET', `/api/parties/${P}/encounters`, { token: fx.player2.token });
  eq(r.data.encounters.length, 0, 'player without combatant sees no fights');
  await api(base, 'DELETE', `/api/parties/${P}/members/${fx.player2.userId}`, {
    token: fx.gm.token,
  });

  r = await api(base, 'GET', `/api/encounters/${enc.id}`, { token: fx.gm.token });
  eq(r.status, 200, 'GM detail');
  ok(
    r.data.encounter.combatants.every((c: any) => c.hitPoints !== null),
    'GM sees all HP',
  );
  // Détail pollé par la fiche (SA rencontre active) : même négociation ETag.
  const detailEtag = r.headers?.get('etag');
  ok(!!detailEtag, 'encounter detail carries an ETag');
  if (detailEtag) {
    const r304 = await api(base, 'GET', `/api/encounters/${enc.id}`, {
      token: fx.gm.token,
      headers: { 'If-None-Match': detailEtag },
    });
    eq(r304.status, 304, 'encounter detail revalidates to 304');
  }

  r = await api(base, 'GET', `/api/encounters/${enc.id}`, { token: fx.player.token });
  eq(r.status, 200, 'player detail (in encounter)');
  const own = r.data.encounter.combatants.find((c: any) => c.id === branCombatant.id);
  ok(own.hitPoints !== null, 'own combatant keeps HP');
  const otherPlayer = r.data.encounter.combatants.find((c: any) => c.id === alyaCombatant.id);
  eq(otherPlayer.hitPoints, null, "another player's HP redacted");
  eq(otherPlayer.dying, undefined, 'healthy redacted player: no dying flag (#168)');
  const hiddenHp = r.data.encounter.combatants.find((c: any) => c.type === 'monster');
  eq(hiddenHp.hitPoints, null, 'monster HP redacted for players');
  ok(hiddenHp.feeling !== undefined, 'monster gets a feeling tier');

  // #168 — un joueur à 0 PV (mourant, pas vaincu) : la vue rédigée porte
  // l'indicateur dying=true (l'état apparent sans les nombres).
  r = await api(base, 'PATCH', `/api/combatants/${alyaCombatant.id}`, {
    token: fx.gm.token,
    body: { hitPoints: 0 },
  });
  eq(r.status, 200, 'GM drops Alya to 0');
  r = await api(base, 'GET', `/api/encounters/${enc.id}`, { token: fx.player.token });
  const dyingPlayer = r.data.encounter.combatants.find((c: any) => c.id === alyaCombatant.id);
  eq(dyingPlayer.dying, true, 'redacted dying player carries dying=true (#168)');
  // restaure l'état pour la suite du module
  await api(base, 'PATCH', `/api/combatants/${alyaCombatant.id}`, {
    token: fx.gm.token,
    body: { hitPoints: alyaCombatant.hitPoints ?? 10 },
  });

  r = await api(base, 'GET', `/api/encounters/${enc.id}`, { token: fx.outsider.token });
  eq(r.status, 403, 'detail non-member → 403');
  r = await api(base, 'GET', '/api/encounters/999999', { token: fx.gm.token });
  eq(r.status, 404, 'detail 404');

  // ---------- patch encounter ----------
  r = await api(base, 'PATCH', `/api/encounters/${enc.id}`, { token: fx.gm.token, body: {} });
  eq(r.status, 400, 'patch encounter no fields → 400');
  r = await api(base, 'PATCH', '/api/encounters/999999', {
    token: fx.gm.token,
    body: { name: 'X' },
  });
  eq(r.status, 404, 'patch encounter 404');
  r = await api(base, 'PATCH', `/api/encounters/${enc.id}`, {
    token: fx.player.token,
    body: { name: 'X' },
  });
  eq(r.status, 403, 'patch encounter non-GM → 403');
  r = await api(base, 'PATCH', `/api/encounters/${enc.id}`, {
    token: fx.gm.token,
    body: { name: 'Embuscade gobeline' },
  });
  eq(r.status, 200, 'patch encounter name');
  eq(r.data.encounter.name, 'Embuscade gobeline', 'encounter renamed');

  // ---------- initiative ----------
  r = await api(
    base,
    'PATCH',
    `/api/encounters/${enc.id}/combatants/${branCombatant.id}/initiative`,
    {
      token: fx.player.token,
      body: { initiative: 15 },
    },
  );
  eq(r.status, 200, 'player sets own initiative');
  eq(
    srv.query('SELECT initiative AS i FROM combatants WHERE id = ?', branCombatant.id).i,
    15,
    'initiative stored',
  );

  r = await api(base, 'PATCH', `/api/encounters/${enc.id}/combatants/${gob1.id}/initiative`, {
    token: fx.player.token,
    body: { initiative: 18 },
  });
  eq(r.status, 403, "player cannot set a monster's initiative");

  r = await api(base, 'PATCH', '/api/encounters/999999/combatants/1/initiative', {
    token: fx.gm.token,
    body: { initiative: 5 },
  });
  eq(r.status, 404, 'initiative unknown encounter → 404');
  r = await api(base, 'PATCH', `/api/encounters/${enc.id}/combatants/999999/initiative`, {
    token: fx.gm.token,
    body: { initiative: 5 },
  });
  eq(r.status, 404, 'initiative unknown combatant → 404');
  r = await api(
    base,
    'PATCH',
    `/api/encounters/${enc.id}/combatants/${alyaCombatant.id}/initiative`,
    {
      token: fx.outsider.token,
      body: { initiative: 5 },
    },
  );
  eq(r.status, 403, 'initiative non-member → 403');

  // grouped monster: GM sets one goblin → whole group
  r = await api(base, 'PATCH', `/api/encounters/${enc.id}/combatants/${gob1.id}/initiative`, {
    token: fx.gm.token,
    body: { initiative: 10 },
  });
  eq(r.status, 200, 'GM sets group initiative');
  const groupRows = srv.queryAll(
    'SELECT initiative AS i FROM combatants WHERE group_id = ?',
    gob1.groupId,
  );
  ok(
    groupRows.every((g: any) => g.i === 10),
    'entire group shares initiative',
  );

  // single combatant set by GM (Alya — player-type, ungrouped)
  r = await api(
    base,
    'PATCH',
    `/api/encounters/${enc.id}/combatants/${alyaCombatant.id}/initiative`,
    {
      token: fx.gm.token,
      body: { initiative: 20 },
    },
  );
  eq(r.status, 200, 'GM sets single initiative');
  eq(
    srv.query('SELECT initiative AS i FROM combatants WHERE id = ?', alyaCombatant.id).i,
    20,
    'single initiative stored',
  );

  // ---------- patch combatant ----------
  r = await api(base, 'PATCH', '/api/combatants/999999', {
    token: fx.gm.token,
    body: { hitPoints: 5 },
  });
  eq(r.status, 404, 'patch combatant 404');
  r = await api(base, 'PATCH', `/api/combatants/${alyaCombatant.id}`, {
    token: fx.player.token,
    body: { hitPoints: 5 },
  });
  eq(r.status, 403, 'patch combatant non-GM → 403');
  r = await api(base, 'PATCH', `/api/combatants/${alyaCombatant.id}`, {
    token: fx.gm.token,
    body: {},
  });
  eq(r.status, 400, 'patch combatant no fields → 400');

  r = await api(base, 'PATCH', `/api/combatants/${gob1.id}`, {
    token: fx.gm.token,
    body: {
      name: 'Gobelin alpha',
      count: 2,
      armorClass: 15,
      maxHitPoints: 12,
      cardColor: '#ff0000',
      hitPoints: 12,
    },
  });
  eq(r.status, 200, 'patch monster fields');
  eq(r.data.combatant.defeated, false, 'hp > 0 clears defeated');
  eq(
    srv.query('SELECT card_color AS c FROM combatants WHERE id = ?', gob1.id).c,
    '#ff0000',
    'card color stored',
  );

  // HP 0 → defeated auto-set
  r = await api(base, 'PATCH', `/api/combatants/${gob1.id}`, {
    token: fx.gm.token,
    body: { hitPoints: 0 },
  });
  eq(r.data.combatant.defeated, true, 'hp 0 → defeated');

  // HP mirror to sheet: Alya takes damage via the tracker
  r = await api(base, 'PATCH', `/api/combatants/${alyaCombatant.id}`, {
    token: fx.gm.token,
    body: { hitPoints: 8 },
  });
  eq(
    srv.query('SELECT current_hp AS h FROM characters WHERE id = ?', fx.charAlya.id).h,
    8,
    'tracker damage mirrors to sheet',
  );
  r = await api(base, 'PATCH', `/api/combatants/${alyaCombatant.id}`, {
    token: fx.gm.token,
    body: { maxHitPoints: 25 },
  });
  eq(
    srv.query('SELECT max_hp AS h FROM characters WHERE id = ?', fx.charAlya.id).h,
    25,
    'tracker max hp mirrors',
  );

  // temp-HP absorption: Bran has 5 temp hp, tracker hit for 3 → absorbed
  await api(base, 'PATCH', `/api/characters/${fx.charBran.id}`, {
    token: fx.player.token,
    body: { tempHp: 5, currentHp: 12 },
  });
  r = await api(base, 'PATCH', `/api/combatants/${branCombatant.id}`, {
    token: fx.gm.token,
    body: { hitPoints: 9 },
  });
  eq(r.status, 200, 'temp-absorbed hit');
  eq(r.data.combatant.hitPoints, 12, 'fully absorbed hit leaves the tracker row unchanged');
  eq(
    srv.query('SELECT current_hp AS h FROM characters WHERE id = ?', fx.charBran.id).h,
    12,
    'sheet hp unchanged',
  );
  eq(
    srv.query('SELECT temp_hp AS t FROM characters WHERE id = ?', fx.charBran.id).t,
    2,
    'temp hp partially consumed',
  );

  // concentration: damage while concentrating → the save requirement travels
  // on the combat:change WS event (echo-exempt), not the HTTP response.
  await api(base, 'PATCH', `/api/characters/${fx.charBran.id}`, {
    token: fx.player.token,
    body: { concentrating: true, currentHp: 12 },
  });
  const ws = new WebSocket(
    `${base.replace(/^http/, 'ws')}/ws?token=${encodeURIComponent(fx.gm.token)}`,
  );
  const wsMessages: any[] = [];
  ws.addEventListener('message', (ev) => wsMessages.push(JSON.parse(String(ev.data))));
  await new Promise<void>((resolve) => ws.addEventListener('open', () => resolve()));
  r = await api(base, 'PATCH', `/api/combatants/${branCombatant.id}`, {
    token: fx.gm.token,
    body: { hitPoints: 6 },
  });
  eq(r.status, 200, 'concentration-damage patch ok');
  const wsConc = await new Promise<any>((resolve, reject) => {
    const started = Date.now();
    const t = setInterval(() => {
      const hit = wsMessages.find((m) => m.type === 'combat:change' && m.concentration);
      if (hit) {
        clearInterval(t);
        resolve(hit.concentration);
      } else if (Date.now() - started > 5000) {
        clearInterval(t);
        reject(new Error('no concentration on ws'));
      }
    }, 25);
  });
  eq(wsConc.damage, 6, 'concentration save triggered (via WS)');
  eq(wsConc.dc, 10, 'dc 10 for 6 damage');
  // CodeRabbit #281 : combat:change doit porter encounterId quand la route la
  // connaît (combats parallèles — sinon les clients retombent en refresh large).
  const wsCombatChange = wsMessages.find((m) => m.type === 'combat:change');
  ok(wsCombatChange !== undefined, 'combat:change received on patch');
  eq(typeof wsCombatChange.encounterId, 'number', 'combat:change carries encounterId');
  ws.close();

  // unconscious via tracker → concentration auto-ends on the sheet
  r = await api(base, 'PATCH', `/api/combatants/${branCombatant.id}`, {
    token: fx.gm.token,
    body: { hitPoints: 0 },
  });
  eq(
    srv.query('SELECT concentrating AS c FROM characters WHERE id = ?', fx.charBran.id).c,
    0,
    'concentration ended at 0 hp',
  );

  // conditions tracker → sheet mirror
  r = await api(base, 'PATCH', `/api/combatants/${branCombatant.id}`, {
    token: fx.gm.token,
    body: { conditions: [{ name: 'Empoisonné', duration: 3 }], hitPoints: 10 },
  });
  ok(
    srv
      .query('SELECT conditions AS c FROM characters WHERE id = ?', fx.charBran.id)
      .c.includes('Empoisonné'),
    'condition mirrored to sheet',
  );
  r = await api(base, 'PATCH', `/api/combatants/${branCombatant.id}`, {
    token: fx.gm.token,
    body: { conditions: [] },
  });
  ok(
    !srv
      .query('SELECT conditions AS c FROM characters WHERE id = ?', fx.charBran.id)
      .c.includes('Empoisonné'),
    'condition removal mirrored',
  );

  // incapacitating condition via tracker breaks concentration
  await api(base, 'PATCH', `/api/characters/${fx.charBran.id}`, {
    token: fx.player.token,
    body: { concentrating: true },
  });
  r = await api(base, 'PATCH', `/api/combatants/${branCombatant.id}`, {
    token: fx.gm.token,
    body: { conditions: [{ name: 'Paralysé', duration: 1 }] },
  });
  eq(r.data.concentrationBroken, 'Paralysé', 'paralyzed breaks concentration');

  // conditions sheet → tracker mirror (routes/lib/conditions.ts)
  r = await api(base, 'PATCH', `/api/characters/${fx.charAlya.id}`, {
    token: fx.gm.token,
    body: { conditions: ['Aveuglé'] },
  });
  let combatantConds = JSON.parse(
    srv.query('SELECT conditions AS c FROM combatants WHERE id = ?', alyaCombatant.id).c,
  );
  ok(
    combatantConds.some((c: any) => c.name === 'Aveuglé'),
    'sheet condition mirrored to tracker',
  );
  r = await api(base, 'PATCH', `/api/characters/${fx.charAlya.id}`, {
    token: fx.gm.token,
    body: { conditions: [] },
  });
  combatantConds = JSON.parse(
    srv.query('SELECT conditions AS c FROM combatants WHERE id = ?', alyaCombatant.id).c,
  );
  ok(
    !combatantConds.some((c: any) => c.name === 'Aveuglé'),
    'sheet condition removal mirrored to tracker',
  );

  // sheet HP patch mirrors to combatants (characters.ts mirror branch)
  r = await api(base, 'PATCH', `/api/characters/${fx.charAlya.id}`, {
    token: fx.gm.token,
    body: { currentHp: 18, maxHp: 25 },
  });
  eq(
    srv.query('SELECT hit_points AS h FROM combatants WHERE id = ?', alyaCombatant.id).h,
    18,
    'sheet hp mirrors to tracker',
  );
  eq(
    srv.query('SELECT max_hit_points AS m FROM combatants WHERE id = ?', alyaCombatant.id).m,
    25,
    'sheet max mirrors',
  );

  // ---------- next-turn ----------
  r = await api(base, 'POST', `/api/encounters/${enc.id}/next-turn`, { token: fx.player.token });
  eq(r.status, 403, 'next-turn non-GM → 403');
  r = await api(base, 'POST', '/api/encounters/999999/next-turn', { token: fx.gm.token });
  eq(r.status, 404, 'next-turn 404');

  r = await api(base, 'POST', `/api/encounters/${enc.id}/next-turn`, { token: fx.gm.token });
  eq(r.status, 200, 'setup → active');
  eq(r.data.encounter.status, 'active', 'combat active');
  eq(r.data.encounter.round, 1, 'round 1');

  // end Alya's turn → Bran; Bran carries a duration-1 'Empoisonné' that expires on his end
  await api(base, 'PATCH', `/api/characters/${fx.charBran.id}`, {
    token: fx.player.token,
    body: { conditions: ['Empoisonné'] },
  });
  r = await api(base, 'POST', `/api/encounters/${enc.id}/next-turn`, { token: fx.gm.token });
  eq(r.data.encounter.turnIndex, 1, 'turn passes to Bran');

  // goblins carry a duration-2 condition that decrements when their turn ends
  await api(base, 'PATCH', `/api/combatants/${gob1.id}`, {
    token: fx.gm.token,
    body: { conditions: [{ name: 'Aveuglé', duration: 2 }], defeated: false, hitPoints: 5 },
  });

  r = await api(base, 'POST', `/api/encounters/${enc.id}/next-turn`, { token: fx.gm.token });
  // ends Bran's turn: his Empoisonné (sheet-added, duration null) stays until removed;
  // move to goblins
  eq(r.status, 200, 'next turn');
  const branConds = JSON.parse(
    srv.query('SELECT conditions AS c FROM combatants WHERE id = ?', branCombatant.id).c,
  );
  ok(
    branConds.some((c: any) => c.name === 'Empoisonné' && c.duration === null),
    'sheet-added condition has no duration',
  );

  // end the goblins' turn → their Aveuglé decrements to 1
  r = await api(base, 'POST', `/api/encounters/${enc.id}/next-turn`, { token: fx.gm.token });
  eq(r.data.encounter.round, 2, 'round wrapped after the group');
  const gobConds = JSON.parse(
    srv.query('SELECT conditions AS c FROM combatants WHERE id = ?', gob1.id).c,
  );
  eq(gobConds.find((c: any) => c.name === 'Aveuglé')?.duration, 1, 'duration decremented');

  // a duration-1 condition expires on turn end and leaves the player sheet
  await api(base, 'PATCH', `/api/combatants/${branCombatant.id}`, {
    token: fx.gm.token,
    body: { conditions: [{ name: 'Engourdi', duration: 1 }] },
  });
  // cycle turns until Bran's turn ends (round 2: Alya → Bran → goblins)
  await api(base, 'POST', `/api/encounters/${enc.id}/next-turn`, { token: fx.gm.token }); // end Alya
  r = await api(base, 'POST', `/api/encounters/${enc.id}/next-turn`, { token: fx.gm.token }); // end Bran → Engourdi expires
  ok(
    !srv
      .query('SELECT conditions AS c FROM characters WHERE id = ?', fx.charBran.id)
      .c.includes('Engourdi'),
    'expired condition leaves the sheet',
  );

  // all defeated → 400
  const encDead = (
    await api(base, 'POST', `/api/parties/${P}/encounters`, {
      token: fx.gm.token,
      body: { name: 'Duel' },
    })
  ).data.encounter;
  const deadMonster = (
    await api(base, 'POST', `/api/encounters/${encDead.id}/combatants/monster`, {
      token: fx.gm.token,
      body: { monsterSlug: goblin.slug },
    })
  ).data.combatants[0];
  await api(base, 'PATCH', `/api/combatants/${deadMonster.id}`, {
    token: fx.gm.token,
    body: { hitPoints: 0 },
  });
  r = await api(base, 'POST', `/api/encounters/${encDead.id}/next-turn`, { token: fx.gm.token });
  eq(r.status, 400, 'no active combatant → 400');

  // ---------- end-my-turn (player-initiated advance) ----------
  r = await api(base, 'POST', `/api/encounters/${encDead.id}/end-my-turn`, {
    token: fx.player.token,
  });
  eq(r.status, 400, 'end-my-turn before combat starts → 400');
  r = await api(base, 'POST', '/api/encounters/999999/end-my-turn', { token: fx.gm.token });
  eq(r.status, 404, 'end-my-turn 404');
  r = await api(base, 'POST', `/api/encounters/${enc.id}/end-my-turn`, {
    token: fx.player2.token,
  });
  eq(r.status, 403, 'end-my-turn without a combatant → 403');

  // Deterministic fight: goblin (init 20) acts before Bran (init 5, bob's
  // character) — so ending Bran's turn wraps the round.
  const encTurn = (
    await api(base, 'POST', `/api/parties/${P}/encounters`, {
      token: fx.gm.token,
      body: { name: 'Tour du joueur' },
    })
  ).data.encounter;
  const turnGob = (
    await api(base, 'POST', `/api/encounters/${encTurn.id}/combatants/monster`, {
      token: fx.gm.token,
      body: { monsterSlug: goblin.slug, count: 1 },
    })
  ).data.combatants[0];
  const turnBran = (
    await api(base, 'POST', `/api/encounters/${encTurn.id}/combatants/player`, {
      token: fx.gm.token,
      body: { characterId: fx.charBran.id },
    })
  ).data.combatants[0];
  await api(base, 'PATCH', `/api/encounters/${encTurn.id}/combatants/${turnGob.id}/initiative`, {
    token: fx.gm.token,
    body: { initiative: 20 },
  });
  await api(base, 'PATCH', `/api/encounters/${encTurn.id}/combatants/${turnBran.id}/initiative`, {
    token: fx.player.token,
    body: { initiative: 5 },
  });
  await api(base, 'POST', `/api/encounters/${encTurn.id}/next-turn`, { token: fx.gm.token }); // start: goblin
  await api(base, 'POST', `/api/encounters/${encTurn.id}/next-turn`, { token: fx.gm.token }); // → Bran

  // It IS Bran's turn, but the GM's characters aren't in this fight —
  // ownership of a current-turn combatant, not the GM role, opens the advance
  r = await api(base, 'POST', `/api/encounters/${encTurn.id}/end-my-turn`, {
    token: fx.gm.token,
  });
  eq(r.status, 403, "end-my-turn from a user whose character isn't in the turn → 403");

  // Bran's owner closes his turn: advance + round wrap by the player
  await api(base, 'PATCH', `/api/combatants/${turnBran.id}`, {
    token: fx.gm.token,
    body: { conditions: [{ name: 'Engourdi', duration: 1 }] },
  });
  r = await api(base, 'POST', `/api/encounters/${encTurn.id}/end-my-turn`, {
    token: fx.player.token,
  });
  eq(r.status, 200, 'player ends own turn');
  eq(r.data.encounter.round, 2, 'player advance wraps the round');
  const afterTurn = (
    await api(base, 'GET', `/api/encounters/${encTurn.id}`, { token: fx.gm.token })
  ).data.encounter;
  eq(afterTurn.combatants[afterTurn.turnIndex].id, turnGob.id, 'turn passed to the goblin');
  ok(
    !JSON.parse(
      srv.query('SELECT conditions AS c FROM combatants WHERE id = ?', turnBran.id).c,
    ).some((c: any) => c.name === 'Engourdi'),
    'player-ended turn expires tracker conditions',
  );
  ok(
    !srv
      .query('SELECT conditions AS c FROM characters WHERE id = ?', fx.charBran.id)
      .c.includes('Engourdi'),
    'expired condition leaves the sheet',
  );

  // Goblin holds the turn now — Bran's owner is locked out
  r = await api(base, 'POST', `/api/encounters/${encTurn.id}/end-my-turn`, {
    token: fx.player.token,
  });
  eq(r.status, 403, 'end-my-turn when not your turn → 403');
  await api(base, 'PATCH', `/api/encounters/${encTurn.id}`, {
    token: fx.gm.token,
    body: { status: 'ended' },
  });
  r = await api(base, 'POST', `/api/encounters/${encTurn.id}/end-my-turn`, {
    token: fx.gm.token,
  });
  eq(r.status, 400, 'end-my-turn after combat ended → 400');
  await api(base, 'DELETE', `/api/encounters/${encTurn.id}`, { token: fx.gm.token });

  // ---------- hidden character purge ----------
  const sneaky = await createCharacter(base, fx.gm.token, P, { name: 'Filou' });
  const enc2 = (
    await api(base, 'POST', `/api/parties/${P}/encounters`, {
      token: fx.gm.token,
      body: { name: 'Repérage' },
    })
  ).data.encounter;
  await api(base, 'POST', `/api/encounters/${enc2.id}/combatants/player`, {
    token: fx.gm.token,
    body: { characterId: sneaky.id },
  });
  ok(
    srv.query('SELECT COUNT(*) AS c FROM combatants WHERE encounter_id = ?', enc2.id).c === 1,
    'sneaky in encounter',
  );
  await api(base, 'PATCH', `/api/characters/${sneaky.id}`, {
    token: fx.gm.token,
    body: { hidden: true },
  });
  eq(
    srv.query('SELECT COUNT(*) AS c FROM combatants WHERE encounter_id = ?', enc2.id).c,
    0,
    'hidden character pulled from non-ended fights',
  );

  // ---------- GM name mask (hidden enemy names) ----------
  const encMask = (
    await api(base, 'POST', `/api/parties/${P}/encounters`, {
      token: fx.gm.token,
      body: { name: 'Mystère' },
    })
  ).data.encounter;

  // masked at add time — every group member carries the mask
  r = await api(base, 'POST', `/api/encounters/${encMask.id}/combatants/monster`, {
    token: fx.gm.token,
    body: { monsterSlug: goblin.slug, count: 2, name: 'Ombre encapuchonnée', nameHidden: true },
  });
  eq(r.status, 201, 'add masked monster group');
  ok(
    r.data.combatants.every((c: any) => c.nameHidden === true),
    'group created masked',
  );
  ok(
    r.data.combatants.every((c: any) => c.name === 'Ombre encapuchonnée'),
    'GM keeps the real name',
  );
  const masked1 = r.data.combatants[0];

  // an unmasked monster of another type stays readable
  const wolf =
    srv.query(
      "SELECT slug FROM monsters WHERE name_fr LIKE '%oup%' AND hit_dice IS NOT NULL LIMIT 1",
    ) ??
    srv.query(
      'SELECT slug FROM monsters WHERE hit_dice IS NOT NULL AND slug != ? LIMIT 1',
      goblin.slug,
    );
  const openMon = (
    await api(base, 'POST', `/api/encounters/${encMask.id}/combatants/monster`, {
      token: fx.gm.token,
      body: { monsterSlug: wolf.slug, count: 1 },
    })
  ).data.combatants[0];
  eq(openMon.nameHidden, false, 'plain add stays unmasked');

  // a player combatant so fx.player can read the detail
  await api(base, 'POST', `/api/encounters/${encMask.id}/combatants/player`, {
    token: fx.gm.token,
    body: { characterId: fx.charBran.id },
  });

  // player view: placeholder + flag, real name never leaves the server
  r = await api(base, 'GET', `/api/encounters/${encMask.id}`, { token: fx.player.token });
  const pMasked = r.data.encounter.combatants.find((c: any) => c.id === masked1.id);
  eq(pMasked.name, 'Créature inconnue', 'player reads the placeholder name');
  eq(pMasked.nameHidden, true, 'mask flag travels for UI marks');
  eq(
    r.data.encounter.combatants.find((c: any) => c.id === openMon.id).name,
    srv.query('SELECT name_fr AS n FROM monsters WHERE slug = ?', wolf.slug).n,
    'unmasked monster name stays readable',
  );
  ok(
    !JSON.stringify(r.data.encounter.combatants).includes('Ombre'),
    'real name absent from the player payload',
  );

  // GM view: real name + flag
  r = await api(base, 'GET', `/api/encounters/${encMask.id}`, { token: fx.gm.token });
  eq(
    r.data.encounter.combatants.find((c: any) => c.id === masked1.id).name,
    'Ombre encapuchonnée',
    'GM still reads the real name',
  );

  // roster: the register masks the group for players
  r = await api(base, 'GET', `/api/parties/${P}/encounters`, { token: fx.player.token });
  const maskSummary = r.data.encounters.find((e: any) => e.id === encMask.id);
  const maskEntry = maskSummary.roster.find((x: any) => x.name === 'Créature inconnue');
  ok(maskEntry && maskEntry.count === 2, 'roster masks the group');
  ok(!JSON.stringify(maskSummary.roster).includes('Ombre'), 'roster leaks nothing');

  // Écran de table (?view=table) : la liste lui arrive SANS roster — la
  // projection MD y porte le vrai nom du monstre masqué. La liste ordinaire
  // du MD le garde, et le drapeau ne change rien pour un joueur (roster déjà
  // rédigé). Le compte de combattants voyage toujours.
  r = await api(base, 'GET', `/api/parties/${P}/encounters?view=table`, { token: fx.gm.token });
  eq(r.status, 200, 'table view: GM list');
  const tableSummary = r.data.encounters.find((e: any) => e.id === encMask.id);
  eq(tableSummary.roster.length, 0, 'table view: the list carries no roster');
  eq(tableSummary.combatantCount, 4, 'table view: the combatant count still travels');
  ok(
    !JSON.stringify(r.data).includes('Ombre'),
    'table view: real name absent from the list payload',
  );
  r = await api(base, 'GET', `/api/parties/${P}/encounters`, { token: fx.gm.token });
  ok(
    JSON.stringify(r.data.encounters.find((e: any) => e.id === encMask.id).roster).includes(
      'Ombre',
    ),
    'GM list still reads the real name in the roster',
  );
  r = await api(base, 'GET', `/api/parties/${P}/encounters?view=table`, {
    token: fx.player.token,
  });
  const playerTable = r.data.encounters.find((e: any) => e.id === encMask.id);
  ok(playerTable && playerTable.roster.length > 0, 'table view flag: player roster still served');
  ok(
    !JSON.stringify(playerTable.roster).includes('Ombre'),
    'table view flag: player roster redacted',
  );

  // joining the masked group without the flag → whole group stays coherent
  r = await api(base, 'POST', `/api/encounters/${encMask.id}/combatants/monster`, {
    token: fx.gm.token,
    body: { monsterSlug: goblin.slug, count: 1, name: 'Ombre encapuchonnée' },
  });
  eq(r.data.combatants[0].nameHidden, true, 'late joiner inherits the group mask');

  // mask toggle is GM-only
  r = await api(base, 'PATCH', `/api/combatants/${masked1.id}`, {
    token: fx.player.token,
    body: { nameHidden: false },
  });
  eq(r.status, 403, 'mask toggle non-GM → 403');

  // reveal from the card → group-wide, player sees the name
  r = await api(base, 'PATCH', `/api/combatants/${masked1.id}`, {
    token: fx.gm.token,
    body: { nameHidden: false },
  });
  eq(r.data.combatant.nameHidden, false, 'reveal returns the state');
  const maskRows = srv.queryAll(
    'SELECT name_hidden AS n FROM combatants WHERE group_id = ?',
    masked1.groupId,
  );
  ok(
    maskRows.every((x: any) => x.n === 0),
    'whole group unmasked',
  );
  r = await api(base, 'GET', `/api/encounters/${encMask.id}`, { token: fx.player.token });
  eq(
    r.data.encounter.combatants.find((c: any) => c.id === masked1.id).name,
    'Ombre encapuchonnée',
    'player sees the revealed name',
  );

  // hide again → placeholder returns
  await api(base, 'PATCH', `/api/combatants/${masked1.id}`, {
    token: fx.gm.token,
    body: { nameHidden: true },
  });
  r = await api(base, 'GET', `/api/encounters/${encMask.id}`, { token: fx.player.token });
  eq(
    r.data.encounter.combatants.find((c: any) => c.id === masked1.id).name,
    'Créature inconnue',
    're-hidden → placeholder again',
  );

  // ---------- Écran de table (?view=table) ----------
  // Le MD y lit SA rencontre comme la table : monstres rédigés (nom masqué,
  // slug, PV, CA → état apparent), personnages entiers. Le vrai nom ne doit
  // JAMAIS quitter le serveur sur cette lecture.
  r = await api(base, 'GET', `/api/encounters/${encMask.id}?view=table`, {
    token: fx.gm.token,
  });
  eq(r.status, 200, 'table view: GM detail');
  const tMasked = r.data.encounter.combatants.find((c: any) => c.id === masked1.id);
  eq(tMasked.name, 'Créature inconnue', 'table view: masked monster reads the placeholder');
  eq(tMasked.monsterSlug, null, 'table view: masked slug redacted');
  eq(tMasked.nameHidden, true, 'table view: mask flag travels');
  eq(tMasked.hitPoints, null, 'table view: masked monster HP redacted');
  eq(tMasked.maxHitPoints, null, 'table view: masked monster max HP redacted');
  eq(tMasked.armorClass, null, 'table view: masked monster AC redacted');
  ok(tMasked.feeling !== undefined, 'table view: masked monster gets a feeling tier');
  const tOpen = r.data.encounter.combatants.find((c: any) => c.id === openMon.id);
  eq(
    tOpen.name,
    srv.query('SELECT name_fr AS n FROM monsters WHERE slug = ?', wolf.slug).n,
    'table view: unmasked monster keeps its name',
  );
  eq(tOpen.hitPoints, null, 'table view: unmasked monster HP redacted too');
  ok(tOpen.feeling !== undefined, 'table view: unmasked monster gets a feeling tier');
  const tPlayer = r.data.encounter.combatants.find((c: any) => c.characterId === fx.charBran.id);
  ok(tPlayer.hitPoints !== null, 'table view: player combatant keeps its HP');
  ok(tPlayer.maxHitPoints !== null, 'table view: player combatant keeps its max HP');
  eq(tPlayer.dying, undefined, 'table view: no dying flag on whole characters');
  ok(
    !JSON.stringify(r.data.encounter.combatants).includes('Ombre'),
    'table view: real name absent from the payload',
  );
  // Deux corps distincts → deux ETag : un 304 de la vue MD ne peut jamais
  // servir la vue table (le hash couvre le corps servi).
  r = await api(base, 'GET', `/api/encounters/${encMask.id}`, { token: fx.gm.token });
  const gmEtag = r.headers?.get('etag');
  const rTable = await api(base, 'GET', `/api/encounters/${encMask.id}?view=table`, {
    token: fx.gm.token,
    headers: { 'If-None-Match': gmEtag ?? '' },
  });
  eq(rTable.status, 200, 'table view does not revalidate against the GM ETag');
  // Le drapeau ne change RIEN pour un joueur : sa vue est déjà rédigée.
  r = await api(base, 'GET', `/api/encounters/${encMask.id}?view=table`, {
    token: fx.player.token,
  });
  eq(r.status, 200, 'table view flag: player detail still 200');
  ok(
    r.data.encounter.combatants.find((c: any) => c.characterId === fx.charBran.id).hitPoints !==
      null,
    'table view flag: player still reads own HP',
  );
  await api(base, 'DELETE', `/api/encounters/${encMask.id}`, { token: fx.gm.token });

  // ---------- PNJ sans bloc de stats & camps ----------
  // Un participant posé à la main (nom, CA, PV) et le camp : un ALLIÉ se
  // range chez les héros à l'écran de table et garde ses PV servis aux
  // joueurs — un ennemi reste rédigé comme n'importe quel monstre.
  const encNpc = (
    await api(base, 'POST', `/api/parties/${P}/encounters`, {
      token: fx.gm.token,
      body: { name: 'La caravane' },
    })
  ).data.encounter;

  // validation: name required, max HP required
  r = await api(base, 'POST', `/api/encounters/${encNpc.id}/combatants/npc`, {
    token: fx.gm.token,
    body: { name: '   ', maxHitPoints: 12 },
  });
  eq(r.status, 400, 'npc add: blank name → 400');
  r = await api(base, 'POST', `/api/encounters/${encNpc.id}/combatants/npc`, {
    token: fx.gm.token,
    body: { name: 'Grand-mère Massote' },
  });
  eq(r.status, 400, 'npc add: missing max HP → 400');

  // a lone ally with hand-set numbers
  r = await api(base, 'POST', `/api/encounters/${encNpc.id}/combatants/npc`, {
    token: fx.gm.token,
    body: { name: 'Frêne', armorClass: 14, maxHitPoints: 22, side: 'ally' },
  });
  eq(r.status, 201, 'npc add: lone ally');
  const frene = r.data.combatants[0];
  eq(frene.type, 'monster', 'npc combatant is stored as a monster row');
  eq(frene.monsterSlug, null, 'npc combatant has no stat block');
  eq(frene.side, 'ally', 'npc combatant carries its camp');
  eq(frene.armorClass, 14, 'npc combatant keeps the hand-set AC');
  eq(frene.hitPoints, 22, 'npc combatant starts at full HP');
  eq(frene.maxHitPoints, 22, 'npc combatant max HP as posted');
  eq(frene.initiative, null, 'npc combatant initiative not rolled');

  // count > 1 forms a group, enemy by default
  r = await api(base, 'POST', `/api/encounters/${encNpc.id}/combatants/npc`, {
    token: fx.gm.token,
    body: { name: 'Milicien', maxHitPoints: 11, count: 2 },
  });
  eq(r.status, 201, 'npc add: enemy group');
  const miliciens = r.data.combatants;
  ok(miliciens.length === 2, 'count creates one combatant each');
  ok(
    miliciens.every((c: any) => c.groupId !== null && c.groupId === miliciens[0].groupId),
    'npc group shares a group id',
  );
  eq(miliciens[0].side, 'enemy', 'npc group defaults to enemy');
  const milicien1 = miliciens[0];

  // a named ally on a real stat block — the payload name, not the catalog
  const soldier =
    srv.query("SELECT slug FROM monsters WHERE name_fr LIKE '%oldat%' LIMIT 1") ??
    srv.query('SELECT slug FROM monsters WHERE hit_dice IS NOT NULL LIMIT 1');
  r = await api(base, 'POST', `/api/encounters/${encNpc.id}/combatants/monster`, {
    token: fx.gm.token,
    body: { monsterSlug: soldier.slug, count: 1, name: 'Joren', side: 'ally' },
  });
  eq(r.status, 201, 'stat-block add with custom name + camp');
  const joren = r.data.combatants[0];
  eq(joren.name, 'Joren', 'display name replaces the catalog name');
  ok(joren.monsterSlug !== null, 'stat block ref travels');
  eq(joren.side, 'ally', 'stat-block ally carries its camp');

  // a player so the player view exists
  await api(base, 'POST', `/api/encounters/${encNpc.id}/combatants/player`, {
    token: fx.gm.token,
    body: { characterId: fx.charBran.id },
  });

  // player view: the ally keeps real numbers (product decision), the enemy
  // group stays redacted, names never leak
  r = await api(base, 'GET', `/api/encounters/${encNpc.id}`, { token: fx.player.token });
  const pFrene = r.data.encounter.combatants.find((c: any) => c.id === frene.id);
  eq(pFrene.hitPoints, 22, 'player reads an ally real HP');
  eq(pFrene.maxHitPoints, 22, 'player reads an ally real max HP');
  eq(pFrene.armorClass, 14, 'player reads an ally AC');
  eq(pFrene.feeling, undefined, 'ally gets no feeling tier');
  const pMil = r.data.encounter.combatants.find((c: any) => c.id === milicien1.id);
  eq(pMil.hitPoints, null, 'enemy npc group HP stays redacted');
  ok(pMil.feeling !== undefined, 'enemy npc group keeps a feeling tier');
  const pJoren = r.data.encounter.combatants.find((c: any) => c.id === joren.id);
  eq(pJoren.name, 'Joren', 'player reads the custom display name');
  eq(pJoren.hitPoints, joren.hitPoints, 'stat-block ally keeps its rolled HP');

  // a masked ALLY keeps its numbers — the mask hides the NAME, never the camp
  await api(base, 'PATCH', `/api/combatants/${joren.id}`, {
    token: fx.gm.token,
    body: { nameHidden: true },
  });
  r = await api(base, 'GET', `/api/encounters/${encNpc.id}`, { token: fx.player.token });
  const pJorenMasked = r.data.encounter.combatants.find((c: any) => c.id === joren.id);
  eq(pJorenMasked.name, 'Créature inconnue', 'masked ally reads the placeholder name');
  eq(pJorenMasked.monsterSlug, null, 'masked ally slug redacted with the name');
  ok(pJorenMasked.hitPoints !== null, 'masked ally still shows its HP');
  ok(pJorenMasked.feeling === undefined, 'masked ally gets no feeling tier');
  await api(base, 'PATCH', `/api/combatants/${joren.id}`, {
    token: fx.gm.token,
    body: { nameHidden: false },
  });

  // roster: the ally reads with the characters
  r = await api(base, 'GET', `/api/parties/${P}/encounters`, { token: fx.player.token });
  const npcSummary = r.data.encounters.find((e: any) => e.id === encNpc.id);
  const npcEntry = npcSummary.roster.find((x: any) => x.name === 'Frêne');
  ok(npcEntry && npcEntry.player === true, 'roster ranks the ally with the characters');
  const milEntry = npcSummary.roster.find((x: any) => x.name === 'Milicien');
  ok(milEntry && milEntry.player === false, 'roster keeps enemy npcs with the monsters');

  // table view: ally whole, enemy redacted
  r = await api(base, 'GET', `/api/encounters/${encNpc.id}?view=table`, { token: fx.gm.token });
  const tFrene = r.data.encounter.combatants.find((c: any) => c.id === frene.id);
  ok(tFrene.hitPoints !== null, 'table view: ally keeps its HP');
  ok(tFrene.feeling === undefined, 'table view: ally gets no feeling tier');
  const tMil = r.data.encounter.combatants.find((c: any) => c.id === milicien1.id);
  eq(tMil.hitPoints, null, 'table view: enemy npc redacted');
  ok(tMil.feeling !== undefined, 'table view: enemy npc gets a feeling tier');

  // camp patch: GM-only, flips one side — a group flips whole
  r = await api(base, 'PATCH', `/api/combatants/${frene.id}`, {
    token: fx.player.token,
    body: { side: 'enemy' },
  });
  eq(r.status, 403, 'camp patch non-GM → 403');
  r = await api(base, 'PATCH', `/api/combatants/${milicien1.id}`, {
    token: fx.gm.token,
    body: { side: 'ally' },
  });
  eq(r.data.combatant.side, 'ally', 'camp patch returns the state');
  const milRows = srv.queryAll('SELECT side FROM combatants WHERE group_id = ?', milicien1.groupId);
  ok(
    milRows.every((x: any) => x.side === 'ally'),
    'whole npc group flips with one member',
  );
  r = await api(base, 'GET', `/api/parties/${P}/encounters`, { token: fx.player.token });
  const flipped = r.data.encounters
    .find((e: any) => e.id === encNpc.id)
    .roster.find((x: any) => x.name === 'Milicien');
  ok(flipped && flipped.player === true, 'flipped group reads with the characters');

  // a PLAYER row never carries a camp: the field is ignored — alone, it is
  // « no fields to update », and the mapper keeps resolving players to ally
  const branC = (
    await api(base, 'GET', `/api/encounters/${encNpc.id}`, { token: fx.gm.token })
  ).data.encounter.combatants.find((c: any) => c.characterId === fx.charBran.id);
  r = await api(base, 'PATCH', `/api/combatants/${branC.id}`, {
    token: fx.gm.token,
    body: { side: 'enemy' },
  });
  eq(r.status, 400, 'camp patch on a player is a no-op (nothing to update)');
  r = await api(base, 'GET', `/api/encounters/${encNpc.id}`, { token: fx.gm.token });
  eq(
    r.data.encounter.combatants.find((c: any) => c.characterId === fx.charBran.id).side,
    'ally',
    'a player combatant reads ally whatever the request said',
  );

  // side validation: an unknown camp is rejected by the schema
  r = await api(base, 'PATCH', `/api/combatants/${frene.id}`, {
    token: fx.gm.token,
    body: { side: 'chaos' },
  });
  eq(r.status, 400, 'unknown camp → 400');

  // late reinforcement on the same stat block: an explicit camp that
  // CONTRADICTS the group opens its own band instead of flipping theirs —
  // « Frêne » allié sur le bloc gobelin ne retourne pas les gobelins ennemis
  r = await api(base, 'POST', `/api/encounters/${encNpc.id}/combatants/monster`, {
    token: fx.gm.token,
    body: { monsterSlug: goblin.slug, count: 2, name: 'Gobelin', side: 'enemy', nameHidden: true },
  });
  eq(r.status, 201, 'enemy group for reinforcement test');
  const gobGroup = r.data.combatants[0];
  r = await api(base, 'POST', `/api/encounters/${encNpc.id}/combatants/monster`, {
    token: fx.gm.token,
    body: { monsterSlug: goblin.slug, count: 1, name: 'Frêne', side: 'ally' },
  });
  eq(r.data.combatants[0].side, 'ally', 'explicit ally camp wins at add');
  eq(r.data.combatants[0].nameHidden, false, 'a combatant outside the band inherits no mask');
  ok(
    r.data.combatants[0].groupId !== gobGroup.groupId,
    'an ally on a shared stat block opens its own group',
  );
  const gobRows = srv.queryAll('SELECT side FROM combatants WHERE group_id = ?', gobGroup.groupId);
  ok(
    gobRows.every((x: any) => x.side === 'enemy'),
    'the enemy group keeps its camp',
  );
  // a reinforcement WITHOUT intent still joins the band and inherits its camp
  r = await api(base, 'POST', `/api/encounters/${encNpc.id}/combatants/monster`, {
    token: fx.gm.token,
    body: { monsterSlug: goblin.slug, count: 1, name: 'Gobelin' },
  });
  eq(r.data.combatants[0].groupId, gobGroup.groupId, 'intent-less reinforcement joins the band');
  eq(r.data.combatants[0].side, 'enemy', 'intent-less reinforcement inherits the camp');
  eq(r.data.combatants[0].nameHidden, true, 'intent-less reinforcement inherits the mask');
  // le fan-out du masque ne vise que la bande REJOINTE : un ajout indépendant
  // (camp contraire) avec un masque explicite ne démasque pas les ennemis
  r = await api(base, 'POST', `/api/encounters/${encNpc.id}/combatants/monster`, {
    token: fx.gm.token,
    body: { monsterSlug: goblin.slug, count: 1, name: 'Frêne', side: 'ally', nameHidden: false },
  });
  eq(r.status, 201, 'independent ally add with explicit unmask');
  const maskedRows = srv.queryAll(
    'SELECT name_hidden AS n FROM combatants WHERE group_id = ?',
    gobGroup.groupId,
  );
  ok(
    maskedRows.every((x: any) => x.n === 1),
    'an independent ally add leaves the enemy mask alone',
  );

  await api(base, 'DELETE', `/api/encounters/${encNpc.id}`, { token: fx.gm.token });

  // ---------- delete combatant ----------
  r = await api(base, 'DELETE', `/api/combatants/${gob1.id}`, { token: fx.player.token });
  eq(r.status, 403, 'delete combatant non-GM → 403');
  r = await api(base, 'DELETE', '/api/combatants/999999', { token: fx.gm.token });
  eq(r.status, 404, 'delete combatant 404');

  r = await api(base, 'DELETE', `/api/combatants/${gob1.id}`, { token: fx.gm.token });
  eq(r.status, 204, 'delete grouped combatant');
  eq(
    srv.query('SELECT COUNT(*) AS c FROM combatants WHERE group_id = ?', gob1.groupId).c,
    0,
    'whole group deleted',
  );

  r = await api(base, 'DELETE', `/api/combatants/${branCombatant.id}`, { token: fx.gm.token });
  eq(r.status, 204, 'delete single combatant');

  // ---------- delete encounter ----------
  r = await api(base, 'DELETE', `/api/encounters/${enc2.id}`, { token: fx.player.token });
  eq(r.status, 403, 'delete encounter non-GM → 403');
  r = await api(base, 'DELETE', '/api/encounters/999999', { token: fx.gm.token });
  eq(r.status, 404, 'delete encounter 404');
  r = await api(base, 'DELETE', `/api/encounters/${enc2.id}`, { token: fx.gm.token });
  eq(r.status, 204, 'delete encounter');

  // ---------- #169 prev-turn : undo du dernier advance (time-travel réel) ----------
  const encPrev = (
    await api(base, 'POST', `/api/parties/${P}/encounters`, {
      token: fx.gm.token,
      body: { name: 'Rembobinage' },
    })
  ).data.encounter;
  const prevGob = (
    await api(base, 'POST', `/api/encounters/${encPrev.id}/combatants/monster`, {
      token: fx.gm.token,
      body: { monsterSlug: goblin.slug, count: 1 },
    })
  ).data.combatants[0];
  const prevBran = (
    await api(base, 'POST', `/api/encounters/${encPrev.id}/combatants/player`, {
      token: fx.gm.token,
      body: { characterId: fx.charBran.id },
    })
  ).data.combatants[0];
  await api(base, 'PATCH', `/api/encounters/${encPrev.id}/combatants/${prevGob.id}/initiative`, {
    token: fx.gm.token,
    body: { initiative: 20 },
  });
  await api(base, 'PATCH', `/api/encounters/${encPrev.id}/combatants/${prevBran.id}/initiative`, {
    token: fx.gm.token,
    body: { initiative: 5 },
  });

  // garde-fous avant tout advance
  r = await api(base, 'POST', `/api/encounters/${encPrev.id}/prev-turn`, {
    token: fx.player.token,
  });
  eq(r.status, 403, 'prev-turn non-GM → 403');
  r = await api(base, 'POST', '/api/encounters/999999/prev-turn', { token: fx.gm.token });
  eq(r.status, 404, 'prev-turn 404');

  // démarrage : setup→active NE snapshotte pas (rien à défaire)
  await api(base, 'POST', `/api/encounters/${encPrev.id}/next-turn`, { token: fx.gm.token });
  r = await api(base, 'POST', `/api/encounters/${encPrev.id}/prev-turn`, {
    token: fx.gm.token,
  });
  eq(r.status, 400, 'prev right after setup start → 400 (no snapshot)');

  // le gobelin porte une durée 2 + Bran une durée 1 (expirera)
  await api(base, 'PATCH', `/api/combatants/${prevGob.id}`, {
    token: fx.gm.token,
    body: { conditions: [{ name: 'Aveuglé', duration: 2 }] },
  });
  await api(base, 'PATCH', `/api/combatants/${prevBran.id}`, {
    token: fx.gm.token,
    body: { conditions: [{ name: 'Engourdi', duration: 1 }] },
  });

  // advance 1 : fin du tour du gobelin → Aveuglé décrémente à 1
  r = await api(base, 'POST', `/api/encounters/${encPrev.id}/next-turn`, { token: fx.gm.token });
  eq(r.data.encounter.turnIndex, 1, 'advanced to Bran');
  eq(
    JSON.parse(srv.query('SELECT conditions AS c FROM combatants WHERE id = ?', prevGob.id).c).find(
      (c: any) => c.name === 'Aveuglé',
    )?.duration,
    1,
    'duration decremented by advance',
  );
  // PV volontairement modifiés APRÈS l'advance : le prev ne doit pas y toucher
  await api(base, 'PATCH', `/api/combatants/${prevBran.id}`, {
    token: fx.gm.token,
    body: { hitPoints: 7 },
  });

  // prev : position + durée restaurées, Engourdi (pas encore expiré) intact,
  // PV de Bran inchangés (hors périmètre documenté)
  r = await api(base, 'POST', `/api/encounters/${encPrev.id}/prev-turn`, {
    token: fx.gm.token,
  });
  eq(r.status, 200, 'prev restores the last advance');
  eq(r.data.encounter.turnIndex, 0, 'turn index back to the goblin');
  eq(r.data.encounter.round, 1, 'round restored');
  eq(
    JSON.parse(srv.query('SELECT conditions AS c FROM combatants WHERE id = ?', prevGob.id).c).find(
      (c: any) => c.name === 'Aveuglé',
    )?.duration,
    2,
    'duration back to 2 (#169)',
  );
  eq(
    srv.query('SELECT hit_points AS h FROM combatants WHERE id = ?', prevBran.id).h,
    7,
    'prev never touches hit points',
  );
  eq(
    srv.query('SELECT turn_snapshot AS s FROM encounters WHERE id = ?', encPrev.id).s,
    null,
    'snapshot consumed (single-step history)',
  );

  // double prev consécutif → 400 « plus d'historique »
  r = await api(base, 'POST', `/api/encounters/${encPrev.id}/prev-turn`, {
    token: fx.gm.token,
  });
  eq(r.status, 400, 'second consecutive prev → 400');

  // ressurection : advance jusqu'à la fin du tour de Bran → Engourdi expire,
  // prev le ressuscite (tracker + fiche)
  await api(base, 'POST', `/api/encounters/${encPrev.id}/next-turn`, { token: fx.gm.token }); // fin gobelin
  r = await api(base, 'POST', `/api/encounters/${encPrev.id}/next-turn`, {
    token: fx.gm.token,
  }); // fin Bran → Engourdi expire, round 2
  eq(r.data.encounter.round, 2, 'round wrapped');
  ok(
    !JSON.parse(
      srv.query('SELECT conditions AS c FROM combatants WHERE id = ?', prevBran.id).c,
    ).some((c: any) => c.name === 'Engourdi'),
    'condition expired by the advance',
  );
  ok(
    !srv
      .query('SELECT conditions AS c FROM characters WHERE id = ?', fx.charBran.id)
      .c.includes('Engourdi'),
    'expired condition left the sheet',
  );
  r = await api(base, 'POST', `/api/encounters/${encPrev.id}/prev-turn`, {
    token: fx.gm.token,
  });
  eq(r.status, 200, 'prev resurrects the expired condition');
  eq(r.data.encounter.round, 1, 'round unwound to 1');
  ok(
    JSON.parse(
      srv.query('SELECT conditions AS c FROM combatants WHERE id = ?', prevBran.id).c,
    ).some((c: any) => c.name === 'Engourdi' && c.duration === 1),
    'expired condition back with its duration (#169)',
  );
  ok(
    srv
      .query('SELECT conditions AS c FROM characters WHERE id = ?', fx.charBran.id)
      .c.includes('Engourdi'),
    'resurrected condition mirrors back to the sheet',
  );
  // defeated inchangé par le prev
  eq(
    srv.query('SELECT defeated AS d FROM combatants WHERE id = ?', prevBran.id).d,
    0,
    'defeated untouched',
  );

  // rencontre terminée → prev refusé
  await api(base, 'POST', `/api/encounters/${encPrev.id}/next-turn`, { token: fx.gm.token }); // re-snapshot
  await api(base, 'PATCH', `/api/encounters/${encPrev.id}`, {
    token: fx.gm.token,
    body: { status: 'ended' },
  });
  r = await api(base, 'POST', `/api/encounters/${encPrev.id}/prev-turn`, {
    token: fx.gm.token,
  });
  eq(r.status, 400, 'prev after encounter ended → 400');
  await api(base, 'DELETE', `/api/encounters/${encPrev.id}`, { token: fx.gm.token });

  // ---------- issue du combat (outcome + ended_at) ----------
  // L'issue ne vit que sur un combat TERMINÉ ; la clôture et l'issue partent
  // d'UNE requête (un seul événement combat:change pour l'écran de table) ;
  // l'horodatage se pose à la clôture, jamais sur une retouche ; rouvrir
  // efface la fin. Rencontre DÉDIÉE : rien ne survit à la passe.
  r = await api(base, 'POST', `/api/parties/${P}/encounters`, {
    token: fx.gm.token,
    body: { name: 'Issue du combat' },
  });
  const encIssue = r.data.encounter;
  eq(encIssue.outcome, null, 'a fresh fight carries no outcome');
  eq(encIssue.endedAt, null, 'a fresh fight carries no end time');
  const issuePath = `/api/encounters/${encIssue.id}`;
  await api(base, 'POST', `${issuePath}/combatants/monster`, {
    token: fx.gm.token,
    body: { monsterSlug: goblin.slug, count: 1 },
  });
  // Un PJ dans le combat : la liste du joueur ne montre que ses rencontres.
  await api(base, 'POST', `${issuePath}/combatants/player`, {
    token: fx.gm.token,
    body: { characterIds: [fx.charBran.id] },
  });
  await api(base, 'POST', `${issuePath}/next-turn`, { token: fx.gm.token });

  // En cours : une issue se refuse, et rien n'est écrit.
  r = await api(base, 'PATCH', issuePath, { token: fx.gm.token, body: { outcome: 'win' } });
  eq(r.status, 400, 'outcome on an active fight → 400');
  eq(
    r.data.error,
    "L'issue se renseigne sur un combat terminé",
    'outcome on an active fight: FR message',
  );
  r = await api(base, 'PATCH', issuePath, {
    token: fx.gm.token,
    body: { outcome: 'win' },
    headers: { 'accept-language': 'en' },
  });
  eq(
    r.data.error,
    'An outcome is recorded on an ended combat',
    'outcome on an active fight: EN message',
  );
  // Hors échelle : 400 métier (FR puis EN) — et le combat ne se clôt pas.
  r = await api(base, 'PATCH', issuePath, {
    token: fx.gm.token,
    body: { status: 'ended', outcome: 'bogus' },
  });
  eq(r.status, 400, 'unknown outcome → 400');
  eq(
    r.data.error,
    "Issue invalide ('epic_win' | 'win' | 'stop' | 'flee' | 'loss' | 'terrible_loss')",
    'unknown outcome: FR message',
  );
  eq(
    srv.query('SELECT status AS s FROM encounters WHERE id = ?', encIssue.id).s,
    'active',
    'a refused outcome does not close the fight',
  );
  r = await api(base, 'PATCH', issuePath, {
    token: fx.gm.token,
    body: { outcome: 'bogus' },
    headers: { 'accept-language': 'en' },
  });
  eq(
    r.data.error,
    "Invalid outcome ('epic_win' | 'win' | 'stop' | 'flee' | 'loss' | 'terrible_loss')",
    'unknown outcome: EN message',
  );
  // Le PATCH rencontre est MD seul.
  r = await api(base, 'PATCH', issuePath, {
    token: fx.player.token,
    body: { status: 'ended', outcome: 'win' },
  });
  eq(r.status, 403, 'outcome by a player → 403');

  // Clôture + issue d'UN mouvement : statut, issue et horodatage ensemble.
  r = await api(base, 'PATCH', issuePath, {
    token: fx.gm.token,
    body: { status: 'ended', outcome: 'epic_win' },
  });
  eq(r.status, 200, 'close with an outcome');
  eq(r.data.encounter.status, 'ended', 'closed');
  eq(r.data.encounter.outcome, 'epic_win', 'outcome recorded');
  const endedAt = srv.query('SELECT ended_at AS e FROM encounters WHERE id = ?', encIssue.id).e;
  eq(r.data.encounter.endedAt, endedAt, 'endedAt served from the column');
  ok(
    typeof endedAt === 'string' && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(endedAt),
    'ended_at is a SQLite UTC datetime',
  );

  // Retoucher l'issue — ou re-clôturer — ne re-timbre pas la clôture.
  r = await api(base, 'PATCH', issuePath, { token: fx.gm.token, body: { outcome: 'flee' } });
  eq(r.data.encounter.outcome, 'flee', 'outcome edited');
  eq(r.data.encounter.endedAt, endedAt, 'outcome edit keeps ended_at');
  r = await api(base, 'PATCH', issuePath, { token: fx.gm.token, body: { status: 'ended' } });
  eq(r.data.encounter.endedAt, endedAt, 'closing an already-ended fight keeps ended_at');

  // Toute l'échelle passe : handler, CHECK de la colonne et shared d'accord.
  for (const outcome of COMBAT_OUTCOMES) {
    r = await api(base, 'PATCH', issuePath, { token: fx.gm.token, body: { outcome } });
    eq(r.data.encounter.outcome, outcome, `outcome '${outcome}' accepted`);
  }

  // null efface — un VRAI null, pas une chaîne vide (piège ajv de NullableString).
  r = await api(base, 'PATCH', issuePath, { token: fx.gm.token, body: { outcome: null } });
  eq(r.status, 200, 'null clears the outcome');
  eq(r.data.encounter.outcome, null, 'outcome cleared to null');
  eq(
    srv.query('SELECT outcome AS o FROM encounters WHERE id = ?', encIssue.id).o,
    null,
    'NULL in the column, never the empty string',
  );
  eq(r.data.encounter.endedAt, endedAt, 'clearing the outcome keeps ended_at');

  // L'issue voyage dans les trois lectures : détail, liste, vue table — et
  // jusqu'au joueur du combat (une info de table, comme le statut).
  await api(base, 'PATCH', issuePath, {
    token: fx.gm.token,
    body: { outcome: 'terrible_loss' },
  });
  r = await api(base, 'GET', issuePath, { token: fx.gm.token });
  eq(r.data.encounter.outcome, 'terrible_loss', 'detail carries the outcome');
  r = await api(base, 'GET', `/api/parties/${P}/encounters`, { token: fx.gm.token });
  const issueRow = r.data.encounters.find((e: any) => e.id === encIssue.id);
  eq(issueRow.outcome, 'terrible_loss', 'list carries the outcome');
  eq(issueRow.endedAt, endedAt, 'list carries endedAt');
  r = await api(base, 'GET', `/api/parties/${P}/encounters?view=table`, {
    token: fx.gm.token,
  });
  eq(
    r.data.encounters.find((e: any) => e.id === encIssue.id).outcome,
    'terrible_loss',
    'table view list carries the outcome',
  );
  r = await api(base, 'GET', `/api/parties/${P}/encounters`, { token: fx.player.token });
  eq(
    r.data.encounters.find((e: any) => e.id === encIssue.id)?.outcome,
    'terrible_loss',
    'a player of the fight reads the outcome',
  );

  // Rouvrir efface la fin : plus d'issue, plus de date — puis la clôture
  // suivante re-timbre.
  r = await api(base, 'PATCH', issuePath, { token: fx.gm.token, body: { status: 'setup' } });
  eq(r.data.encounter.outcome, null, 'reopening clears the outcome');
  eq(r.data.encounter.endedAt, null, 'reopening clears ended_at');
  eq(
    srv.query('SELECT ended_at AS e, outcome AS o FROM encounters WHERE id = ?', encIssue.id).e,
    null,
    'ended_at cleared in the column',
  );
  r = await api(base, 'PATCH', issuePath, {
    token: fx.gm.token,
    body: { status: 'ended', outcome: 'stop' },
  });
  eq(r.data.encounter.outcome, 'stop', 'closed again with a new outcome');
  ok(r.data.encounter.endedAt !== null, 'closed again → stamped again');
  await api(base, 'DELETE', issuePath, { token: fx.gm.token });

  // clean up: end the main encounter so later modules' mirrors skip it
  await api(base, 'PATCH', `/api/encounters/${enc.id}`, {
    token: fx.gm.token,
    body: { status: 'ended' },
  });
  await api(base, 'DELETE', `/api/encounters/${enc.id}`, { token: fx.gm.token });
}
