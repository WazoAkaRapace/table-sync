/**
 * Matching des sorts cités dans une description d'incantation du bloc de
 * stats (extrait de MonsterStatBlock.tsx — ratchet R1, taille de fichier).
 * Logique PURE : aucun rendu, aucune dépendance au composant.
 */

/** Light spell row from GET /api/spells/light */
export interface SpellLight {
  id: number;
  name: string;
  level: number;
}

/** Normalize a name for matching: lowercase, no accents, no spaces.
 *  Space-insensitive so OCR splits like "déguise ment" still match "déguisement". */
function normalizeSpellName(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, '');
}

/**
 * Extract spell names mentioned in a spellcasting description and match them
 * against the catalog. Returns the catalog entries (deduped, in text order).
 */
export function matchSpellsInText(desc: string, catalog: SpellLight[]): SpellLight[] {
  // Remove level/slot markers so spell lists split cleanly
  const cleaned = desc
    .replace(/\d+e?r?\s*niveau\s*\([^)]*\)/gi, ';')
    .replace(/tours?\s+de\s+magie\s*\([^)]*\)/gi, ';')
    .replace(/\d+\s*emplacements?/gi, ';');

  const byName = new Map<string, SpellLight>();
  for (const s of catalog) byName.set(normalizeSpellName(s.name), s);

  const found: SpellLight[] = [];
  const seen = new Set<number>();
  // Join line breaks into spaces first: OCR splits names like "déguise\nment",
  // and matching is space-insensitive so they still match "déguisement".
  const flat = cleaned.replace(/\n/g, ' ');
  // Split on list separators: commas, semicolons, colons, periods, parens
  for (const raw of flat.split(/[,;:.()]/)) {
    const name = raw.replace(/\*/g, '').trim();
    if (!name || name.length < 3) continue;
    const hit = byName.get(normalizeSpellName(name));
    if (hit && !seen.has(hit.id)) {
      seen.add(hit.id);
      found.push(hit);
    }
  }
  return found;
}
