/**
 * Seed de la campagne E2E — une fois par lancement, via REST contre l'API
 * dont le health-check webServer vient de passer (catalogue prêt).
 *
 * Crée : 2 comptes (MD « maitre », joueuse « lyra »), un groupe rejoint par
 * code d'invitation, 3 PJ possédés par la joueuse (Kael le Guerrier avec
 * harnois + épée longue, Mira la Clerce avec sorts, Vesper l'Occultiste
 * niv. 11 avec Arcanum 6 + faveur Lame), et une rencontre
 * « Embuscade gobeline » NON DÉMARRÉE (2 gobelins + Kael en combattant) —
 * c'est la spec combat qui pilote initiatives → démarrage → tour suivant.
 *
 * Tout ce dont les specs ont besoin atterrit dans e2e/.seed.json (gitignoré).
 */
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { API_BASE } from './env';

const PASSWORD = 'e2e-secret-1';

// ---------------------------------------------------------------------------
// Mini-client REST — messages d'erreur explicites en français
// ---------------------------------------------------------------------------

type Session = { token: string; user: { id: number; username: string; displayName: string } };

async function call<T = any>(
  method: string,
  p: string,
  { body, token }: { body?: unknown; token?: string } = {},
): Promise<T> {
  const res = await fetch(`${API_BASE}${p}`, {
    method,
    headers: {
      // Sans corps, content-type: application/json ferait rejeter la requête
      // par Fastify (FST_ERR_CTP_EMPTY_JSON_BODY) — on ne l'envoie que si utile.
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) {
    throw new Error(
      `Seed E2E : ${method} ${p} → ${res.status} ${await res.text().catch(() => '')}`,
    );
  }
  return (res.status === 204 ? undefined : res.json()) as T;
}

/** Résout l'id numérique d'un objet/sort du catalogue par son nom français exact.
 * Payloads mono-locale : sans en-tête Accept-Language l'API sert le français —
 * le champ `name` EST le nom français dans les suites e2e. */
async function catalogId(kind: 'items' | 'spells', nameFr: string, token: string): Promise<number> {
  const res = await call<{ [k: string]: { id: number; name: string }[] }>(
    'GET',
    `/api/${kind}?search=${encodeURIComponent(nameFr)}&limit=25`,
    { token },
  );
  const hit = res[kind].find((r) => r.name === nameFr);
  if (!hit) throw new Error(`Seed E2E : « ${nameFr} » introuvable dans le catalogue ${kind}.`);
  return hit.id;
}

async function addItem(token: string, charId: number, nameFr: string, equipped: boolean, qty = 1) {
  const itemId = await catalogId('items', nameFr, token);
  await call('POST', `/api/characters/${charId}/inventory`, {
    token,
    body: { itemId, quantity: qty, equipped },
  });
}

async function addSpell(token: string, charId: number, nameFr: string, prepared: boolean) {
  const spellId = await catalogId('spells', nameFr, token);
  await call('POST', `/api/characters/${charId}/spells`, { token, body: { spellId, prepared } });
}

async function register(username: string, displayName: string): Promise<Session> {
  return call('POST', '/api/auth/register', {
    body: { username, password: PASSWORD, displayName, email: `${username}@e2e.table-sync` },
  });
}

// ---------------------------------------------------------------------------
// Le seed proprement dit
// ---------------------------------------------------------------------------

export default async function globalSetup(): Promise<void> {
  // — Comptes : le MD crée le groupe, la joueuse rejoint par code —
  await register('maitre', 'Maître Jehan');
  await register('lyra', 'Lyra');
  // Login réel (pas seulement le token du register) : prouve la route et
  // capture des tokens fraîchement signés.
  const gmLogin = await call<Session>('POST', '/api/auth/login', {
    body: { username: 'maitre', password: PASSWORD },
  });
  const playerLogin = await call<Session>('POST', '/api/auth/login', {
    body: { username: 'lyra', password: PASSWORD },
  });

  const gmToken = gmLogin.token;
  const playerToken = playerLogin.token;

  const { party } = await call<{ party: { id: number; name: string; inviteCode: string } }>(
    'POST',
    '/api/parties',
    { token: gmToken, body: { name: 'Les Éclaireurs de Chult' } },
  );
  await call('POST', '/api/parties/join', {
    token: playerToken,
    body: { inviteCode: party.inviteCode },
  });

  // — Kael, Guerrier niv. 5 : harnois (FOR min 15 ≤ 16), épée longue, bouclier —
  const { character: kael } = await call<{ character: { id: number; name: string } }>(
    'POST',
    `/api/parties/${party.id}/characters`,
    {
      token: playerToken,
      body: {
        name: 'Kael Aubemarteau',
        characterClass: 'Guerrier',
        level: 5,
        race: 'Humain',
        background: 'Soldat',
      },
    },
  );
  await call('PATCH', `/api/characters/${kael.id}`, {
    token: playerToken,
    body: {
      strength: 16,
      dexterity: 12,
      constitution: 16,
      intelligence: 9,
      wisdom: 12,
      charisma: 10,
      maxHp: 44,
      currentHp: 44,
      gold: 31,
    },
  });
  for (const [name, equipped, qty] of [
    ['Épée longue', true, 1],
    ['Harnois', true, 1],
    ['Bouclier', true, 1],
    ['Potion de soin', false, 2],
    ['Rations (1 jour)', false, 4],
  ] as const) {
    await addItem(playerToken, kael.id, name, equipped, qty);
  }

  // — Mira, Clerce niv. 5 : tour de magie + 2 sorts de niveau 1 —
  const { character: mira } = await call<{ character: { id: number; name: string } }>(
    'POST',
    `/api/parties/${party.id}/characters`,
    {
      token: playerToken,
      body: {
        name: 'Mira Aubedouce',
        characterClass: 'Clerc',
        level: 5,
        race: 'Halfelin',
        background: 'Acolyte',
      },
    },
  );
  await call('PATCH', `/api/characters/${mira.id}`, {
    token: playerToken,
    body: {
      strength: 14,
      dexterity: 10,
      constitution: 16,
      intelligence: 11,
      wisdom: 18,
      charisma: 12,
      maxHp: 40,
      currentHp: 40,
      gold: 17,
    },
  });
  for (const [name, equipped] of [
    ["Masse d'armes", true],
    ['Bouclier', true],
    ["Cotte d'écailles", true],
  ] as const) {
    await addItem(playerToken, mira.id, name, equipped);
  }
  // Bouclier de la foi / Armure de mage : les 6 sorts à effet CA (v1) se
  // testent en E2E sur Mira (spell-effects.spec.ts) — concentration rompue
  // par condition brisante, set 13+DEX sous CA d'équipement déjà couverte.
  for (const [name, prepared] of [
    ['Flamme sacrée', true],
    ['Mot de guérison', true],
    ['Blessure', true],
    ['Bouclier de la foi', true],
    ['Armure de mage', false],
  ] as const) {
    await addSpell(playerToken, mira.id, name, prepared);
  }

  // — Vesper, Occultiste niv. 11 (CHA 16) : pacte 3×L5, Arcanum 6, 5 manifestations —
  //    Traits catalogue posés par REST : Arcanum 6 (compteur 1/RL) + faveur Lame
  //    (mutex côté API). Les manifestations elles-mêmes sont posées PAR LA SPEC
  //    via le sélecteur UI — c'est ce qu'elle teste.
  const { character: vesper } = await call<{ character: { id: number; name: string } }>(
    'POST',
    `/api/parties/${party.id}/characters`,
    {
      token: playerToken,
      body: {
        name: 'Vesper Corvidae',
        characterClass: 'Occultiste',
        level: 11,
        race: 'Tieffelin',
        background: 'Ermite',
      },
    },
  );
  await call('PATCH', `/api/characters/${vesper.id}`, {
    token: playerToken,
    body: {
      strength: 9,
      dexterity: 14,
      constitution: 14,
      intelligence: 11,
      wisdom: 12,
      charisma: 16,
      maxHp: 62,
      currentHp: 62,
      gold: 87,
    },
  });
  for (const [name, prepared] of [
    ['Décharge occulte', true],
    ['Cercle de mort', true],
  ] as const) {
    await addSpell(playerToken, vesper.id, name, prepared);
  }
  // Traits catalogue posés par REST : Arcanum 6 (compteur 1/RL) + faveur Lame.
  const addFeature = async (catalogId: string, title: string) => {
    await call('POST', `/api/characters/${vesper.id}/features`, {
      token: playerToken,
      body: { title, category: 'class', catalogId },
    });
  };
  await addFeature('occultiste-arcanum-6', 'Arcanum mystique (niveau 6)');
  await addFeature('occultiste-faveur-lame', 'Faveur de pacte : Pacte de la lame');

  // — Objet illustré « Lettre du duc » : création MD + illustration multipart,
  //    portée par Kael — la spec objets-illustrations déplie sa ligne —
  const { item: lettre } = await call<{ item: { id: number } }>(
    'POST',
    `/api/parties/${party.id}/items`,
    {
      token: gmToken,
      body: { name: 'Lettre du duc', description: 'Un ordre de mission au sceau brisé' },
    },
  );
  // PNG 400×300 RÉEL et COMPLET (parchemin, cadre, cercle, ligne de base) —
  // le navigateur doit le DÉCODER ENTIÈREMENT dans la vignette ET dans le
  // composite d'annotation : un PNG à IDAT tronqué se peint partiellement
  // (bandes noires en bas du JPEG enregistré — leçon capture 2026-09-12).
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAZAAAAEsCAIAAABi1XKVAAAEbUlEQVR42u3csU3DQBiA0QvyUjAADSsgRelTMgZl+ihSVqDJAGGBzJAyM1AgISvGJjZ38fn8XoUgONYVn+5+HBaX8ykATMGDJQAEC0CwAMECECwAwQIECyBPVdsPjoe91QFG8fT8aocFFLrD6u4cQArdZzs7LCAYugMIFiBYAIIFIFiAYAEIFoBgAYIFIFgAggUIFoBgAQgWIFgAggUgWIBgAQgWgGABggUgWACCBQgWgGABCBYgWACCBQgWgGABCBYgWACCBSBYgGABCBaAYAGCBSBYAIIFCBaAYAEIFiBYAIIFIFiAYAEIFoBgAYIFIFgAggUIFoBgAQgWIFgAggUIFoBgAQgWIFgAggUgWIBgAQgWgGABggUgWACCBQgWgGABCBYgWACCBSBYgGABCBaAYAGCBSBYAIIFCBaAYAEIFiBYAIIFCBaAYAEIFiBYAIIFIFiAYAEIFoBgAYIFIFgAggWUq7IERLFeLbtfsNnurBKCRb6RanuxeCFYZJqqtl+XLQSLcTr1Z32av/vzHeVCsEheq16hqb/46lLr1VKzECyySFVbvOqXdUgkeKyB6LXabHexstK81D9HYwgWahU/VR3Z0iwEiwi1SvpemoVgMY1aaRaCRYRaJToG3nI81CwEi361GuUGNAvB4h6PsBd/PwgW851bmWchWMTsxZzvAcHC6MowC8Gi6FGRZiFY5H4QczBEsADBwvTKJAvBAhAspvFvP22yECxAsAAECxAsggFW/o87GWMhWIBgAQgWIFgAggUgWIBgAQgWgGABggUgWASfdwllf4oIwQIQLECwAASLMMMxlgEWggUIFjZZtlcIFiBY8Mt2xv0gWOR+KnSHCBYmWaZXCBblHsQcBhEsbj12jduL+rvbXiFYTGNUpFYIFlkPs4yuECwGNuue2aq/nVohWOQ7zzK3QrCYRrPUCsEicrNSZOvqsmqFYBHt73QRs9W8lFrRrbIE3Nisely+vx7cl2bypArBInK2rkLT6yjXsS9TKwSLuz6iNeCcqFMIFuMcEqUKwaKc5x5ECsHCh/4IHmsAECwAwQIEC0CwAAQLECwAwQIQLECwAAQLQLAAwQIQLADBAgQLQLAABAsQLADBAhAsQLAABAsQLADBAhAsQLAABAtAsADBAhAsAMECBAtAsAAECxAsAMECECxAsAAEC0CwAMECECwAwQIEC0CwAAQLECwAwQIQLECwAAQLECwAwQIQLECwAAQLQLAAwQIQLADBAgQLQLAABAsQLADBAhAsQLAABAtAsADBAhAsAMECBAtAsAAECxAsgGSqdJd+f3yxvjBPb58fdliAIyHAzI+EifaEgB0WgGABCBYgWACCBSBYgGABCBaAYAGCBSBYAIIFCBaAYAEIFiBYAIIFIFiAYAEIFoBgAYIFIFgAggUIFoBgAYJlCQDBAhAsQLAABAtAsADBAhAsAMECBAtAsACGqLp/fDzsrRFghwXQz+JyPlkFwA4LQLAAwQIQLADBAgQLQLAAhvsCQ6YK7NlsEGcAAAAASUVORK5CYII=',
    'base64',
  );
  const form = new FormData();
  form.append('image', new Blob([png], { type: 'image/png' }), 'illustration.png');
  const putImage = await fetch(`${API_BASE}/api/items/${lettre.id}/image`, {
    method: 'PUT',
    headers: { authorization: `Bearer ${gmToken}` },
    body: form,
    signal: AbortSignal.timeout(10_000),
  });
  if (!putImage.ok) {
    throw new Error(`Seed E2E : illustration de la lettre → ${putImage.status}`);
  }
  await call('POST', `/api/characters/${kael.id}/inventory`, {
    token: playerToken,
    body: { itemId: lettre.id, quantity: 1 },
  });

  // — Rencontre « Embuscade gobeline » : setup, NON démarrée —
  const { encounter } = await call<{ encounter: { id: number; name: string } }>(
    'POST',
    `/api/parties/${party.id}/encounters`,
    { token: gmToken, body: { name: 'Embuscade gobeline' } },
  );
  await call('POST', `/api/encounters/${encounter.id}/combatants/monster`, {
    token: gmToken,
    body: { monsterSlug: 'gobelin', count: 2 },
  });
  await call('POST', `/api/encounters/${encounter.id}/combatants/player`, {
    token: gmToken,
    body: { characterIds: [kael.id] },
  });
  const { encounter: full } = await call<{
    encounter: {
      combatants: {
        id: number;
        name: string;
        monsterSlug: string | null;
        characterId: number | null;
      }[];
    };
  }>('GET', `/api/encounters/${encounter.id}`, { token: gmToken });
  const combatants = full.combatants;
  const goblins = combatants
    .filter((c) => c.monsterSlug === 'gobelin')
    .sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  const kaelCombatant = combatants.find((c) => c.characterId === kael.id);
  if (goblins.length !== 2 || !kaelCombatant) {
    throw new Error(
      'Seed E2E : combattants de la rencontre inattendus (gobelins ou Kael manquants).',
    );
  }

  // — Référence pour les specs (e2e/.seed.json, gitignoré) —
  const toSession = (login: Session) => ({
    id: login.user.id,
    username: login.user.username,
    displayName: login.user.displayName,
    password: PASSWORD,
    token: login.token,
    user: login.user,
  });
  const seed = {
    gm: toSession(gmLogin),
    player: toSession(playerLogin),
    partyId: party.id,
    partyName: party.name,
    inviteCode: party.inviteCode,
    guerrier: { id: kael.id, name: kael.name, combatantId: kaelCombatant.id },
    clerc: { id: mira.id, name: mira.name },
    occultiste: { id: vesper.id, name: vesper.name },
    lettreId: lettre.id,
    encounterId: encounter.id,
    encounterName: encounter.name,
    gobelinIds: goblins.map((g) => g.id),
  };
  const seedPath = path.resolve(process.cwd(), 'e2e', '.seed.json');
  await writeFile(seedPath, `${JSON.stringify(seed, null, 2)}\n`, 'utf8');

  // — Un SECOND groupe, pour l'écran de table (table-screen.spec.ts) —
  //    La spec a SON groupe : elle joue en parallèle du reste de la suite
  //    (workers: 2) et ne doit ni suivre ni suspendre les combats que les
  //    autres specs laissent actifs dans le groupe principal. Mêmes comptes,
  //    mêmes héroïnes (une Clerce, une Occultiste possédées par la joueuse) :
  //    la spec ne lit que le groupe, leurs noms et leurs identifiants.
  const table = await call<{ party: { id: number; name: string; inviteCode: string } }>(
    'POST',
    '/api/parties',
    { token: gmToken, body: { name: 'La table de Jehan' } },
  );
  await call('POST', '/api/parties/join', {
    token: playerToken,
    body: { inviteCode: table.party.inviteCode },
  });
  const tableHeroine = async (
    name: string,
    characterClass: string,
    level: number,
    stats: Record<string, number>,
  ) => {
    const { character } = await call<{ character: { id: number; name: string } }>(
      'POST',
      `/api/parties/${table.party.id}/characters`,
      { token: playerToken, body: { name, characterClass, level, race: 'Humain' } },
    );
    await call('PATCH', `/api/characters/${character.id}`, { token: playerToken, body: stats });
    return { id: character.id, name: character.name };
  };
  const tableSeed = {
    gm: toSession(gmLogin),
    player: toSession(playerLogin),
    partyId: table.party.id,
    partyName: table.party.name,
    clerc: await tableHeroine('Mira Aubedouce', 'Clerc', 5, {
      strength: 14,
      dexterity: 10,
      constitution: 16,
      intelligence: 11,
      wisdom: 18,
      charisma: 12,
      maxHp: 40,
      currentHp: 40,
    }),
    occultiste: await tableHeroine('Vesper Corvidae', 'Occultiste', 11, {
      strength: 9,
      dexterity: 14,
      constitution: 14,
      intelligence: 11,
      wisdom: 12,
      charisma: 16,
      maxHp: 62,
      currentHp: 62,
    }),
  };
  const tableSeedPath = path.resolve(process.cwd(), 'e2e', '.seed-table.json');
  await writeFile(tableSeedPath, `${JSON.stringify(tableSeed, null, 2)}\n`, 'utf8');
}
