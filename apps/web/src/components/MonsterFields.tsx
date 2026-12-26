/**
 * Panneau « Monstre personnalisé » du pupitre du MD — plan « Contenus
 * personnalisés » (2026-11, PR monstres). Statblock HYBRIDE (Q5a) : noyau
 * combat structuré (CA, PV/dés de vie, caracs 6, FP, vitesses, résistances)
 * + traits/actions en listes nom + texte libre. Le PX et le bonus de
 * maîtrise sont DÉRIVÉS du FP (tables SRD 5.1) et affichés en chips —
 * jamais saisis. Helper, pas automation : rien n'est jeté pour le MD.
 *
 * Le draft vit dans le state du modal hôte (gabarit WeaponFields) ; l'aperçu
 * embarqué (pied de modal) rend le VRAI MonsterStatBlock sur le bloc dérivé
 * du draft — le MD voit la fiche que le traqueur ouvrira.
 */
// Types, helpers et constantes du draft : composants/monsterDraft.ts (gate R1).
import {
  ABILITY_KEYS,
  MONSTER_SKILL_ABILITY,
  SPEED_MODES,
  averageHp,
  monsterDraftProblems,
  type MonsterDraft,
  type MonsterEntryDraft,
} from './monsterDraft';
// Défenses : divulgation progressive (audit #384) + primitives de puce
// partagées (ChipGroup, ToggleChip — une seule peau de puce).
import { ChipGroup, MonsterDefenses, ToggleChip } from './MonsterDefenses';
// Ré-exports : l'hôte (CustomMonstersTab) importe le draft depuis ici.
export {
  ABILITY_KEYS,
  EMPTY_MONSTER_DRAFT,
  type MonsterDraft,
  type MonsterEntryDraft,
  type MonsterSkillDraft,
  SPEED_MODES,
  averageHp,
  monsterDraftFromMonster,
  monsterDraftPayload,
  monsterDraftValid,
  monsterSkillKey,
} from './monsterDraft';
import {
  DND_SKILLS,
  MONSTER_CR_VALUES,
  MONSTER_SIZE_LABELS_FR,
  MONSTER_TYPES_FR,
  abilityModifier,
  formatCR,
  formatModifier,
  monsterProficiencyBonus,
  monsterSavingThrows,
  monsterXpForCR,
} from '@table-sync/shared';
import type { MonsterAbilityKey } from '@table-sync/shared';
import { type ReactNode, useId, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { appLocale } from '../i18n';
import {
  monsterAbilityAria,
  monsterAbilityShort,
  monsterSave,
  monsterSizeLabel,
  monsterTypeLabel,
  skillInfoLabel,
} from '../i18n/labels';
import { Chip } from './ui';
import { Glyph } from './Glyph';

/** Le mot d'un champ qui ne parse pas (l'idiome des dés de vie) — il se LIT
 *  sous le champ, qui le cite par `aria-describedby`. */
function FieldError({ id, children }: { id: string; children: ReactNode }) {
  return (
    <span id={id} className="block text-xs text-orange-700 mt-1">
      {children}
    </span>
  );
}

/** Un champ du noyau (libellé, champ, mot d'erreur). La valeur qui grille
 *  l'enregistrement se dit SUR PLACE — le bouton restait grisé sans mot. Le
 *  mot vit HORS du <label> : il ne change pas le nom du champ. */
function CoreField({
  label,
  value,
  onChange,
  invalid,
  message,
  className = 'input',
  type = 'number',
  min,
  max,
  placeholder,
  anchorId,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  /** La valeur ne parse pas — l'enregistrement est grillé dessus. */
  invalid: boolean;
  message: string;
  className?: string;
  type?: 'number' | 'text';
  min?: number;
  max?: number;
  placeholder?: string;
  /** Ancre id stable — la barre d'action du modal y porte le champ fautif. */
  anchorId?: string;
}) {
  const autoId = useId();
  const inputId = anchorId ?? autoId;
  const errorId = useId();
  return (
    <div>
      <label className="block" htmlFor={inputId}>
        <span className="label">{label}</span>
        <input
          type={type}
          id={inputId}
          // Le pavé NUMÉRIQUE ne tape ni « d » ni « + » : la formule de dés
          // (« 10d8+20 », type="text") garde le clavier texte — sur iOS, le
          // pavé numérique n'offre aucune porte vers les lettres.
          inputMode={type === 'number' ? 'numeric' : undefined}
          className={`${className} ${invalid ? 'border-orange-400' : ''}`}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          min={min}
          max={max}
          placeholder={placeholder}
          aria-invalid={invalid || undefined}
          aria-describedby={invalid ? errorId : undefined}
        />
      </label>
      {invalid && <FieldError id={errorId}>{message}</FieldError>}
    </div>
  );
}
export function MonsterFields({
  draft,
  onChange,
}: {
  draft: MonsterDraft;
  onChange: (draft: MonsterDraft) => void;
}) {
  const { t } = useTranslation();
  // Ce qui grille l'enregistrement, champ par champ : chacun le dit sur place.
  const problems = useMemo(() => monsterDraftProblems(draft), [draft]);
  const perTurnInvalid = problems.has('legendaryActionsPerTurn');
  const abilitiesErrorId = useId();
  const perTurnId = useId();
  const perTurnErrorId = useId();
  const avgHp = useMemo(
    () => averageHp(draft.hitDice, Number(draft.hitPoints) || 0),
    [draft.hitDice, draft.hitPoints],
  );
  const xp = monsterXpForCR(draft.challengeRating);
  const prof = monsterProficiencyBonus(draft.challengeRating);

  const toggleIn = (list: string[], value: string): string[] =>
    list.includes(value) ? list.filter((v) => v !== value) : [...list, value];

  /** Pose une liste d'entrées sur le draft, selon le genre d'éditeur. */
  const withEntries = (
    kind: 'trait' | 'action' | 'legendaire' | 'antre',
    d: MonsterDraft,
    list: MonsterEntryDraft[],
  ): MonsterDraft =>
    kind === 'trait'
      ? { ...d, traits: list }
      : kind === 'action'
        ? { ...d, actions: list }
        : kind === 'legendaire'
          ? { ...d, legendaryActions: list }
          : { ...d, lairActions: list };

  // Clés i18n par genre d'éditeur (littéraux pointés, jamais un gabarit).
  const entryLabel = (kind: 'trait' | 'action' | 'legendaire' | 'antre') =>
    kind === 'trait'
      ? t('monstrecustom.trait')
      : kind === 'action'
        ? t('monstrecustom.action')
        : kind === 'legendaire'
          ? t('monstrecustom.legendaire')
          : t('monstrecustom.antre');
  const entryAddLabel = (kind: 'trait' | 'action' | 'legendaire' | 'antre') =>
    kind === 'trait'
      ? t('monstrecustom.trait.ajouter')
      : kind === 'action'
        ? t('monstrecustom.action.ajouter')
        : kind === 'legendaire'
          ? t('monstrecustom.legendaire.ajouter')
          : t('monstrecustom.antre.ajouter');

  const entryEditor = (
    entries: MonsterEntryDraft[],
    kind: 'trait' | 'action' | 'legendaire' | 'antre',
  ) => (
    <div className="space-y-2">
      {entries.map((entry, i) => (
        <div
          key={i}
          className="rounded-lg border border-parchment-200 bg-parchment-50 p-2 space-y-1.5"
        >
          <div className="flex gap-2">
            <input
              className="input flex-1"
              value={entry.name}
              onChange={(e) => {
                const next = [...entries];
                next[i] = { ...entry, name: e.target.value };
                onChange(withEntries(kind, draft, next));
              }}
              placeholder={entryLabel(kind)}
              aria-label={`${entryLabel(kind)} ${i + 1}`}
            />
            <button
              type="button"
              onClick={() =>
                onChange(
                  withEntries(
                    kind,
                    draft,
                    entries.filter((_, j) => j !== i),
                  ),
                )
              }
              className="btn-ghost text-ink-400 hover:text-red-700 min-w-11 min-h-11 shrink-0"
              aria-label={t('monstrecustom.retirer', {
                label: entry.name || `${i + 1}`,
              })}
            >
              <Glyph name="close" />
            </button>
          </div>
          <textarea
            className="input text-sm"
            rows={2}
            value={entry.text}
            onChange={(e) => {
              const next = [...entries];
              next[i] = { ...entry, text: e.target.value };
              onChange(withEntries(kind, draft, next));
            }}
            placeholder={t('monstrecustom.texte.libre')}
            aria-label={`${t('monstrecustom.texte.de', { label: entry.name || `${i + 1}` })}`}
          />
        </div>
      ))}
      <button
        type="button"
        onClick={() => onChange(withEntries(kind, draft, [...entries, { name: '', text: '' }]))}
        className="btn-secondary min-h-11 text-sm"
      >
        {entryAddLabel(kind)}
      </button>
    </div>
  );

  /** Une liste de puces `aria-pressed`, nommée par son libellé. `id` : ancre
   *  optionnelle de l'index de sections du modal hôte. */
  const chipSelect = (
    label: string,
    options: readonly string[],
    selected: string[],
    onToggle: (v: string) => void,
    render: (opt: string) => string = (opt) => opt,
    hint?: string,
    id?: string,
  ) => (
    <ChipGroup label={label} hint={hint} id={id}>
      {options.map((opt) => (
        <ToggleChip key={opt} checked={selected.includes(opt)} onToggle={() => onToggle(opt)}>
          {render(opt)}
        </ToggleChip>
      ))}
    </ChipGroup>
  );

  return (
    <div className="space-y-4">
      {/* --- Identité --- */}
      <div id="mcf-identite" className="grid grid-cols-2 gap-3">
        <label className="block col-span-2 sm:col-span-1">
          <span className="label">{t('monstrecustom.nom')}</span>
          <input
            id="mcf-champ-nom"
            className="input"
            value={draft.nameFr}
            onChange={(e) => onChange({ ...draft, nameFr: e.target.value })}
            placeholder={t('monstrecustom.nom.exemple')}
            autoFocus
            required
          />
        </label>
        <label className="block">
          <span className="label">{t('monstrecustom.type')}</span>
          <select
            className="input"
            value={draft.type}
            onChange={(e) => onChange({ ...draft, type: e.target.value })}
          >
            {/* La VALEUR reste le mot FR stocké ; seul le libellé suit la langue. */}
            {MONSTER_TYPES_FR.map((type) => (
              <option key={type} value={type}>
                {monsterTypeLabel(type)}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="label">{t('monstrecustom.soustype')}</span>
          <input
            className="input"
            value={draft.subtype}
            onChange={(e) => onChange({ ...draft, subtype: e.target.value })}
            placeholder={t('monstrecustom.soustype.exemple')}
            maxLength={60}
          />
        </label>
        <label className="block">
          <span className="label">{t('monstrecustom.taille')}</span>
          <select
            className="input"
            value={draft.size}
            onChange={(e) => onChange({ ...draft, size: e.target.value })}
          >
            {/* La VALEUR reste le code stocké (le moteur le lit) ; seul le
              libellé suit la langue (« Moyen » / « Medium »). */}
            {Object.keys(MONSTER_SIZE_LABELS_FR).map((code) => (
              <option key={code} value={code}>
                {monsterSizeLabel(code)}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="label">{t('monstrecustom.alignement')}</span>
          <input
            className="input"
            value={draft.alignment}
            onChange={(e) => onChange({ ...draft, alignment: e.target.value })}
            placeholder={t('monstrecustom.alignement.exemple')}
          />
        </label>
      </div>

      {/* --- Noyau combat --- */}
      <div>
        <h3 id="mcf-noyau" className="section-title">
          {t('monstrecustom.noyau.combat')}
        </h3>
        <div className="mt-2 grid grid-cols-2 gap-3">
          <CoreField
            label={t('monstrecustom.ca')}
            anchorId="mcf-champ-ca"
            value={draft.armorClass}
            onChange={(v) => onChange({ ...draft, armorClass: v })}
            invalid={problems.has('armorClass')}
            message={t('monstrecustom.ca.invalide')}
            min={1}
            max={30}
          />
          <label className="block">
            <span className="label">{t('monstrecustom.ca.desc')}</span>
            <input
              className="input"
              value={draft.armorDesc}
              onChange={(e) => onChange({ ...draft, armorDesc: e.target.value })}
              placeholder={t('monstrecustom.ca.desc.exemple')}
            />
          </label>
          <CoreField
            label={t('monstrecustom.pv')}
            anchorId="mcf-champ-pv"
            value={draft.hitPoints}
            onChange={(v) => onChange({ ...draft, hitPoints: v })}
            invalid={problems.has('hitPoints')}
            message={t('monstrecustom.pv.invalide')}
            min={1}
          />
          <CoreField
            label={t('monstrecustom.des.de.vie')}
            anchorId="mcf-champ-des"
            type="text"
            className="input font-mono"
            value={draft.hitDice}
            onChange={(v) => onChange({ ...draft, hitDice: v })}
            invalid={problems.has('hitDice')}
            message={t('monstrecustom.des.de.vie.invalide')}
            placeholder="10d8+20"
          />
        </div>
        {avgHp !== null && !problems.has('hitDice') && (
          <p className="text-xs text-ink-400 mt-1.5 font-mono">
            {t('monstrecustom.pv.moyens', { hp: avgHp })}
          </p>
        )}
      </div>

      {/* 6 caractéristiques : grille 2×3 sur mobile (reco plan §6 Q3),
          modificateurs dérivés en mono sous chaque score. */}
      <div>
        <h3 id="mcf-caracteristiques" className="section-title">
          {t('monstrecustom.caracteristiques')}
        </h3>
        <div className="mt-2 grid grid-cols-2 sm:grid-cols-3 gap-2">
          {ABILITY_KEYS.map((key) => {
            const invalid = problems.has(`ability:${key}`);
            return (
              <label key={key} className="block">
                {/* Abréviation bilingue (« SAG » / « WIS ») — le code stocké reste FR. */}
                <span className="label uppercase">{monsterAbilityShort(key)}</span>
                <input
                  id={`mcf-champ-carac-${key}`}
                  type="number"
                  inputMode="numeric"
                  className={`input text-center ${invalid ? 'border-orange-400' : ''}`}
                  value={draft.abilities[key]}
                  onChange={(e) =>
                    onChange({ ...draft, abilities: { ...draft.abilities, [key]: e.target.value } })
                  }
                  min={1}
                  max={30}
                  aria-label={t('monstrecustom.carac.aria', { key: monsterAbilityAria(key) })}
                  aria-invalid={invalid || undefined}
                  aria-describedby={invalid ? abilitiesErrorId : undefined}
                />
                <span className="block text-center text-xs text-ink-400 mt-0.5 font-mono">
                  {abilityModifier(Number(draft.abilities[key])) >= 0 ? '+' : ''}
                  {abilityModifier(Number(draft.abilities[key]))}
                </span>
              </label>
            );
          })}
        </div>
        {/* Un seul mot pour les six : chaque case fautive le cite. */}
        {ABILITY_KEYS.some((key) => problems.has(`ability:${key}`)) && (
          <FieldError id={abilitiesErrorId}>{t('monstrecustom.carac.invalide')}</FieldError>
        )}
      </div>

      {/* FP : PX et bonus de maîtrise DÉRIVÉS (chips mono, jamais saisis). */}
      <div>
        <h3 id="mcf-fp" className="section-title">
          {t('monstrecustom.fp')}
        </h3>
        <div className="mt-2 flex flex-wrap items-end gap-3">
          <label className="block w-32">
            <span className="label">{t('monstrecustom.fp.court')}</span>
            <select
              className="input"
              value={String(draft.challengeRating)}
              onChange={(e) => onChange({ ...draft, challengeRating: Number(e.target.value) })}
            >
              {MONSTER_CR_VALUES.map((cr) => (
                <option key={cr} value={cr}>
                  {formatCR(cr)}
                </option>
              ))}
            </select>
          </label>
          <Chip tone="orange" soft title={t('monstrecustom.xp.aide')}>
            {/* Même format et même mot que le bloc de stats (PX / XP) : « fr-FR »
                et « PX » en dur restaient français dans l'interface anglaise. */}
            {xp.toLocaleString(appLocale())} {t('bestiaire.px')}
          </Chip>
          <Chip tone="orange" soft title={t('monstrecustom.bonus.aide')}>
            {t('monstrecustom.bonus.derive', { n: prof })}
          </Chip>
        </div>
      </div>

      {/* --- Vitesse & perception --- */}
      <div>
        <h3 id="mcf-vitesses" className="section-title">
          {t('monstrecustom.vitesses')}
        </h3>
        <div className="mt-2 grid grid-cols-2 sm:grid-cols-3 gap-2">
          {SPEED_MODES.map((mode) => (
            <label key={mode.key} className="block">
              {/* La clé est minuscule : le bloc de stats la lit en inhérent
                  (« vol 18 m »). En tête de champ, elle prend sa capitale. */}
              <span className="label first-letter:uppercase">{t(mode.label)}</span>
              <input
                type="number"
                inputMode="numeric"
                className="input"
                value={draft.speed[mode.key]}
                onChange={(e) =>
                  onChange({ ...draft, speed: { ...draft.speed, [mode.key]: e.target.value } })
                }
                min={0}
                max={150}
                placeholder="0"
              />
            </label>
          ))}
        </div>
        <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="block">
            <span className="label">{t('monstrecustom.sens')}</span>
            <input
              className="input"
              value={draft.senses}
              onChange={(e) => onChange({ ...draft, senses: e.target.value })}
              placeholder={t('monstrecustom.sens.exemple')}
            />
          </label>
          <label className="block">
            <span className="label">{t('monstrecustom.langues')}</span>
            <input
              className="input"
              value={draft.languages}
              onChange={(e) => onChange({ ...draft, languages: e.target.value })}
              placeholder={t('monstrecustom.langues.exemple')}
            />
          </label>
          <label className="block">
            <span className="label">{t('monstrecustom.telepathie')}</span>
            <input
              className="input"
              type="number"
              inputMode="numeric"
              min={1}
              max={300}
              value={draft.telepathy}
              onChange={(e) => onChange({ ...draft, telepathy: e.target.value })}
              placeholder={t('monstrecustom.telepathie.exemple')}
            />
          </label>
        </div>
      </div>

      {/* --- Jets de sauvegarde : maîtrise par caractéristique, bonus dérivé --- */}
      {chipSelect(
        t('bestiaire.jets.de.sauvegarde'),
        ABILITY_KEYS,
        draft.savingThrows,
        (v) =>
          onChange({
            ...draft,
            savingThrows: toggleIn(draft.savingThrows, v) as MonsterAbilityKey[],
          }),
        // La puce porte le bonus que le bloc affichera (« Con +5 ») — miroir
        // EN par monsterSave (« Sag +5 » → « Wis +5 »), la valeur reste FR.
        (k) =>
          monsterSave(
            monsterSavingThrows(
              [k],
              Object.fromEntries(ABILITY_KEYS.map((a) => [a, Number(draft.abilities[a])])),
              draft.challengeRating,
            )[0],
          ),
        t('monstrecustom.sauvegarde.aide', { prof: formatModifier(prof) }),
        'mcf-jets',
      )}

      {/* --- Compétences : cycle ○ → ● (maîtrisé) → ◉ (expert), comme la fiche --- */}
      <ChipGroup
        label={t('bestiaire.competences')}
        hint={t('monstrecustom.competence.aide')}
        id="mcf-competences"
      >
        {DND_SKILLS.map((skill) => {
          const key = skill.label.toLowerCase();
          const expert = draft.skills.some((s) => s.name === key && s.expert);
          const proficient = expert || draft.skills.some((s) => s.name === key);
          const level = expert ? 2 : proficient ? 1 : 0;
          // Bonus affiché sur la puce : modificateur + maîtrise (×2 si expert).
          const ability = MONSTER_SKILL_ABILITY[skill.ability];
          const bonus = abilityModifier(Number(draft.abilities[ability])) + prof * (expert ? 2 : 1);
          // Nom bilingue (« Perspicacité » / « Insight ») — le draft garde la clef FR.
          const skillName = skillInfoLabel(skill);
          return (
            <button
              key={skill.key}
              type="button"
              onClick={() =>
                onChange({
                  ...draft,
                  skills:
                    level === 2
                      ? draft.skills.filter((s) => s.name !== key)
                      : [
                          ...draft.skills.filter((s) => s.name !== key),
                          { name: key, expert: level === 1 },
                        ],
                })
              }
              aria-pressed={proficient}
              aria-label={`${skillName} ${level === 2 ? t('monstrecustom.competence.expert') : level === 1 ? formatModifier(bonus) : t('monstrecustom.competence.non.maitrisee')}`}
              className={`min-h-11 px-3 rounded-full border text-xs font-medium transition-colors ${
                proficient
                  ? 'bg-ink-100 border-ink-300 text-ink-700 font-semibold'
                  : 'bg-parchment-100 border-parchment-300 text-ink-500 hover:bg-parchment-200'
              }`}
            >
              {level === 2 ? '◉ ' : level === 1 ? '● ' : '○ '}
              {skillName}
              {proficient && <span className="ml-1 font-normal">({formatModifier(bonus)})</span>}
            </button>
          );
        })}
      </ChipGroup>

      {/* --- Défenses : affichage seul, jamais appliqué automatiquement.
              Repliées par défaut (divulgation progressive, audit #384) ;
              le résumé fermé dit ce qui est posé. --- */}
      <MonsterDefenses draft={draft} onChange={onChange} />

      {/* --- Traits & actions : listes nom + texte libre --- */}
      <div className="space-y-2">
        <h3 id="mcf-traits" className="section-title">
          {t('monstrecustom.traits')}
        </h3>
        {entryEditor(draft.traits, 'trait')}
      </div>
      <div className="space-y-2">
        <h3 id="mcf-actions" className="section-title">
          {t('monstrecustom.actions')}
        </h3>
        {entryEditor(draft.actions, 'action')}
      </div>
      <div className="space-y-2">
        <h3 id="mcf-legendaires" className="section-title">
          {t('monstrecustom.actions.legendaires')}
        </h3>
        {/* Libellé et case sur UNE ligne : dans 128 px, le libellé se repliait
            en trois lignes au-dessus d'une case. Le mot d'erreur vit sous la
            rangée — `.input` prend toute la largeur de son fourreau. */}
        <div id="mcf-champ-par-tour">
          <div className="flex items-center gap-3">
            <label className="text-sm font-medium text-ink-700 flex-1" htmlFor={perTurnId}>
              {t('monstrecustom.legendaire.par.tour')}
            </label>
            <span className="block w-20 shrink-0">
              <input
                type="number"
                id={perTurnId}
                inputMode="numeric"
                className={`input text-center ${perTurnInvalid ? 'border-orange-400' : ''}`}
                value={draft.legendaryActionsPerTurn}
                onChange={(e) => onChange({ ...draft, legendaryActionsPerTurn: e.target.value })}
                min={1}
                max={10}
                placeholder="3"
                aria-invalid={perTurnInvalid || undefined}
                aria-describedby={perTurnInvalid ? perTurnErrorId : undefined}
              />
            </span>
          </div>
          {perTurnInvalid && (
            <FieldError id={perTurnErrorId}>
              {t('monstrecustom.legendaire.par.tour.invalide')}
            </FieldError>
          )}
        </div>
        {entryEditor(draft.legendaryActions, 'legendaire')}
      </div>
      <div className="space-y-2">
        <h3 id="mcf-antre" className="section-title">
          {t('monstrecustom.actions.antre')}
        </h3>
        {entryEditor(draft.lairActions, 'antre')}
      </div>
    </div>
  );
}
