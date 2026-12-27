/**
 * Rupture de concentration — l'écriture partagée du PATCH de fiche et du
 * repos : désactive les effets actifs liés au lanceur (portés par lui OU
 * castés par lui sur autrui / « Autre ») et renvoie les porteurs touchés.
 * La CA des combatants suit côté appelant (le porteur peut être en
 * initiative) — voir mirrorAcToCombatants.
 */

import { and, eq } from 'drizzle-orm';
import type { getDrizzle } from '../../db/drizzle.ts';
import { characterSpellEffects } from '../../db/schema.ts';

export function dropConcentration(
  drizzle: ReturnType<typeof getDrizzle>,
  charId: number,
): number[] {
  // Le lanceur juge la rupture : ses effets PORTÉS et ceux qu'il a CASTÉS
  // sur autrui / « Autre » partagent caster_character_id.
  const actifsDuLancer = and(
    eq(characterSpellEffects.casterCharacterId, charId),
    eq(characterSpellEffects.tiedToConcentration, 1),
    eq(characterSpellEffects.active, 1),
  );
  const dropped = drizzle
    .select({ characterId: characterSpellEffects.characterId })
    .from(characterSpellEffects)
    .where(actifsDuLancer)
    .all() as any[];
  drizzle.update(characterSpellEffects).set({ active: 0 }).where(actifsDuLancer).run();
  return [...new Set(dropped.map((r) => r.characterId))];
}
