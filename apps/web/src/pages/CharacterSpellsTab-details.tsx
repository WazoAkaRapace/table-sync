// déplacement pur depuis CharacterSpellsTab.tsx (ratchet R1)
import {
  type ABILITY_SHORT_FR,
  type Character,
  classLevelOf,
  classesOf,
  formatModifier,
  potentCantripBonus,
  type Spell,
  spellDamageAtLevel,
  spellHealingAtLevel,
  spellSaveDC,
  type SpellSchool,
} from '@table-sync/shared';
import { Fragment } from 'react';
import { useTranslation } from 'react-i18next';
import { Glyph } from '../components/Glyph';
import { TableBadge } from '../components/TableBadge';
import { Chip, SkeletonBlock } from '../components/ui';
import { abilityShort, damageType, schoolLabel } from '../i18n/labels';
import { SCHOOL_TEXT } from './CharacterSpellsTab-lib';

// ---------- Loading skeleton ----------

export function SpellRowSkeleton() {
  return (
    <div className="bg-parchment-50 border border-parchment-200 rounded-lg p-3 flex items-center gap-3">
      <SkeletonBlock className="h-2.5 w-2.5 rounded-full bg-parchment-300 shrink-0" />
      <div className="flex-1 space-y-1.5 min-w-0">
        <SkeletonBlock className="h-3 w-1/2" />
        <SkeletonBlock className="h-2 w-1/3" />
      </div>
      <SkeletonBlock className="h-8 w-8 rounded-lg shrink-0" />
    </div>
  );
}

// DC success type label KEYS — resolved through t() at render time
const DC_SUCCESS_KEYS: Record<string, string> = {
  none: 'sorts.aucun.effet.en.cas.de.reussite',
  half: 'sorts.moitie.des.degats.en.cas.de.reussite',
  other: 'sorts.effet.reduit.en.cas.de.reussite',
};

/** Parse JSON safely, returning null on failure. */
function safeParse<T>(json: string | null): T | null {
  if (!json) return null;
  try {
    return JSON.parse(json) as T;
  } catch {
    return null;
  }
}

/**
 * Incantation puissante (Lumière/Savoir 8) sur un mineur : +SAG si le sort
 * est bien un mineur DE CLERC pour ce personnage (source Clerc connue, ou
 * catalogue où le sort est proposé au Clerc).
 */
function potentBonusFor(spell: Spell, character: Character, classSource: string | null): number {
  if (spell.level !== 0) return 0;
  const isClericCantrip =
    classSource === 'Clerc' || (!classSource && spell.classes.includes('Clerc'));
  return isClericCantrip ? potentCantripBonus(character) : 0;
}

/** Niveau de mise à l'échelle d'un mineur : niveau de CLASSE du sort (RAW),
 *  pas le niveau total. Une source NON POSSÉDÉE par le personnage (filtre du
 *  catalogue) ne compte pas : repli sur une classe possédée qui propose le
 *  sort, sinon le niveau total — jamais le niveau 1 d'une classe absente. */
function cantripScaleLevel(spell: Spell, character: Character, classSource: string | null): number {
  if (classSource) {
    const lvl = classLevelOf(character, classSource);
    if (lvl > 0) return lvl;
  }
  const match = classesOf(character).find((c) => spell.classes.includes(c.classKey));
  return match ? match.level : (character.level ?? 1);
}

/** Render spell stat badges: save DC, attack bonus, damage — computed from character stats. */
/** Pilule or « sort de la table » — suffixe du nom, lignes du grimoire ET
 * du catalogue (jamais de la feuille d'incantation : le lancé ne distingue pas). */
export function TableSpellBadge() {
  const { t } = useTranslation();
  return <TableBadge label={t('sorts.de.la.table')} className="ml-1 align-middle" />;
}

export function SpellStatBadges({
  spell,
  castingMod,
  profBonus,
  isCaster,
  charLevel,
  character,
  classSource = null,
  attackBonus = 0,
}: {
  spell: Spell;
  castingMod: number;
  profBonus: number;
  isCaster: boolean;
  charLevel: number;
  character: Character;
  /** Classe d'origine du sort (mineurs : mise à l'échelle + Incantation
   *  puissante par niveau de CLASSE) — null au catalogue. */
  classSource?: string | null;
  /** Bonus d'attaque avec un sort venu des objets imprégnés tenus (Focaliseur
   *  arcanique amélioré) — le même que le bandeau et la feuille d'incantation. */
  attackBonus?: number;
}) {
  const { t } = useTranslation();
  if (!isCaster) return null;

  const dc = safeParse<{
    dc_type?: { index?: string; name?: string } | null;
    dc_success?: string;
  }>(spell.dcJson);

  // Mineurs : le dé suit le niveau de CLASSE (RAW), le bonus d'Incantation
  // puissante (Lumière/Savoir 8) s'y ajoute — title qui nomme le trait.
  const scaleLevel =
    spell.level === 0 ? cantripScaleLevel(spell, character, classSource) : charLevel;
  const potent = potentBonusFor(spell, character, classSource);
  const { dice, typeFr, addsModifier } = spellDamageAtLevel(spell, spell.level, scaleLevel);
  // « + MOD » (Arme spirituelle) : modificateur d'incantation du sort.
  const modPart = addsModifier ? formatModifier(castingMod) : '';
  const damageDice = !dice
    ? null
    : `${dice}${potent > 0 ? `+${potent}` : ''}${modPart}${typeFr ? ` ${damageType(typeFr) ?? typeFr}` : ''}`;
  const potentTitle =
    potent > 0 ? t('sorts.degats.incantation.puissante', { mod: potent }) : undefined;
  const healing = spellHealingAtLevel(spell, spell.level, charLevel);
  const attackTotal = castingMod + profBonus + attackBonus;
  const dcValue = spellSaveDC(castingMod, profBonus);

  // No relevant data to show
  if (!dc && !spell.attackType && !damageDice && !healing.dice) return null;

  return (
    <div className="flex flex-wrap gap-1.5 pt-0.5">
      {dc && (
        <Chip tone="blue">
          <Glyph name="shield" /> {t('sorts.dd')} {dcValue}
          {dc.dc_type?.index && (
            <span className="text-blue-700">
              ·{' '}
              {abilityShort(dc.dc_type.index as keyof typeof ABILITY_SHORT_FR) ??
                dc.dc_type.index.toUpperCase()}
            </span>
          )}
          {dc.dc_success && dc.dc_success !== 'none' && (
            <span className="text-blue-400">
              · {DC_SUCCESS_KEYS[dc.dc_success] ? t(DC_SUCCESS_KEYS[dc.dc_success]) : ''}
            </span>
          )}
        </Chip>
      )}
      {spell.attackType && (
        <Chip tone="red">
          <Glyph name="target" /> {formatModifier(attackTotal)}
          <span className="text-red-700">
            · {spell.attackType === 'ranged' ? t('sorts.distance') : t('sorts.corps.a.corps')}
          </span>
        </Chip>
      )}
      {damageDice && (
        <Chip tone="orange" title={potentTitle}>
          <Glyph name="combat" /> {damageDice}
        </Chip>
      )}
      {healing.dice && (
        <Chip
          tone="green"
          title={
            healing.addsModifier
              ? t('sorts.points.de.vie.restaures.des.modificateur')
              : t('sorts.points.de.vie.restaures')
          }
        >
          <Glyph name="heart" /> {healing.dice}
          {healing.addsModifier ? formatModifier(castingMod) : ''} {t('sorts.pv')}
        </Chip>
      )}
    </div>
  );
}

// ---------- Expanded-detail meta line ----------

/** Duration reading: the concentration glyph precedes the data's label (prefix stripped). */
function spellDurationLabel(spell: Spell, concLabel: string): string | null {
  if (!spell.duration && !spell.concentration) return null;
  let d = spell.duration ?? '';
  if (spell.concentration && /^concentration,?\s*/i.test(d)) {
    d = d.replace(/^concentration,?\s*/i, '');
    return `${d ? d.charAt(0).toUpperCase() + d.slice(1) : concLabel}`;
  }
  if (spell.concentration) return d || concLabel;
  return d.charAt(0).toUpperCase() + d.slice(1);
}

/** One sober typographic line: school · range · duration · components (+ ritual tint). */
export function SpellMetaLine({ spell }: { spell: Spell }) {
  const { t } = useTranslation();
  const parts: Array<[string, React.ReactNode]> = [];
  const schoolText = schoolLabel(spell.school as SpellSchool) ?? spell.school;
  parts.push([
    'school',
    <span key="school" className={`font-medium ${SCHOOL_TEXT[spell.school] ?? 'text-ink-600'}`}>
      {schoolText}
    </span>,
  ]);
  if (spell.rangeText) parts.push(['range', <span key="range">{spell.rangeText}</span>]);
  const duration = spellDurationLabel(spell, t('sorts.concentration'));
  if (duration)
    parts.push([
      'duration',
      <span key="duration" className="inline-flex items-center gap-0.5">
        {spell.concentration && <Glyph name="concentration" />} {duration}
      </span>,
    ]);
  if (spell.components.length > 0)
    parts.push(['components', <span key="components">{spell.components.join(', ')}</span>]);
  if (spell.ritual)
    parts.push([
      'ritual',
      <span key="ritual" className="text-purple-700 font-medium">
        {t('sorts.rituel')}
      </span>,
    ]);
  return (
    <p className="text-[11px] text-ink-500 leading-relaxed">
      {parts.map(([k, node], i) => (
        <Fragment key={k}>
          {i > 0 && <span className="text-parchment-400"> · </span>}
          {node}
        </Fragment>
      ))}
      {spell.material && (
        <span className="block text-ink-400 truncate">
          {t('sorts.materiel')} {spell.material}
        </span>
      )}
    </p>
  );
}
