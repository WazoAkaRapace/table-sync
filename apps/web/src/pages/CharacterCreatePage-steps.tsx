// déplacement pur depuis CharacterCreatePage.tsx (ratchet 700) — panneaux des
// six entrées du registre ; JSX inchangé, l'état et les handlers restent dans
// la page qui les descend en props.
import type { AbilityKey, ClassSkillChoice, SkillKey } from '@table-sync/shared';
import {
  abilityModifier,
  DND_ABILITIES,
  DND_BACKGROUNDS,
  DND_CLASSES,
  DND_LANGUAGES,
  DND_RACES,
  DND_SKILLS,
  formatModifier,
} from '@table-sync/shared';
import type { TFunction } from 'i18next';
import type { FormEvent } from 'react';
import { Glyph } from '../components/Glyph';
import { NumberField } from '../components/ui';
import {
  abilityLabel,
  abilityShort,
  backgroundInfo,
  classInfo,
  languageLabel,
  raceInfo,
  skillInfoLabel,
} from '../i18n/labels';
import { CUSTOM, classSummary } from './CharacterCreatePage-lib';
import { OptionRow } from './CharacterCreatePage-parts';

/** I — Identité : l'entrée du nom, du niveau et du secret (JSX inchangé). */
export function IdentityStep({
  t,
  name,
  setName,
  level,
  setLevel,
  secret,
  setSecret,
}: {
  t: TFunction;
  name: string;
  setName: (v: string) => void;
  level: number;
  setLevel: (v: number) => void;
  secret: boolean;
  setSecret: (v: boolean) => void;
}) {
  return (
    <div className="card space-y-4 p-4 sm:p-5">
      <div>
        <label className="label" htmlFor="create-name">
          {t('create.nom')}
        </label>
        <input
          id="create-name"
          className="input"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={t('create.ex.nom')}
          maxLength={60}
          autoComplete="off"
        />
      </div>
      <div className="max-w-40">
        <label className="label" htmlFor="create-level">
          {t('create.niveau')}
        </label>
        <NumberField
          id="create-level"
          className="input"
          value={level}
          min={1}
          max={20}
          onChange={setLevel}
        />
      </div>
      <label
        htmlFor="create-hidden"
        className="flex items-start gap-2.5 rounded-xl border border-parchment-200 p-3 cursor-pointer select-none"
      >
        <input
          id="create-hidden"
          type="checkbox"
          className="mt-0.5 h-4 w-4 accent-blood-600"
          checked={secret}
          onChange={(e) => setSecret(e.target.checked)}
        />
        <span className="text-sm font-medium text-ink-700">
          {t('create.personnage.secret')}
          <span className="mt-0.5 block text-xs font-normal text-ink-400">
            {t('create.prepare.le.a.l.abri.des')}
          </span>
        </span>
      </label>
    </div>
  );
}

/** II — Classe : le catalogue et la classe maison (JSX inchangé). */
export function ClassStep({
  t,
  classChoice,
  setClassChoice,
  customClass,
  setCustomClass,
  setSkills,
}: {
  t: TFunction;
  classChoice: string;
  setClassChoice: (v: string) => void;
  customClass: string;
  setCustomClass: (v: string) => void;
  setSkills: (v: SkillKey[]) => void;
}) {
  return (
    <div className="space-y-2">
      {DND_CLASSES.map((c) => (
        <OptionRow
          key={c.name}
          selected={classChoice === c.name}
          title={classInfo(c.name).name}
          meta={classInfo(c.name).description}
          sub={classSummary(t, c)}
          onChoose={() => {
            setClassChoice(c.name);
            setSkills([]); // lists differ per class
          }}
        />
      ))}
      <OptionRow
        selected={classChoice === CUSTOM}
        title={t('create.autre')}
        meta={t('create.classe.maison.meta')}
        onChoose={() => setClassChoice(CUSTOM)}
      />
      {classChoice === CUSTOM && (
        <div className="pl-6">
          <label htmlFor="create-custom-class" className="label">
            {t('create.classe')}
          </label>
          <input
            id="create-custom-class"
            className="input"
            value={customClass}
            onChange={(e) => setCustomClass(e.target.value)}
            placeholder={t('create.ma.classe.maison')}
            maxLength={40}
          />
        </div>
      )}
    </div>
  );
}

/** III — Espèce : le catalogue, les sous-espèces et l'espèce maison. */
export function SpeciesStep({
  t,
  raceChoice,
  setRaceChoice,
  subraceChoice,
  setSubraceChoice,
  customRace,
  setCustomRace,
}: {
  t: TFunction;
  raceChoice: string | null;
  setRaceChoice: (v: string) => void;
  subraceChoice: string | null;
  setSubraceChoice: (v: string | null) => void;
  customRace: string;
  setCustomRace: (v: string) => void;
}) {
  return (
    <div className="space-y-2">
      {DND_RACES.map((r) => (
        <div key={r.name} className="space-y-2">
          <OptionRow
            selected={raceChoice === r.name}
            title={raceInfo(r.name).name}
            meta={raceInfo(r.name).description ?? r.description}
            onChoose={() => {
              setRaceChoice(r.name);
              setSubraceChoice(null);
            }}
          />
          {raceChoice === r.name &&
            r.subraces.map((sub) => (
              <OptionRow
                key={sub.name}
                indent
                selected={subraceChoice === sub.name}
                title={raceInfo(sub.name).name}
                meta={raceInfo(sub.name).description ?? sub.description}
                onChoose={() => setSubraceChoice(sub.name)}
              />
            ))}
        </div>
      ))}
      <OptionRow
        selected={raceChoice === CUSTOM}
        title={t('create.autre')}
        meta={t('create.espece.maison.meta')}
        onChoose={() => setRaceChoice(CUSTOM)}
      />
      {raceChoice === CUSTOM && (
        <div className="pl-6">
          <label htmlFor="create-custom-race" className="label">
            {t('create.espece')}
          </label>
          <input
            id="create-custom-race"
            className="input"
            value={customRace}
            onChange={(e) => setCustomRace(e.target.value)}
            placeholder={t('create.mon.espece.maison')}
            maxLength={40}
          />
        </div>
      )}
      <p className="pt-1 text-xs text-ink-400">{t('create.les.traits.cites.sont.un.rappel')}</p>
    </div>
  );
}

/** IV — Historique : le catalogue et l'historique maison (JSX inchangé). */
export function BackgroundStep({
  t,
  bgChoice,
  setBgChoice,
  customBackground,
  setCustomBackground,
}: {
  t: TFunction;
  bgChoice: string | null;
  setBgChoice: (v: string) => void;
  customBackground: string;
  setCustomBackground: (v: string) => void;
}) {
  return (
    <div className="space-y-2">
      {DND_BACKGROUNDS.map((b) => (
        <OptionRow
          key={b.name}
          selected={bgChoice === b.name}
          title={backgroundInfo(b.name).name}
          meta={backgroundInfo(b.name).description}
          onChoose={() => setBgChoice(b.name)}
        />
      ))}
      <OptionRow
        selected={bgChoice === CUSTOM}
        title={t('create.autre')}
        meta={t('create.historique.maison.meta')}
        onChoose={() => setBgChoice(CUSTOM)}
      />
      {bgChoice === CUSTOM && (
        <div className="pl-6">
          <label htmlFor="create-custom-background" className="label">
            {t('create.step.historique')}
          </label>
          <input
            id="create-custom-background"
            className="input"
            value={customBackground}
            onChange={(e) => setCustomBackground(e.target.value)}
            placeholder={t('create.mon.historique.maison')}
            maxLength={40}
          />
        </div>
      )}
      <p className="pt-1 text-xs text-ink-400">
        {t('create.l.historique.offre.aussi.deux.competences')}
      </p>
    </div>
  );
}

/** V — Caractéristiques : tableau standard ou saisie libre (JSX inchangé). */
export function AbilitiesStep({
  t,
  freeMode,
  setFreeMode,
  freeScores,
  setFreeScores,
  pool,
  pickedValue,
  setPickedValue,
  assigned,
  assignTo,
  resetScores,
  abilitiesComplete,
}: {
  t: TFunction;
  freeMode: boolean;
  setFreeMode: (v: boolean) => void;
  freeScores: Record<AbilityKey, number>;
  setFreeScores: (v: Record<AbilityKey, number>) => void;
  pool: number[];
  pickedValue: number | null;
  setPickedValue: (v: number | null) => void;
  assigned: Partial<Record<AbilityKey, number>>;
  assignTo: (ability: AbilityKey) => void;
  resetScores: () => void;
  abilitiesComplete: boolean;
}) {
  return (
    <div className="space-y-4">
      <div className="flex rounded-xl border border-parchment-200 bg-parchment-50 p-1">
        {[
          { id: false, label: t('create.tableau.standard') },
          { id: true, label: t('create.saisie.libre') },
        ].map((mode) => (
          <button
            type="button"
            key={String(mode.id)}
            aria-pressed={freeMode === mode.id}
            onClick={() => setFreeMode(mode.id)}
            className={`flex-1 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
              freeMode === mode.id
                ? 'bg-blood-600 text-white'
                : 'text-ink-600 hover:bg-parchment-100'
            }`}
          >
            {mode.label}
          </button>
        ))}
      </div>

      {freeMode ? (
        <div className="card grid grid-cols-2 gap-3 p-4 sm:p-5">
          {DND_ABILITIES.map((abi) => (
            <div key={abi.key}>
              <label className="label" htmlFor={`create-score-${abi.key}`}>
                {abilityLabel(abi.key)}
              </label>
              <NumberField
                id={`create-score-${abi.key}`}
                className="input"
                min={1}
                max={30}
                value={freeScores[abi.key]}
                onChange={(n) => setFreeScores({ ...freeScores, [abi.key]: n })}
              />
            </div>
          ))}
          <p className="col-span-2 text-xs text-ink-400">
            {t('create.pose.les.valeurs.annoncees.a.ta')}
          </p>
        </div>
      ) : (
        <div className="card space-y-4 p-4 sm:p-5">
          <div>
            <p className="label">{t('create.tableau.standard.a.repartir')}</p>
            <div className="flex flex-wrap gap-2">
              {pool.length === 0 && (
                <span className="text-sm text-ink-400 inline-flex items-center gap-1">
                  {t('create.tout.est.pose')} <Glyph name="check" />
                </span>
              )}
              {pool.map((v) => (
                <button
                  type="button"
                  key={v}
                  onClick={() => setPickedValue(v)}
                  aria-pressed={pickedValue === v}
                  className={`min-h-[2.75rem] rounded-full border px-4 py-1.5 font-bold tabular-nums transition-colors ${
                    pickedValue === v
                      ? 'border-blood-500 bg-blood-600 text-white'
                      : 'border-parchment-300 bg-parchment-50 text-ink-700 hover:border-blood-400'
                  }`}
                >
                  {v}
                </button>
              ))}
            </div>
            <p className="mt-2 text-xs text-ink-400">
              {t('create.touche.une.valeur.puis.la.caracteristique')}
            </p>
          </div>
          <div className="space-y-1.5">
            {DND_ABILITIES.map((abi) => {
              const value = assigned[abi.key];
              return (
                <button
                  type="button"
                  key={abi.key}
                  onClick={() => assignTo(abi.key)}
                  disabled={pickedValue == null}
                  aria-label={`${abilityLabel(abi.key)} (${abilityShort(abi.key)}) — ${
                    value != null
                      ? `${value}, ${formatModifier(abilityModifier(value))}`
                      : t('create.poser.ici')
                  }`}
                  className={`flex w-full items-center gap-3 rounded-xl border px-3.5 py-2.5 text-left transition-colors disabled:opacity-60 ${
                    value != null
                      ? 'border-blood-300 bg-blood-50'
                      : 'border-dashed border-parchment-300 bg-parchment-50 hover:border-blood-400'
                  }`}
                >
                  <span className="min-w-0 flex-1 text-sm font-medium text-ink-800">
                    {abilityLabel(abi.key)}
                    <span className="ml-1.5 text-xs font-normal text-ink-400">
                      {abilityShort(abi.key)}
                    </span>
                  </span>
                  {value != null ? (
                    <>
                      <span className="font-display text-lg font-bold tabular-nums text-ink-900">
                        {value}
                      </span>
                      <span className="w-8 text-right text-sm tabular-nums text-ink-500">
                        {formatModifier(abilityModifier(value))}
                      </span>
                    </>
                  ) : (
                    <span className="text-sm text-ink-300">{t('create.poser.ici.tirets')}</span>
                  )}
                </button>
              );
            })}
          </div>
          <div className="flex justify-end">
            <button type="button" className="btn-ghost text-sm text-ink-500" onClick={resetScores}>
              {t('create.reinitialiser')}
            </button>
          </div>
          {!abilitiesComplete && (
            <p className="text-xs text-ink-400">{t('create.pose.les.6.scores.pour.continuer')}</p>
          )}
        </div>
      )}
    </div>
  );
}

/** VI — Maîtrises : compétences de classe et langues (JSX inchangé). */
export function SkillsStep({
  t,
  skillChoice,
  skills,
  toggleSkill,
  langs,
  toggleLang,
  customLangs,
  addCustomLang,
  newLang,
  setNewLang,
}: {
  t: TFunction;
  skillChoice: ClassSkillChoice;
  skills: SkillKey[];
  toggleSkill: (key: SkillKey) => void;
  langs: string[];
  toggleLang: (lang: string) => void;
  customLangs: string[];
  addCustomLang: (e: FormEvent) => void;
  newLang: string;
  setNewLang: (v: string) => void;
}) {
  return (
    <div className="space-y-4">
      <div className="card space-y-3 p-4 sm:p-5">
        <h3 className="section-title text-base">
          {t('create.competences.n.au.choix', { count: skillChoice.count })}
          <span className="ml-2 font-body text-sm font-normal tabular-nums text-ink-400">
            {skills.length}/{skillChoice.count}
          </span>
        </h3>
        <p className="text-xs text-ink-400">
          {skillChoice.anySkill
            ? t('create.cette.classe.choisit.librement')
            : t('create.parmi.la.liste.de.la.classe')}
        </p>
        <div className="flex flex-wrap gap-1.5">
          {(skillChoice.anySkill ? DND_SKILLS.map((s) => s.key) : skillChoice.skills).map((key) => {
            const label = skillInfoLabel(
              DND_SKILLS.find((s) => s.key === key) ?? { key, label: key },
            );
            const on = skills.includes(key);
            const full = skills.length >= skillChoice.count;
            return (
              <button
                type="button"
                key={key}
                onClick={() => toggleSkill(key)}
                aria-pressed={on}
                aria-disabled={!on && full}
                className={`min-h-[2.5rem] rounded-full border px-3 py-1.5 text-sm transition-colors ${
                  on
                    ? 'border-blood-300 bg-blood-50 text-ink-700'
                    : full
                      ? 'border-parchment-200 bg-parchment-100 text-ink-300'
                      : 'border-parchment-200 bg-parchment-50 text-ink-500 hover:border-blood-400'
                }`}
              >
                {on && <span className="mr-1 text-xs text-blood-500">●</span>}
                {label}
              </button>
            );
          })}
        </div>
        {skills.length >= skillChoice.count && (
          <p className="text-xs text-ink-400">
            {t('create.plafond.atteint.touche.une.competence.pour')}
          </p>
        )}
      </div>

      <div className="card space-y-3 p-4 sm:p-5">
        <h3 className="section-title text-base">{t('create.langues')}</h3>
        <p className="text-xs text-ink-400">{t('create.ajoute.celles.que.t.offrent.ton')}</p>
        <div className="flex flex-wrap gap-1.5">
          {[...DND_LANGUAGES, ...customLangs].map((lang) => {
            const on = langs.includes(lang);
            return (
              <button
                type="button"
                key={lang}
                onClick={() => toggleLang(lang)}
                aria-pressed={on}
                className={`min-h-[2.5rem] rounded-full border px-3 py-1.5 text-sm transition-colors ${
                  on
                    ? 'border-blood-300 bg-blood-50 text-ink-700'
                    : 'border-parchment-200 bg-parchment-50 text-ink-500 hover:border-blood-400'
                }`}
              >
                {on && <span className="mr-1 text-xs text-blood-500">●</span>}
                {languageLabel(lang)}
              </button>
            );
          })}
        </div>
        <form onSubmit={addCustomLang} className="flex gap-2">
          <label htmlFor="create-new-language" className="sr-only">
            {t('create.nouvelle.langue')}
          </label>
          <input
            id="create-new-language"
            value={newLang}
            onChange={(e) => setNewLang(e.target.value)}
            placeholder={t('create.autre.langue')}
            maxLength={40}
            className="flex-1 rounded-lg border border-parchment-200 bg-parchment-50 px-3 py-2 text-sm text-ink-700 placeholder:text-ink-400"
          />
          <button
            type="submit"
            className="rounded-lg border border-parchment-200 bg-parchment-100 px-3 py-2 text-sm font-medium text-ink-600 hover:border-parchment-300"
          >
            {t('create.ajouter')}
          </button>
        </form>
      </div>
    </div>
  );
}
