/**
 * Sorts toujours préparés et lancers gratuits des capacités du catalogue de
 * classe — helpers purs de l'onglet Sorts (ratchet R1 sur l'onglet lui-même).
 *
 * Toujours préparés, hors limite : domaine de clerc, terrain de druide, serment
 * de paladin et spécialité d'artificier (dérivés — relus avec la fiche).
 * Lancers gratuits : les effets `free-cast` (sort nommé, compteur du trait) et
 * `stored-spell` (Objet de stockage de sort) du catalogue de classe suivent le
 * MÊME mécanisme que les manifestations free-cast — une option de la feuille
 * d'incantation qui décrémente le compteur du trait.
 */
import {
  type Character,
  type CharacterFeature,
  type CharacterSpell,
  castAsArtificer,
  classesOf,
  invocationIdsOf,
} from '@table-sync/shared';
import { findClassFeature } from '@table-sync/shared/classFeatures';
import { findWarlockInvocation } from '@table-sync/shared/warlockInvocations';

/** Sorts lançables à volonté par les manifestations occultes connues. */
export function atWillSpellSlugs(invocationIds: string[]): Set<string> {
  const slugs = new Set<string>();
  for (const id of invocationIds) {
    const inv = findWarlockInvocation(id);
    if (inv?.effect?.kind === 'at-will') {
      for (const slug of inv.effect.spells) slugs.add(slug);
    }
  }
  return slugs;
}

/** La fiche a-t-elle une source de sorts toujours préparés (dérivés) ? */
export function hasBonusSpellSource(character: Character): boolean {
  return classesOf(character).some((c) => {
    if (c.classKey === 'Clerc') return !!c.subclassKey;
    if (c.classKey === 'Druide') return c.subclassKey === 'terre' && !!character.landCircle;
    if (c.classKey === 'Paladin') return !!c.subclassKey;
    // Sorts de spécialité (Alchimiste, Artilleur, Forgeron de guerre).
    if (c.classKey === 'Artificier') return !!c.subclassKey;
    return false;
  });
}

/** Un lancer sans emplacement au compteur d'un trait — l'étiquette nomme la
 *  source dans la feuille d'incantation (manifestation, Arcanum, spécialité
 *  d'artificier, objet de stockage de sort). */
export type FreeCast = {
  featureId: number;
  counterCurrent: number;
  label: 'at-will' | 'manifestation' | 'arcanum' | 'specialite' | 'stocke';
};

/** Lancers gratuits de l'onglet Sorts, par slug de sort. Priorité à ce qui ne
 *  coûte ni emplacement ni compteur : 1. manifestation free-cast (compteur du
 *  trait), 2. Arcanum mystique (sur les sorts CONNUS), 3. à volonté (illimité),
 *  4. capacités du catalogue de classe — lancer gratuit nommé, Objet de
 *  stockage — sur TOUTES les lignes, sorts de spécialité toujours préparés
 *  compris. Chacune s'installe seulement sur un sort encore libre : une option
 *  à volonté ne se laisse pas remplacer par un lancer qui dépense un compteur
 *  (Vigueur fiélonne face à l'Objet de stockage). */
export function buildFreeCastMap(
  character: Character,
  features: CharacterFeature[],
  knownSpells: CharacterSpell[],
  spellRows: CharacterSpell[],
): Record<string, FreeCast> {
  const map: Record<string, FreeCast> = {};
  for (const f of features) {
    if (!f.catalogId || (f.counterCurrent ?? 0) <= 0) continue;
    const inv = findWarlockInvocation(f.catalogId);
    if (inv?.effect?.kind === 'free-cast') {
      map[inv.effect.spell] = {
        featureId: f.id,
        counterCurrent: f.counterCurrent ?? 0,
        label: 'manifestation',
      };
    }
  }
  const arcanumFeatureByLevel = new Map<number, CharacterFeature>();
  for (const f of features) {
    const m = f.catalogId?.match(/^occultiste-arcanum-(\d)$/);
    if (m && (f.counterCurrent ?? 0) > 0) arcanumFeatureByLevel.set(Number(m[1]), f);
  }
  for (const cs of knownSpells) {
    const lvl = cs.spell.level;
    if (lvl < 6 || lvl > 9) continue;
    const feat = arcanumFeatureByLevel.get(lvl);
    if (!feat || map[cs.spell.srdIndex]) continue;
    map[cs.spell.srdIndex] = {
      featureId: feat.id,
      counterCurrent: feat.counterCurrent ?? 0,
      label: 'arcanum',
    };
  }
  for (const slug of atWillSpellSlugs(invocationIdsOf(features))) {
    if (!map[slug]) {
      map[slug] = { featureId: 0, counterCurrent: Infinity, label: 'at-will' };
    }
  }
  for (const [slug, cast] of Object.entries(catalogFreeCasts(character, features, spellRows))) {
    map[slug] ??= cast;
  }
  return map;
}

/** Incantation d'UNE action (libellé stocké, français) — Objet de stockage. */
const ONE_ACTION = '1 action';

/**
 * Lancers gratuits des effets du catalogue de classe : un sort nommé
 * (`free-cast`) ou tout sort d'artificier de niv. 1-2 à incantation d'une
 * action (`stored-spell`). Un sort déjà servi par une autre source n'est pas
 * remplacé.
 */
export function catalogFreeCasts(
  character: Character,
  features: CharacterFeature[],
  charSpells: CharacterSpell[],
): Record<string, FreeCast> {
  const map: Record<string, FreeCast> = {};
  for (const f of features) {
    if (!f.catalogId || (f.counterCurrent ?? 0) <= 0) continue;
    for (const effect of findClassFeature(f.catalogId)?.effects ?? []) {
      if (effect.kind === 'free-cast') {
        map[effect.spell] ??= {
          featureId: f.id,
          counterCurrent: f.counterCurrent ?? 0,
          label: 'specialite',
        };
      } else if (effect.kind === 'stored-spell') {
        for (const cs of charSpells) {
          if (cs.spell.level < 1 || cs.spell.level > 2) continue;
          if (cs.spell.castingTime?.trim() !== ONE_ACTION) continue;
          if (!castAsArtificer(character, cs.spell.classes, cs.classSource)) continue;
          map[cs.spell.srdIndex] ??= {
            featureId: f.id,
            counterCurrent: f.counterCurrent ?? 0,
            label: 'stocke',
          };
        }
      }
    }
  }
  return map;
}
