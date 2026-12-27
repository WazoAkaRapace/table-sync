// déplacement pur depuis CharacterCreatePage.tsx (ratchet 700) — le panneau
// ✒ Récapitulatif ; JSX inchangé, les valeurs dérivées restent calculées dans
// la page et descendent en props.
import type { AbilityKey, ArmorClassResult, ClassInfo, SkillKey } from '@table-sync/shared';
import {
  abilityModifier,
  DND_ABILITIES,
  DND_SKILLS,
  formatModifier,
  raceSpeedMeters,
} from '@table-sync/shared';
import type { TFunction } from 'i18next';
import {
  abilityShort,
  backgroundInfo,
  classNameLabel,
  languageLabel,
  raceInfo,
  skillInfoLabel,
} from '../i18n/labels';
import { weaponSummary } from './CharacterCreatePage-lib';
import { DotLeader, StatTile } from './CharacterCreatePage-parts';

/** ✒ — Récapitulatif : l'entrée prête à s'encrer (JSX inchangé). */
export function RecapStep({
  t,
  level,
  hitDie,
  maxHp,
  scores,
  acr,
  effectiveClass,
  effectiveRace,
  effectiveBackground,
  cls,
  profBonus,
  skills,
  langs,
  createError,
}: {
  t: TFunction;
  level: number;
  hitDie: number;
  maxHp: number;
  scores: Record<AbilityKey, number>;
  acr: ArmorClassResult;
  effectiveClass: string;
  effectiveRace: string | null;
  effectiveBackground: string | null;
  cls: ClassInfo | null;
  profBonus: number;
  skills: SkillKey[];
  langs: string[];
  createError: string;
}) {
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 gap-2">
        <StatTile
          label={t('create.pv.max')}
          value={String(maxHp)}
          note={
            level > 1
              ? t('create.pv.note.multi', { level, hitDie })
              : t('create.pv.note.one', {
                  hitDie,
                  mod: formatModifier(abilityModifier(scores.constitution)),
                })
          }
        />
        <StatTile label={t('create.ca')} value={String(acr.ac)} note={acr.source} />
        <StatTile
          label={t('create.vitesse')}
          value={`${raceSpeedMeters(effectiveRace) ?? 9} m`}
          note={
            raceSpeedMeters(effectiveRace) !== null
              ? t('create.vitesse.espece')
              : t('create.vitesse.note')
          }
        />
      </div>

      <div className="card space-y-2 p-4 sm:p-5">
        <div className="flex items-center">
          <span className="text-sm font-medium text-ink-700">{t('create.classe')}</span>
          <DotLeader />
          <span className="text-sm text-ink-800">
            {effectiveClass
              ? `${classNameLabel(effectiveClass)} ${level}`
              : t('create.sans.classe')}
          </span>
        </div>
        <div className="flex items-center">
          <span className="text-sm font-medium text-ink-700">{t('create.espece')}</span>
          <DotLeader />
          <span className="text-sm text-ink-800">
            {effectiveRace ? raceInfo(effectiveRace).name : '—'}
          </span>
        </div>
        <div className="flex items-center">
          <span className="text-sm font-medium text-ink-700">{t('create.step.historique')}</span>
          <DotLeader />
          <span className="text-sm text-ink-800">
            {effectiveBackground ? backgroundInfo(effectiveBackground).name : '—'}
          </span>
        </div>
        <div className="flex items-center">
          <span className="text-sm font-medium text-ink-700">{t('create.sauvegardes')}</span>
          <DotLeader />
          <span className="flex flex-wrap justify-end gap-1.5">
            {DND_ABILITIES.map((abi) => {
              const prof = cls?.savingThrows.includes(abi.key) ?? false;
              const total = abilityModifier(scores[abi.key]) + (prof ? profBonus : 0);
              return (
                <span
                  key={abi.key}
                  className={`rounded-md border px-1.5 py-0.5 text-xs tabular-nums ${
                    prof
                      ? 'border-blood-300 bg-blood-50 text-ink-700'
                      : 'border-parchment-200 bg-parchment-50 text-ink-400'
                  }`}
                >
                  {prof && <span className="mr-0.5 text-[10px] text-blood-500">●</span>}
                  {abilityShort(abi.key)} {formatModifier(total)}
                </span>
              );
            })}
          </span>
        </div>
        <div className="flex items-center">
          <span className="text-sm font-medium text-ink-700">{t('create.armes')}</span>
          <DotLeader />
          <span className="text-right text-sm text-ink-800">
            {weaponSummary(t, effectiveClass || null)}
          </span>
        </div>
        {skills.length > 0 && (
          <div className="flex items-center">
            <span className="shrink-0 text-sm font-medium text-ink-700">
              {t('create.competences')}
            </span>
            <DotLeader />
            <span className="flex flex-wrap justify-end gap-1.5">
              {skills.map((key) => (
                <span
                  key={key}
                  className="rounded-md border border-parchment-200 bg-parchment-50 px-1.5 py-0.5 text-xs text-ink-700"
                >
                  {skillInfoLabel(DND_SKILLS.find((s) => s.key === key) ?? { key, label: key })}
                </span>
              ))}
            </span>
          </div>
        )}
        <div className="flex items-center">
          <span className="shrink-0 text-sm font-medium text-ink-700">{t('create.langues')}</span>
          <DotLeader />
          <span className="flex flex-wrap justify-end gap-1.5">
            {langs.length === 0 ? (
              <span className="text-sm text-ink-400">{t('create.aucune')}</span>
            ) : (
              langs.map((lang) => (
                <span
                  key={lang}
                  className="rounded-md border border-parchment-200 bg-parchment-50 px-1.5 py-0.5 text-xs text-ink-700"
                >
                  {languageLabel(lang)}
                </span>
              ))
            )}
          </span>
        </div>
      </div>

      <p className="text-center text-xs text-ink-400">{t('create.l.equipement.et.les.sorts.t')}</p>
      {createError && (
        <p role="alert" className="text-center text-sm text-red-700">
          {createError}
        </p>
      )}
    </div>
  );
}
