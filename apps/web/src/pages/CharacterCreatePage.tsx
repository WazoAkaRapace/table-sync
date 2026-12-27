/*
 * LE REGISTRE — direction contract (création de personnage)
 * THESIS: Creating a character is signing the party's register — six entries,
 * one decision per screen, inked numerals rising — refusing the generic
 * dots-and-Next wizard.
 * OWN-WORLD: PartyPage's table-of-contents grammar — Cinzel roman numerals,
 * dot-leader rules, register-rise arrival, blood-inked selection rows.
 * STORY: A player answers the register's entries one thumb at a time, watches
 * the récap ink the derived numbers live (PV, CA, saves), and walks through
 * the blood door into their new sheet.
 * FIRST VIEWPORT: volume title over the double head rule, numeral strip I–VI
 * with entry I (Identité) as the focused decision, Continuer pinned low.
 * FORM: stepped register, one decision per screen, mobile-first, light-only.
 * FINISH: unreviewed and undocumented is unfinished; this build ends with the
 * finish review, the verdict, and DESIGN.md
 */

import type { AbilityKey, CreateCharacterPayload, SkillKey } from '@table-sync/shared';
import {
  abilityModifier,
  averageMaxHp,
  classSkillChoices,
  computeAC,
  DND_ABILITIES,
  findClass,
  proficiencyBonus,
  STANDARD_ARRAY,
} from '@table-sync/shared';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams } from 'react-router-dom';
import api from '../api';
import { RegisterHead } from '../components/ui';
import { Glyph } from '../components/Glyph';
import { CUSTOM, DEFAULT_SCORES, RECAP, STEPS } from './CharacterCreatePage-lib';
import { StepHeader } from './CharacterCreatePage-parts';
import { RecapStep } from './CharacterCreatePage-recap';
import {
  AbilitiesStep,
  BackgroundStep,
  ClassStep,
  IdentityStep,
  SkillsStep,
  SpeciesStep,
} from './CharacterCreatePage-steps';

export default function CharacterCreatePage() {
  const { t } = useTranslation();
  const { partyId } = useParams();
  const navigate = useNavigate();

  const [step, setStep] = useState(0);
  // I — Identité
  const [name, setName] = useState('');
  const [level, setLevel] = useState(1);
  const [secret, setSecret] = useState(false);
  // II — Classe
  const [classChoice, setClassChoice] = useState('Guerrier');
  const [customClass, setCustomClass] = useState('');
  // III — Espèce
  const [raceChoice, setRaceChoice] = useState<string | null>(null); // species name
  const [subraceChoice, setSubraceChoice] = useState<string | null>(null); // subrace name
  const [customRace, setCustomRace] = useState('');
  // IV — Historique
  const [bgChoice, setBgChoice] = useState<string | null>(null);
  const [customBackground, setCustomBackground] = useState('');
  // V — Caractéristiques
  const [freeMode, setFreeMode] = useState(false);
  const [assigned, setAssigned] = useState<Partial<Record<AbilityKey, number>>>({});
  const [pickedValue, setPickedValue] = useState<number | null>(STANDARD_ARRAY[0]);
  const [freeScores, setFreeScores] = useState<Record<AbilityKey, number>>(DEFAULT_SCORES);
  // VI — Maîtrises
  const [skills, setSkills] = useState<SkillKey[]>([]);
  const [langs, setLangs] = useState<string[]>(['Commun']);
  const [customLangs, setCustomLangs] = useState<string[]>([]);
  const [newLang, setNewLang] = useState('');
  // Signing
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState('');

  /** Move to an entry — each entry opens at the top of its screen. */
  function goTo(next: number) {
    setStep(next);
    setCreateError('');
    window.scrollTo(0, 0);
  }

  const effectiveClass =
    classChoice === CUSTOM ? customClass.trim() : classChoice === '' ? '' : classChoice;
  const effectiveRace =
    (raceChoice === CUSTOM
      ? customRace.trim()
      : raceChoice === null
        ? ''
        : (subraceChoice ?? raceChoice)) || null;
  const effectiveBackground = (bgChoice === CUSTOM ? customBackground.trim() : bgChoice) || null;

  const cls = useMemo(() => findClass(effectiveClass), [effectiveClass]);
  const skillChoice = useMemo(() => classSkillChoices(effectiveClass), [effectiveClass]);

  const scores = useMemo<Record<AbilityKey, number>>(() => {
    if (freeMode) return freeScores;
    const next = { ...DEFAULT_SCORES };
    for (const [key, value] of Object.entries(assigned)) {
      if (value != null) next[key as AbilityKey] = value;
    }
    return next;
  }, [freeMode, freeScores, assigned]);

  const abilitiesComplete = freeMode || DND_ABILITIES.every((a) => assigned[a.key] != null);
  const pool = STANDARD_ARRAY.filter((v) => !Object.values(assigned).includes(v));

  const hitDie = cls?.hitDie ?? 8;
  const maxHp = averageMaxHp(level, hitDie, scores.constitution);
  const acr = computeAC([], abilityModifier(scores.dexterity), false, {
    constitution: scores.constitution,
    wisdom: scores.wisdom,
    characterClass: effectiveClass || null,
  });
  const profBonus = proficiencyBonus(level);

  function assignTo(ability: AbilityKey) {
    if (pickedValue == null) return;
    const next = { ...assigned, [ability]: pickedValue };
    setAssigned(next);
    setPickedValue(STANDARD_ARRAY.find((v) => !Object.values(next).includes(v)) ?? null);
  }

  function resetScores() {
    setAssigned({});
    setPickedValue(STANDARD_ARRAY[0]);
  }

  function toggleSkill(key: SkillKey) {
    if (skills.includes(key)) setSkills(skills.filter((k) => k !== key));
    else if (skills.length < skillChoice.count) setSkills([...skills, key]);
  }

  function toggleLang(lang: string) {
    if (langs.includes(lang)) setLangs(langs.filter((l) => l !== lang));
    else setLangs([...langs, lang]);
  }

  function addCustomLang(e: React.FormEvent) {
    e.preventDefault();
    const lang = newLang.trim();
    if (!lang) return;
    if (!customLangs.includes(lang)) setCustomLangs([...customLangs, lang]);
    if (!langs.includes(lang)) setLangs([...langs, lang]);
    setNewLang('');
  }

  async function submit() {
    if (!name.trim()) {
      setCreateError(t('create.donne.un.nom.au.personnage'));
      return;
    }
    setCreating(true);
    setCreateError('');
    const payload: CreateCharacterPayload = {
      name: name.trim(),
      strength: scores.strength,
      dexterity: scores.dexterity,
      constitution: scores.constitution,
      intelligence: scores.intelligence,
      wisdom: scores.wisdom,
      charisma: scores.charisma,
      maxHp,
      characterClass: effectiveClass || undefined,
      level,
      race: effectiveRace ?? undefined,
      background: effectiveBackground ?? undefined,
      skillProficiencies: skills,
      languages: langs,
      hidden: secret || undefined,
    };
    try {
      const res = await api.post(`/api/parties/${partyId}/characters`, payload);
      navigate(`/party/${partyId}/character/${res.data.character.id}`);
    } catch {
      setCreateError(t('create.creation.impossible'));
      setCreating(false);
    }
  }

  if (!partyId) return null;

  const steps = STEPS.map((s) => ({ numeral: s.numeral, title: t(s.titleKey) }));
  const current =
    step === RECAP
      ? { numeral: <Glyph name="annotate" />, title: t('create.recap.titre') }
      : steps[step];

  return (
    <div className="mx-auto w-full max-w-3xl pb-8">
      {/* Volume title over the head rule */}
      <RegisterHead
        title={t('create.nouveau.personnage')}
        meta={t('create.six.entrees.au.registre.la.fiche')}
      />

      {/* Numeral strip — the ink rises as entries are answered */}
      <nav
        aria-label={t('create.etapes.de.creation')}
        className="flex border-b border-parchment-200"
      >
        {steps.map((s, i) => {
          const state = i === step ? 'current' : i < step ? 'done' : 'todo';
          return (
            <button
              type="button"
              key={s.numeral}
              onClick={() => goTo(i)}
              aria-current={state === 'current' ? 'step' : undefined}
              aria-label={t('create.etape.s.numeral.s.title', {
                s_numeral: s.numeral,
                s_title: s.title,
              })}
              title={s.title}
              className={`flex-1 py-2.5 font-display text-sm transition-colors ${
                state === 'current'
                  ? 'border-b-2 border-blood-500 font-bold text-blood-500'
                  : state === 'done'
                    ? 'text-blood-500 hover:bg-parchment-100'
                    : 'text-ink-300 hover:bg-parchment-100'
              }`}
            >
              {s.numeral}
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => goTo(RECAP)}
          aria-current={step === RECAP ? 'step' : undefined}
          aria-label={t('create.recapitulatif')}
          title={t('create.recapitulatif')}
          className={`flex-1 py-2.5 font-display text-sm transition-colors ${
            step === RECAP
              ? 'border-b-2 border-blood-500 font-bold text-blood-500'
              : 'text-ink-300 hover:bg-parchment-100'
          }`}
        >
          <Glyph name="annotate" />
        </button>
      </nav>

      <div key={step} className="sheet-tab-swap pt-6">
        <StepHeader numeral={current.numeral} title={current.title} />

        {/* I — Identité */}
        {step === 0 && (
          <IdentityStep
            t={t}
            name={name}
            setName={setName}
            level={level}
            setLevel={setLevel}
            secret={secret}
            setSecret={setSecret}
          />
        )}

        {/* II — Classe */}
        {step === 1 && (
          <ClassStep
            t={t}
            classChoice={classChoice}
            setClassChoice={setClassChoice}
            customClass={customClass}
            setCustomClass={setCustomClass}
            setSkills={setSkills}
          />
        )}

        {/* III — Espèce */}
        {step === 2 && (
          <SpeciesStep
            t={t}
            raceChoice={raceChoice}
            setRaceChoice={setRaceChoice}
            subraceChoice={subraceChoice}
            setSubraceChoice={setSubraceChoice}
            customRace={customRace}
            setCustomRace={setCustomRace}
          />
        )}

        {/* IV — Historique */}
        {step === 3 && (
          <BackgroundStep
            t={t}
            bgChoice={bgChoice}
            setBgChoice={setBgChoice}
            customBackground={customBackground}
            setCustomBackground={setCustomBackground}
          />
        )}

        {/* V — Caractéristiques */}
        {step === 4 && (
          <AbilitiesStep
            t={t}
            freeMode={freeMode}
            setFreeMode={setFreeMode}
            freeScores={freeScores}
            setFreeScores={setFreeScores}
            pool={pool}
            pickedValue={pickedValue}
            setPickedValue={setPickedValue}
            assigned={assigned}
            assignTo={assignTo}
            resetScores={resetScores}
            abilitiesComplete={abilitiesComplete}
          />
        )}

        {/* VI — Maîtrises */}
        {step === 5 && (
          <SkillsStep
            t={t}
            skillChoice={skillChoice}
            skills={skills}
            toggleSkill={toggleSkill}
            langs={langs}
            toggleLang={toggleLang}
            customLangs={customLangs}
            addCustomLang={addCustomLang}
            newLang={newLang}
            setNewLang={setNewLang}
          />
        )}

        {/* ✒ — Récapitulatif : l'entrée prête à s'encrer */}
        {step === RECAP && (
          <RecapStep
            t={t}
            level={level}
            hitDie={hitDie}
            maxHp={maxHp}
            scores={scores}
            acr={acr}
            effectiveClass={effectiveClass}
            effectiveRace={effectiveRace}
            effectiveBackground={effectiveBackground}
            cls={cls}
            profBonus={profBonus}
            skills={skills}
            langs={langs}
            createError={createError}
          />
        )}
      </div>

      {/* Register footer — one thumb, two doors */}
      <div className="sticky bottom-3 mt-6 flex gap-3 rounded-2xl border border-parchment-200 bg-parchment-50/95 p-2 shadow-[0_4px_12px_rgba(42,31,20,0.08)] backdrop-blur-sm">
        {step > 0 && (
          <button type="button" className="btn-secondary flex-1" onClick={() => goTo(step - 1)}>
            {t('create.retour')}
          </button>
        )}
        {step < RECAP ? (
          <button
            type="button"
            className="btn-primary flex-[2]"
            disabled={step === 4 && !abilitiesComplete}
            onClick={() => goTo(step + 1)}
          >
            {t('create.continuer')}
          </button>
        ) : (
          <button
            type="button"
            className="btn-primary flex-[2]"
            disabled={creating}
            onClick={submit}
          >
            {creating ? (
              t('create.inscription')
            ) : (
              <span className="inline-flex items-center gap-1">
                <Glyph name="annotate" /> {t('create.creer.le.personnage')}
              </span>
            )}
          </button>
        )}
      </div>
    </div>
  );
}
