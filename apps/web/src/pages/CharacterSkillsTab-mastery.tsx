// déplacement pur depuis CharacterSkillsTab.tsx (ratchet R1)
import {
  classArmorProficiencies,
  classWeaponProficiencies,
  type Character,
  effectiveArmorProficiencies,
  effectiveWeaponProficiencies,
  FIGHTING_STYLE_CLASSES,
  FIGHTING_STYLE_LABELS_FR,
  type FightingStyle,
  type PatchCharacterPayload,
} from '@table-sync/shared';
import type { TFunction } from 'i18next';
import { Glyph } from '../components/Glyph';
import { useTranslation } from 'react-i18next';
import { Panel } from '../components/ui';
import { classNameLabel, fightingStyleLabel, mundaneWeaponLabel } from '../i18n/labels';

/** Weapon mastery: read mode lists what is mastered (chips + fighting style);
 *  edit mode shows the simple/martial toggles and the fighting style select. */
export function WeaponMasteryCard({
  character,
  editMode,
  patch,
}: {
  character: Character;
  editMode: boolean;
  patch: (payload: PatchCharacterPayload) => Promise<void>;
}) {
  const { t } = useTranslation();
  const effective = effectiveWeaponProficiencies(character);
  const isCustom = character.weaponProficiencies != null;
  const classDefault = classWeaponProficiencies(character.characterClass);
  const hasFightingStyle = (FIGHTING_STYLE_CLASSES as readonly string[]).includes(
    character.characterClass ?? '',
  );
  const styleLabel = character.fightingStyle ? fightingStyleLabel(character.fightingStyle) : null;

  const toggle = (token: 'simple' | 'martial') => {
    // Materialize the effective list (class defaults when untouched), then flip
    const tokens: string[] = [];
    if (token === 'simple' ? !effective.simple : effective.simple) tokens.push('simple');
    if (token === 'martial' ? !effective.martial : effective.martial) tokens.push('martial');
    tokens.push(...effective.specific);
    patch({ weaponProficiencies: tokens });
  };

  const specificFr = effective.specific.map((nameEn) => mundaneWeaponLabel(nameEn));

  const mastered = [
    effective.simple && t('skills.armes.simples'),
    effective.martial && t('skills.armes.de.guerre'),
    ...specificFr,
  ].filter(Boolean) as string[];

  const chip = (active: boolean) =>
    `flex-1 flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg border text-sm font-medium transition-colors ${
      active
        ? 'bg-blood-600 text-white border-blood-700'
        : 'bg-parchment-50 text-ink-600 border-parchment-200 hover:border-blood-400'
    }`;

  return (
    <Panel tuto="skills-maitrises">
      <div className="flex items-center justify-between">
        <h2 className="section-title">{t('skills.maitrise.d.armes')}</h2>
        {editMode && isCustom && (
          <button
            type="button"
            onClick={() => patch({ weaponProficiencies: null })}
            className="text-xs text-blood-500 hover:underline"
            title={t('skills.revenir.aux.maitrises.par.defaut.de')}
          >
            {t('skills.selon.la.classe')}
          </button>
        )}
      </div>
      {editMode ? (
        <>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => toggle('simple')}
              className={chip(effective.simple)}
              aria-pressed={effective.simple}
            >
              <span aria-hidden="true">
                <Glyph name="combat" />
              </span>
              {t('skills.armes.simples')}
            </button>
            <button
              type="button"
              onClick={() => toggle('martial')}
              className={chip(effective.martial)}
              aria-pressed={effective.martial}
            >
              <Glyph name="combat" />
              {t('skills.armes.de.guerre')}
            </button>
          </div>
          {specificFr.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs text-ink-400">{t('skills.specifiques')}</span>
              {specificFr.map((fr) => (
                <span
                  key={fr}
                  className="px-2 py-0.5 rounded-full bg-parchment-100 border border-parchment-300 text-xs font-medium text-ink-700"
                >
                  {fr}
                </span>
              ))}
            </div>
          )}
          {hasFightingStyle && (
            <label className="flex items-center justify-between gap-3">
              <span className="text-sm font-medium text-ink-700">
                {t('skills.style.de.combat')}
              </span>
              <select
                className="input py-1.5 text-sm w-auto max-w-[60%]"
                value={character.fightingStyle ?? ''}
                onChange={(e) =>
                  patch({
                    fightingStyle: e.target.value === '' ? null : (e.target.value as FightingStyle),
                  })
                }
                aria-label={t('skills.style.de.combat')}
              >
                <option value="">—</option>
                {Object.entries(FIGHTING_STYLE_LABELS_FR).map(([value]) => (
                  <option key={value} value={value}>
                    {fightingStyleLabel(value as FightingStyle)}
                  </option>
                ))}
              </select>
            </label>
          )}
        </>
      ) : (
        <>
          {mastered.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {mastered.map((fr) => (
                <span
                  key={fr}
                  className="px-3 py-1.5 rounded-full border text-sm text-ink-700 bg-blood-50 border-blood-300"
                >
                  <span className="text-blood-500 text-xs mr-1">●</span>
                  {fr}
                </span>
              ))}
            </div>
          ) : (
            <p className="text-sm text-ink-500">
              {t('skills.aucune.maitrise.d.arme.modifier.pour')}
            </p>
          )}
          {styleLabel && (
            <p className="text-sm text-ink-700">
              {t('skills.style.de.combat')}
              <strong>{styleLabel}</strong>
            </p>
          )}
        </>
      )}
      {(isCustom || character.characterClass) && (
        <p className="text-xs text-ink-400">
          {isCustom
            ? t('skills.maitrises.personnalisees')
            : t('skills.selon.la.classe.liste', {
                classLabel: classNameLabel(character.characterClass!),
                liste:
                  [
                    classDefault.simple && t('skills.footer.armes.simples'),
                    classDefault.martial && t('skills.footer.armes.de.guerre'),
                    classDefault.specific.length > 0 &&
                      t('skills.footer.n.armes.specific.n', {
                        count: classDefault.specific.length,
                      }),
                  ]
                    .filter(Boolean)
                    .join(' + ') || t('skills.footer.aucune.maitrise'),
              })}
        </p>
      )}
    </Panel>
  );
}

/** Armor mastery: read mode lists trained armor families + shields (chips);
 *  edit mode toggles light/medium/heavy/shields. null = class default (SRD). */
const ARMOR_TOKEN_KEYS: Record<'light' | 'medium' | 'heavy' | 'shields', string> = {
  light: 'skills.armures.legeres',
  medium: 'skills.armures.intermediaires',
  heavy: 'skills.armures.lourdes',
  shields: 'skills.boucliers',
};

function armorTokenLabel(t: TFunction, token: 'light' | 'medium' | 'heavy' | 'shields'): string {
  return t(ARMOR_TOKEN_KEYS[token]);
}

export function ArmorMasteryCard({
  character,
  editMode,
  patch,
}: {
  character: Character;
  editMode: boolean;
  patch: (payload: PatchCharacterPayload) => Promise<void>;
}) {
  const { t } = useTranslation();
  const effective = effectiveArmorProficiencies(character);
  const isCustom = character.armorProficiencies != null;
  const classDefault = classArmorProficiencies(character.characterClass);
  const tokens = ['light', 'medium', 'heavy', 'shields'] as const;

  const toggle = (token: (typeof tokens)[number]) => {
    // Materialize the effective list (class defaults when untouched), then flip
    patch({
      armorProficiencies: tokens.filter((t) => (t === token ? !effective[t] : effective[t])),
    });
  };

  const trained = tokens.filter((tk) => effective[tk]).map((tk) => armorTokenLabel(t, tk));

  const chip = (active: boolean) =>
    `flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg border text-sm font-medium transition-colors ${
      active
        ? 'bg-blood-600 text-white border-blood-700'
        : 'bg-parchment-50 text-ink-600 border-parchment-200 hover:border-blood-400'
    }`;

  return (
    <Panel>
      <div className="flex items-center justify-between">
        <h2 className="section-title">{t('skills.maitrise.d.armures')}</h2>
        {editMode && isCustom && (
          <button
            type="button"
            onClick={() => patch({ armorProficiencies: null })}
            className="text-xs text-blood-500 hover:underline"
            title={t('skills.revenir.aux.maitrises.par.defaut.de')}
          >
            {t('skills.selon.la.classe')}
          </button>
        )}
      </div>
      {editMode ? (
        <div className="grid grid-cols-2 gap-2">
          {tokens.map((token) => (
            <button
              type="button"
              key={token}
              onClick={() => toggle(token)}
              className={chip(effective[token])}
              aria-pressed={effective[token]}
            >
              <span aria-hidden="true">
                {token === 'light' ? (
                  <Glyph name="feather" />
                ) : token === 'medium' ? (
                  <Glyph name="armor" />
                ) : token === 'heavy' ? (
                  <Glyph name="anchor" />
                ) : (
                  <Glyph name="shield" />
                )}
              </span>{' '}
              {armorTokenLabel(t, token)}
            </button>
          ))}
        </div>
      ) : trained.length > 0 ? (
        <div className="flex flex-wrap gap-1.5">
          {trained.map((fr) => (
            <span
              key={fr}
              className="px-3 py-1.5 rounded-full border text-sm text-ink-700 bg-blood-50 border-blood-300"
            >
              <span className="text-blood-500 text-xs mr-1">●</span>
              {fr}
            </span>
          ))}
        </div>
      ) : (
        <p className="text-sm text-ink-500">{t('skills.aucune.maitrise.d.armure.modifier.pour')}</p>
      )}
      {(isCustom || character.characterClass) && (
        <p className="text-xs text-ink-400">
          {isCustom
            ? t('skills.maitrises.personnalisees')
            : t('skills.selon.la.classe.liste', {
                classLabel: classNameLabel(character.characterClass!),
                liste:
                  [
                    classDefault.light && t('skills.footer.armures.legeres'),
                    classDefault.medium && t('skills.footer.armures.intermediaires'),
                    classDefault.heavy && t('skills.footer.armures.lourdes'),
                    classDefault.shields && t('skills.footer.boucliers'),
                  ]
                    .filter(Boolean)
                    .join(' + ') || t('skills.footer.aucune.maitrise'),
              })}
        </p>
      )}
    </Panel>
  );
}
