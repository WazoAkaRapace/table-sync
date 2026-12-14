/**
 * Le tour suit SON combattant (soirée du 2026-12-14 : 9 gobelins, 6 PJ — un
 * joueur tuait un mob et la bande entière devenait le tour actif, son
 * « J'ai fini mon tour » refusé).
 *
 * `encounters.turn_index` est une POSITION dans un ordre qui bouge à chaque
 * écriture : vaincus en fin de liste, soigné qui reprend son rang,
 * initiative corrigée, retrait, renfort. Lu seul, le rang glissait d'un cran
 * au suivant. La rencontre retient désormais le combattant du tour
 * (`turn_combatant_id`) et chaque lecture résolue le replace (`settleTurn`,
 * routes/lib/turn.ts) ; le cran d'annulation suit la même règle. Sont
 * épinglés ici : chaque écriture qui déplace des rangs, le combattant
 * courant qui tombe sur SON tour, les issues « Tour suivant » / « Tour
 * précédent », le filet des écritures hors domaine combat (miroir de fiche,
 * cascade SQL), les lignes héritées et le placement manuel du MD.
 */

import { api, createCharacter, eq, type Fixtures, ok, type ServerHandle } from './harness.ts';

interface Row {
  id: number;
  name: string;
  characterId: number | null;
  groupId: number | null;
  defeated: boolean;
}
interface Detail {
  encounter: { id: number; round: number; turnIndex: number; combatants: Row[] };
}
interface Staged {
  encId: number;
  mobs: Row[];
  byRank: (rank: number) => Row;
}

export async function run(base: string, fx: Fixtures, srv: ServerHandle): Promise<void> {
  const P = fx.partyId;
  const GM = fx.gm.token;

  const goblin =
    srv.query(
      "SELECT slug FROM monsters WHERE name_fr LIKE '%obelin%' AND hit_dice IS NOT NULL LIMIT 1",
    ) ?? srv.query('SELECT slug FROM monsters WHERE hit_dice IS NOT NULL LIMIT 1');
  const wolf =
    srv.query(
      "SELECT slug FROM monsters WHERE name_fr LIKE '%oup%' AND hit_dice IS NOT NULL LIMIT 1",
    ) ?? goblin;

  const detail = async (id: number): Promise<Detail['encounter']> =>
    (await api(base, 'GET', `/api/encounters/${id}`, { token: GM })).data.encounter;
  /** Le combattant courant, tel que le servent toutes les interfaces. */
  const holder = (e: Detail['encounter']): Row | undefined => e.combatants[e.turnIndex];
  /** L'épingle posée en base : le combattant que la rencontre retient. */
  const pin = (id: number): number | null =>
    srv.query('SELECT turn_combatant_id AS c FROM encounters WHERE id = ?', id).c;
  const kill = (combatantId: number) =>
    api(base, 'PATCH', `/api/combatants/${combatantId}`, {
      token: GM,
      body: { hitPoints: 0 },
    });
  const nextTurn = (id: number) =>
    api(base, 'POST', `/api/encounters/${id}/next-turn`, { token: GM });

  /** Le tour n'a pas changé de porteur, et il tient debout. */
  const stays = async (s: Staged, before: Detail['encounter'], what: string) => {
    const after = await detail(s.encId);
    eq(holder(after)?.id, holder(before)?.id, `${what} : le tour reste à ${holder(before)?.name}`);
    ok(holder(after) !== undefined && !holder(after).defeated, `${what} : le courant tient debout`);
    eq(pin(s.encId), holder(before)?.id, `${what} : l'épingle n'a pas bougé`);
    return after;
  };

  // ---------- fixtures dédiées : six héros (le dernier à la joueuse), une bande de neuf ----------
  const heroes: Array<{ id: number; name: string }> = [];
  const encounters: number[] = [];
  try {
    for (let i = 1; i <= 6; i++) {
      // Le sixième appartient à la joueuse : c'est elle qui clôt son tour.
      heroes.push(
        await createCharacter(base, i === 6 ? fx.player.token : GM, P, {
          name: `Tempête ${i}`,
          maxHp: 30,
        }),
      );
    }

    /** Une rencontre neuve : la bande de neuf, puis les six héros (initiatives 18…8). */
    const stage = async (name: string): Promise<Staged> => {
      const encId = (
        await api(base, 'POST', `/api/parties/${P}/encounters`, { token: GM, body: { name } })
      ).data.encounter.id as number;
      encounters.push(encId);
      const mobs = (
        await api(base, 'POST', `/api/encounters/${encId}/combatants/monster`, {
          token: GM,
          body: { monsterSlug: goblin.slug, count: 9 },
        })
      ).data.combatants as Row[];
      const rows = (
        await api(base, 'POST', `/api/encounters/${encId}/combatants/player`, {
          token: GM,
          body: { characterIds: heroes.map((h) => h.id) },
        })
      ).data.combatants as Row[];
      const byRank = (rank: number) => rows.find((row) => row.characterId === heroes[rank - 1].id)!;
      await api(base, 'PATCH', `/api/encounters/${encId}/combatants/${mobs[0].id}/initiative`, {
        token: GM,
        body: { initiative: 20 },
      });
      for (let rank = 1; rank <= 6; rank++) {
        await api(
          base,
          `PATCH`,
          `/api/encounters/${encId}/combatants/${byRank(rank).id}/initiative`,
          {
            token: GM,
            body: { initiative: 18 - 2 * (rank - 1) },
          },
        );
      }
      return { encId, mobs, byRank };
    };
    /** Démarrage, puis avance jusqu'au tour du héros demandé. */
    const turnOf = async (s: Staged, rank: number): Promise<Detail['encounter']> => {
      await nextTurn(s.encId);
      for (let guard = 0; guard < 40; guard++) {
        const e = await detail(s.encId);
        if (holder(e)?.characterId === heroes[rank - 1].id) return e;
        await nextTurn(s.encId);
      }
      throw new Error(`tour de Tempête ${rank} introuvable`);
    };

    // ---------- 1. Un monstre placé AVANT le courant meurt (le coup du soir) ----------
    {
      const s = await stage('Le tour suit son combattant — coup devant');
      const before = await turnOf(s, 3); // Tempête 3, au milieu de l'ordre
      eq(
        pin(s.encId),
        holder(before)?.id,
        "la rencontre retient le combattant du tour dès l'avance",
      );
      await kill(s.mobs[2].id);
      const after = await stays(s, before, 'un monstre placé avant meurt');
      eq(after.turnIndex, before.turnIndex - 1, 'le rang a glissé, le tour a suivi son combattant');
    }

    // ---------- 2. Le courant est le DERNIER debout : la bande ne s'empare pas du tour ----------
    {
      const s = await stage('Le tour suit son combattant — dernier debout');
      const before = await turnOf(s, 6); // Tempête 6 ferme l'ordre
      await kill(s.mobs[3].id);
      const after = await stays(s, before, 'le dernier debout tue un monstre');
      eq(holder(after)?.groupId, null, "le courant n'est pas un vaincu de la bande");

      // … et la joueuse clôt SON tour : plus de « Ce n'est pas ton tour ».
      const r = await api(base, 'POST', `/api/encounters/${s.encId}/end-my-turn`, {
        token: fx.player.token,
      });
      eq(r.status, 200, 'la joueuse finit son tour après avoir tué un monstre');
      eq(r.data.encounter.round, 2, "la manche s'enroule après le dernier héros");
      const e = await detail(s.encId);
      ok(
        holder(e)?.groupId === s.mobs[0].groupId && !holder(e)?.defeated,
        'la bande ouvre la manche 2',
      );
    }

    // ---------- 3. Un monstre mort est soigné et reprend son rang ----------
    {
      const s = await stage('Le tour suit son combattant — soin');
      await kill(s.mobs[5].id); // tombe pendant la préparation
      const before = await turnOf(s, 3);
      await api(base, 'PATCH', `/api/combatants/${s.mobs[5].id}`, {
        token: GM,
        body: { hitPoints: 9, defeated: false },
      });
      const after = await stays(s, before, 'un monstre mort est soigné');
      eq(after.turnIndex, before.turnIndex + 1, 'le soigné repasse devant, le tour a suivi');
    }

    // ---------- 4. L'initiative d'un autre est corrigée devant ----------
    {
      const s = await stage('Le tour suit son combattant — initiative');
      const before = await turnOf(s, 3);
      await api(
        base,
        `PATCH`,
        `/api/encounters/${s.encId}/combatants/${s.byRank(6).id}/initiative`,
        {
          token: GM,
          body: { initiative: 30 },
        },
      );
      const after = await stays(s, before, 'une initiative corrigée devant');
      eq(after.turnIndex, before.turnIndex + 1, 'le corrigé passe en tête, le tour a suivi');
    }

    // ---------- 5. Un combattant placé avant est retiré ----------
    {
      const s = await stage('Le tour suit son combattant — retrait');
      const before = await turnOf(s, 3);
      const r = await api(base, 'DELETE', `/api/combatants/${s.byRank(2).id}`, { token: GM });
      eq(r.status, 204, 'retrait du combattant');
      const after = await stays(s, before, 'un combattant placé avant est retiré');
      eq(after.turnIndex, before.turnIndex - 1, 'la file remonte, le tour a suivi');
    }

    // ---------- 6. Un renfort rejoint la bande (il hérite de son initiative) ----------
    {
      const s = await stage('Le tour suit son combattant — renfort');
      const before = await turnOf(s, 3);
      const r = await api(base, 'POST', `/api/encounters/${s.encId}/combatants/monster`, {
        token: GM,
        body: { monsterSlug: goblin.slug, count: 1 },
      });
      eq(r.status, 201, 'le renfort rejoint la bande');
      const after = await stays(s, before, 'un renfort rejoint la bande');
      eq(after.turnIndex, before.turnIndex + 1, "la bande s'allonge devant, le tour a suivi");
    }

    // ---------- 7. Le courant tombe sur SON tour : son suivant prend le créneau ----------
    {
      const s = await stage('Le tour suit son combattant — le courant tombe');
      await nextTurn(s.encId); // la bande ouvre
      const before = await detail(s.encId);
      await kill(holder(before)!.id); // le gobelin qui tient le tour
      const after = await detail(s.encId);
      ok(
        holder(after)?.groupId === s.mobs[0].groupId && !holder(after)?.defeated,
        'la bande garde son tour : le suivant a pris le créneau',
      );
    }

    // ---------- 8. Idem pour un solitaire ----------
    {
      const encId = (
        await api(base, 'POST', `/api/parties/${P}/encounters`, {
          token: GM,
          body: { name: 'Le tour suit son combattant — solitaire' },
        })
      ).data.encounter.id as number;
      encounters.push(encId);
      const lone = (
        await api(base, 'POST', `/api/encounters/${encId}/combatants/monster`, {
          token: GM,
          body: { monsterSlug: wolf.slug, count: 1 },
        })
      ).data.combatants[0] as Row;
      const hero = (
        await api(base, 'POST', `/api/encounters/${encId}/combatants/player`, {
          token: GM,
          body: { characterIds: [heroes[0].id] },
        })
      ).data.combatants[0] as Row;
      await api(base, `PATCH`, `/api/encounters/${encId}/combatants/${lone.id}/initiative`, {
        token: GM,
        body: { initiative: 20 },
      });
      await api(base, `PATCH`, `/api/encounters/${encId}/combatants/${hero.id}/initiative`, {
        token: GM,
        body: { initiative: 10 },
      });
      await nextTurn(encId);
      eq((await detail(encId)).combatants[0]?.id, lone.id, 'le solitaire ouvre');
      await kill(lone.id);
      const after = await detail(encId);
      eq(holder(after)?.id, hero.id, 'le solitaire tombe sur son tour : le héros prend le créneau');
    }

    // ---------- 9. « Tour précédent » rend le tour au bon voisin, même après deux coups ----------
    for (const kills of [1, 2]) {
      const s = await stage(`Le tour suit son combattant — retour (${kills} coup(s))`);
      await turnOf(s, 6); // l'avance vient de terminer le tour de Tempête 5
      for (const mob of s.mobs.slice(0, kills)) await kill(mob.id);
      const r = await api(base, 'POST', `/api/encounters/${s.encId}/prev-turn`, { token: GM });
      eq(r.status, 200, `« Tour précédent » après ${kills} coup(s)`);
      // La réponse du prev ne porte que la rencontre : le courant se lit au détail.
      eq(
        holder(await detail(s.encId))?.name,
        'Tempête 5',
        `le cran suit son combattant (${kills} coup(s))`,
      );
    }

    // ---------- 10. « Tour suivant » après un coup : la manche et les durées restent justes ----------
    {
      const s = await stage('Le tour suit son combattant — avance');
      await api(base, 'PATCH', `/api/combatants/${s.mobs[0].id}`, {
        token: GM,
        body: { conditions: [{ name: 'Aveuglé', duration: 3 }] },
      });
      await turnOf(s, 6); // la bande a joué : Aveuglé 3 → 2
      await kill(s.mobs[2].id);
      await nextTurn(s.encId); // Tempête 6 clôt
      const e = await detail(s.encId);
      eq(e.round, 2, "la manche s'enroule");
      ok(
        holder(e)?.groupId === s.mobs[0].groupId && !holder(e)?.defeated,
        'la bande ouvre la manche 2',
      );
      const blind = (await detail(s.encId)).combatants.find((c) => c.id === s.mobs[0].id);
      eq(blind?.defeated, false, 'le porteur du compteur est debout');
      const conds = JSON.parse(
        srv.query('SELECT conditions AS c FROM combatants WHERE id = ?', s.mobs[0].id).c,
      );
      eq(conds[0]?.duration, 2, "la durée n'a décrémenté qu'une fois : la bande n'a pas rejoué");
    }

    // ---------- 11. Le filet : une écriture hors domaine combat (miroir de la fiche) ----------
    {
      const s = await stage('Le tour suit son combattant — filet');
      const before = await turnOf(s, 3);
      // Tempête 1, marqué vaincu à la main, quitte la rotation…
      await api(base, 'PATCH', `/api/combatants/${s.byRank(1).id}`, {
        token: GM,
        body: { defeated: true },
      });
      // …et y revient par SA FICHE (le miroir PV relève le vaincu) : aucune
      // route combat ne passe — la lecture résolue remet le tour en place.
      const r = await api(base, 'PATCH', `/api/characters/${heroes[0].id}`, {
        token: GM,
        body: { currentHp: 30 },
      });
      eq(r.status, 200, 'la fiche est éditée');
      eq(
        srv.query('SELECT defeated AS d FROM combatants WHERE id = ?', s.byRank(1).id).d,
        0,
        'pré-requis : le miroir de fiche a relevé le vaincu',
      );
      await stays(s, before, 'une écriture hors domaine combat déplace les rangs');
    }

    // ---------- 12. Une réparation faite par une LECTURE s'annonce — une seule fois ----------
    {
      const s = await stage('Le tour suit son combattant — annonce');
      await turnOf(s, 3);
      // Un écran écoute le groupe — le direct du traqueur et de l'écran de table.
      const ws = new WebSocket(`${base.replace(/^http/, 'ws')}/ws?token=${encodeURIComponent(GM)}`);
      const events: any[] = [];
      ws.addEventListener('message', (ev: MessageEvent) => {
        try {
          events.push(JSON.parse(String(ev.data)));
        } catch {
          /* ignore */
        }
      });
      const until = async (pred: () => boolean, what: string) => {
        for (let i = 0; i < 80 && !pred(); i++) await new Promise((r) => setTimeout(r, 25));
        ok(pred(), what);
      };
      await until(
        () => events.some((m) => m.type === 'connected'),
        "l'écran est connecté au direct",
      );
      /** Les annonces « tour » de CETTE rencontre, faites par le MD. */
      const repairs = () =>
        events.filter(
          (m) =>
            m.type === 'combat:change' &&
            m.encounterId === s.encId &&
            m.action === 'turn' &&
            m.actorUserId === fx.gm.userId,
        ).length;
      try {
        // Une écriture hors domaine combat déplace les rangs sans un bruit côté
        // combat : la fiche relève un vaincu placé avant le courant.
        await api(base, 'PATCH', `/api/combatants/${s.byRank(1).id}`, {
          token: GM,
          body: { defeated: true },
        });
        await api(base, 'PATCH', `/api/characters/${heroes[0].id}`, {
          token: GM,
          body: { currentHp: 30 },
        });
        eq(repairs(), 0, "l'écriture de fiche n'annonce rien au combat");

        // La lecture ressource : la réparation est annoncée au groupe…
        await detail(s.encId);
        await until(() => repairs() === 1, 'une réparation faite par la lecture est annoncée');
        // …une seule fois : la lecture suivante ne réécrit rien.
        await detail(s.encId);
        await new Promise((r) => setTimeout(r, 300));
        eq(repairs(), 1, 'une lecture qui ne répare rien ne annonce rien');

        // Même avant un refus : « Tour précédent » sans historique ressource
        // d'abord — et l'annonce part quand même. (Le premier rend le tour de
        // Tempête 2 et consomme le cran : c'est SON annonce, la deuxième.)
        await api(base, 'POST', `/api/encounters/${s.encId}/prev-turn`, { token: GM });
        await api(base, 'PATCH', `/api/combatants/${s.byRank(2).id}`, {
          token: GM,
          body: { defeated: true },
        });
        await api(base, 'PATCH', `/api/characters/${heroes[1].id}`, {
          token: GM,
          body: { currentHp: 30 },
        });
        const r = await api(base, 'POST', `/api/encounters/${s.encId}/prev-turn`, { token: GM });
        eq(r.status, 400, "plus d'historique de tour");
        await until(() => repairs() === 3, 'la réparation qui précède un refus est annoncée aussi');
      } finally {
        ws.close();
      }
    }

    // ---------- 13. Une ligne héritée (sans épingle) est rangée à sa première lecture ----------
    {
      const s = await stage('Le tour suit son combattant — héritage');
      const before = await turnOf(s, 3);
      srv.exec('UPDATE encounters SET turn_combatant_id = NULL WHERE id = ?', s.encId);
      eq(pin(s.encId), null, 'pré-requis : ligne sans épingle');
      const after = await stays(s, before, 'une ligne héritée');
      eq(pin(s.encId), holder(after)?.id, "la première lecture l'épingle sur place");
    }

    // ---------- 14. Le MD place le tour à la main : le rang décidé fait foi ----------
    {
      const s = await stage('Le tour suit son combattant — placement manuel');
      await turnOf(s, 3);
      const e = await detail(s.encId);
      const chosen = e.combatants[1]; // le deuxième gobelin
      const r = await api(base, 'PATCH', `/api/encounters/${s.encId}`, {
        token: GM,
        body: { turnIndex: 1 },
      });
      eq(r.status, 200, 'placement manuel');
      eq(holder(await detail(s.encId))?.id, chosen.id, 'le rang décidé fait foi');
      await kill(s.mobs[0].id); // le gobelin de tête, placé avant
      eq(
        holder(await detail(s.encId))?.id,
        chosen.id,
        'le placé garde son tour à son nouveau rang',
      );
    }
    // ---------- 15. Le cran garde le combattant du tour fini, tombé puis relevé ----------
    {
      const s = await stage('Le tour suit son combattant — cran relevé');
      const done = s.byRank(3); // son tour vient de finir : le cran est le sien
      await turnOf(s, 4);
      const step = (): { combatantId?: number | null } =>
        JSON.parse(
          srv.query('SELECT turn_snapshot AS snap FROM encounters WHERE id = ?', s.encId).snap,
        );
      eq(step().combatantId, done.id, 'pré-requis : le cran retient le combattant du tour fini');

      // Il tombe. Le cran garde SON identité : l'annulation servirait
      // l'héritier du créneau, mais il doit retrouver son tour une fois relevé.
      await api(base, 'PATCH', `/api/combatants/${done.id}`, {
        token: GM,
        body: { defeated: true },
      });
      eq(step().combatantId, done.id, 'le cran garde le combattant tombé');
      eq(holder(await detail(s.encId))?.name, 'Tempête 4', "le courant n'a pas bougé");

      // Relevé : son cran l'attendait.
      await api(base, 'PATCH', `/api/combatants/${done.id}`, {
        token: GM,
        body: { defeated: false },
      });
      const r = await api(base, 'POST', `/api/encounters/${s.encId}/prev-turn`, { token: GM });
      eq(r.status, 200, '« Tour précédent » après le relevé');
      eq(
        holder(await detail(s.encId))?.name,
        'Tempête 3',
        "l'annulation rend son tour au combattant relevé",
      );
      eq(pin(s.encId), done.id, 'le tour lui est épinglé');
    }
    {
      // Tant qu'il est à terre, l'annulation sert l'héritier du créneau.
      const s = await stage('Le tour suit son combattant — cran tombé');
      const done = s.byRank(3);
      await turnOf(s, 4);
      await api(base, 'PATCH', `/api/combatants/${done.id}`, {
        token: GM,
        body: { defeated: true },
      });
      const r = await api(base, 'POST', `/api/encounters/${s.encId}/prev-turn`, { token: GM });
      eq(r.status, 200, '« Tour précédent » tandis que le combattant du cran est tombé');
      const back = await detail(s.encId);
      eq(holder(back)?.name, 'Tempête 4', "l'annulation sert l'héritier du créneau");
      eq(holder(back)?.defeated, false, 'jamais un vaincu');
    }
    // ---------- 16. Le filet : une cascade SQL (suppression du personnage) ----------
    // Elle emporte un personnage de la fixture : cette passe ferme la marche.
    {
      const s = await stage('Le tour suit son combattant — cascade');
      const before = await turnOf(s, 3);
      const r = await api(base, 'DELETE', `/api/characters/${heroes[1].id}`, { token: GM });
      eq(r.status, 204, 'suppression du personnage');
      eq(
        srv.query('SELECT COUNT(*) AS n FROM combatants WHERE id = ?', s.byRank(2).id).n,
        0,
        'pré-requis : la cascade a emporté son combattant',
      );
      const after = await stays(s, before, 'une cascade SQL retire un combattant');
      eq(after.turnIndex, before.turnIndex - 1, 'la file remonte, le tour a suivi');
    }
  } finally {
    for (const id of encounters) await api(base, 'DELETE', `/api/encounters/${id}`, { token: GM });
    for (const h of heroes) await api(base, 'DELETE', `/api/characters/${h.id}`, { token: GM });
  }
}
