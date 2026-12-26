/**
 * Section « Défenses » du formulaire monstre custom — divulgation
 * progressive (audit #384) : les 55 puces (13 types de dégâts × 3 + 16
 * états) toujours déployées coûtaient ~1 000 px sur un téléphone pour un
 * bloc que la plupart des monstres laissent vide. UNE <details> (l'idiome
 * de FeatureRollWidget) replie la section entière, fermée par défaut ;
 * le résumé fermé dit ce qui est posé, recalculé du draft à CHAQUE rendu —
 * rien de posé ne devient jamais invisible. Affichage seul, jamais
 * appliqué automatiquement : les quatre groupes gardent leurs libellés,
 * leurs options et leurs champs de draft — rien n'est retiré.
 *
 * `ChipGroup` et `ToggleChip` sont les primitives de puce du formulaire
 * monstre : le noyau (MonsterFields) les réutilise pour les jets de
 * sauvegarde et les compétences — une seule peau de puce, jamais deux.
 */
import { type ReactNode, useId } from 'react';
import { useTranslation } from 'react-i18next';
import { DND_CONDITIONS_FR } from '@table-sync/shared';
import { conditionLabel, damageType } from '../i18n/labels';
import { DAMAGE_TYPES_FR, type MonsterDraft } from './monsterDraft';

/** Un groupe de puces `aria-pressed`, NOMMÉ par son libellé (l'idiome du
 *  `SidePick` des modals d'ajout) : sans lui un lecteur d'écran égrenait plus
 *  de 80 boutons sans savoir à quelle liste ils appartenaient. */
export function ChipGroup({
  label,
  hint,
  id,
  children,
}: {
  label: string;
  hint?: string;
  /** Ancre id optionnelle — l'index de sections du modal monstre y saute. */
  id?: string;
  children: ReactNode;
}) {
  const labelId = useId();
  return (
    <div id={id}>
      <span className="label" id={labelId}>
        {label}
      </span>
      {hint && <div className="text-xs text-ink-400 mb-1.5">{hint}</div>}
      <div role="group" aria-labelledby={labelId} className="flex flex-wrap gap-1.5">
        {children}
      </div>
    </div>
  );
}

/** La puce à bascule `aria-pressed` du formulaire monstre : 44 px de doigt,
 *  encre quand elle est posée, parchemin sinon. */
export function ToggleChip({
  checked,
  onToggle,
  children,
}: {
  checked: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={checked}
      className={`min-h-11 px-3 rounded-full border text-xs font-medium transition-colors ${
        checked
          ? 'bg-ink-100 border-ink-300 text-ink-700 font-semibold'
          : 'bg-parchment-100 border-parchment-300 text-ink-500 hover:bg-parchment-200'
      }`}
    >
      {children}
    </button>
  );
}

export function MonsterDefenses({
  draft,
  onChange,
}: {
  draft: MonsterDraft;
  onChange: (draft: MonsterDraft) => void;
}) {
  const { t } = useTranslation();

  const toggleIn = (list: string[], value: string): string[] =>
    list.includes(value) ? list.filter((v) => v !== value) : [...list, value];

  /** Libellé affiché d'une valeur stockée FR : identité en FR, miroir EN
   *  (« acide » → « acid ») — la valeur posée sur le draft reste la FR. */
  const displayDamage = (v: string) => damageType(v) ?? v;

  /** Une liste de puces `aria-pressed`, nommée par son libellé. Le rendu
   *  affiché passe par `render` (bilingue), la valeur basculée reste la FR. */
  const chipSelect = (
    label: string,
    options: readonly string[],
    selected: string[],
    onToggle: (v: string) => void,
    render: (opt: string) => string = (opt) => opt,
  ) => (
    <ChipGroup label={label}>
      {options.map((opt) => (
        <ToggleChip key={opt} checked={selected.includes(opt)} onToggle={() => onToggle(opt)}>
          {render(opt)}
        </ToggleChip>
      ))}
    </ChipGroup>
  );

  /** Le résumé fermé, recalculé du draft à chaque rendu : ce qui est posé
   *  reste lisible section close — « Résistances aux dégâts : feu, froid ·
   *  Immunités aux états : charmé ». Vide, la section dit « Aucune ». Les
   *  valeurs passent par le même miroir que les puces. */
  const setGroups = (
    [
      [t('monstrecustom.vulnerabilites'), draft.damageVulnerabilities, displayDamage],
      [t('monstrecustom.resistances'), draft.damageResistances, displayDamage],
      [t('monstrecustom.immunites.degats'), draft.damageImmunities, displayDamage],
      [t('monstrecustom.immunites.conditions'), draft.conditionImmunities, conditionLabel],
    ] as [string, string[], (v: string) => string][]
  ).filter(([, selected]) => selected.length > 0);
  const summary = setGroups
    .map(([label, selected, display]) => `${label} : ${selected.map(display).join(', ')}`)
    .join(' · ');

  return (
    <div className="space-y-3">
      <h3 id="mcf-defenses" className="section-title">
        {t('monstrecustom.defenses')}
      </h3>
      <details className="group">
        {/* La rangée fermée parle « contrôle » (la peau des rangées
            tapables des feuilles — options d'incantation, picker de cible) :
            sur un résumé de trois lignes, le seul ▸ se noyait dans la prose. */}
        <summary className="cursor-pointer select-none min-h-11 flex items-center gap-1.5 rounded-xl border border-parchment-300 bg-parchment-50 px-3 hover:bg-parchment-100 text-xs font-medium text-ink-700">
          <span
            className="text-ink-400 transition-transform group-open:rotate-90 motion-reduce:transition-none"
            aria-hidden="true"
          >
            ▸
          </span>
          {/* Le nom accessible porte la section (« Défenses : … ») : le
              lecteur d'écran qui atteint la bascule au clavier sait de quoi. */}
          <span className="sr-only">{t('monstrecustom.defenses')} : </span>
          <span>{summary || t('monstrecustom.defenses.aucune')}</span>
        </summary>
        <div className="space-y-3 pt-2 px-1">
          {chipSelect(
            t('monstrecustom.vulnerabilites'),
            DAMAGE_TYPES_FR,
            draft.damageVulnerabilities,
            (v) =>
              onChange({
                ...draft,
                damageVulnerabilities: toggleIn(draft.damageVulnerabilities, v),
              }),
            displayDamage,
          )}
          {chipSelect(
            t('monstrecustom.resistances'),
            DAMAGE_TYPES_FR,
            draft.damageResistances,
            (v) => onChange({ ...draft, damageResistances: toggleIn(draft.damageResistances, v) }),
            displayDamage,
          )}
          {chipSelect(
            t('monstrecustom.immunites.degats'),
            DAMAGE_TYPES_FR,
            draft.damageImmunities,
            (v) => onChange({ ...draft, damageImmunities: toggleIn(draft.damageImmunities, v) }),
            displayDamage,
          )}
          {chipSelect(
            t('monstrecustom.immunites.conditions'),
            DND_CONDITIONS_FR,
            draft.conditionImmunities,
            (v) =>
              onChange({ ...draft, conditionImmunities: toggleIn(draft.conditionImmunities, v) }),
            conditionLabel,
          )}
        </div>
      </details>
    </div>
  );
}
