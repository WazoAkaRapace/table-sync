/**
 * Section « États » de Survie — conditions actives (retirables 1 tap),
 * drapeaux inspiration/concentration, échelle d'épuisement (rail + détail),
 * et la feuille « Ajouter un état » avec rappel de règle.
 *
 * Sorti de SurvivalPanel.tsx (ratchet de taille, 700 l.) par déplacements
 * verbatim : les états d'exhaustion/conditions (et leur resynchronisation
 * depuis la fiche), les rappels de retrait/ajout de condition et le picker
 * voyagent avec leur JSX. L'écriture générique patchCharacter reste la
 * propriété du panneau (partagée avec la privation) et arrive en prop.
 */
import {
  CONCENTRATION_BREAKING_CONDITIONS_FR,
  DND_CONDITIONS_FR,
  type Character,
} from '@table-sync/shared';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import api from '../../api';
import { Glyph } from '../../components/Glyph';
import { CONDITION_ICONS } from '../../components/ConditionsEditor';
import { BottomSheet } from '../../components/ui';
import { conditionHintKey, conditionLabel } from '../../i18n/labels';
import { exhaustionTierFill, exhaustionTierText } from './survival-lib';

interface SurvivalStatesProps {
  character: Character;
  charId: number;
  patchCharacter: (payload: Record<string, unknown>, errorMsg: string) => Promise<void>;
  markLocalMutation: () => void;
  onSaved: () => Promise<void>;
  onError: (msg: string) => void;
}

export function SurvivalStates({
  character,
  charId,
  patchCharacter,
  markLocalMutation,
  onSaved,
  onError,
}: SurvivalStatesProps) {
  const { t } = useTranslation();
  const [exhaustion, setExhaustion] = useState(character.exhaustion);
  // L'échelle des effets dépliée sous la jauge (UI locale, fermée au repos)
  const [ladderOpen, setLadderOpen] = useState(false);
  const [conditions, setConditions] = useState<string[]>(character.conditions);
  const [conditionPickerOpen, setConditionPickerOpen] = useState(false);

  // Re-sync drafts when the character changes (e.g. remote sync, refresh)
  useEffect(() => {
    setExhaustion(character.exhaustion);
  }, [character.exhaustion]);
  useEffect(() => {
    setConditions(character.conditions);
  }, [character.conditions]);

  const setExhaustionLevel = async (level: number) => {
    if (level === exhaustion) return;
    setExhaustion(level);
    await patchCharacter({ exhaustion: level }, t('survie.erreur.de.mise.a.jour'));
  };

  const removeCondition = async (cond: string) => {
    const next = conditions.filter((c) => c !== cond);
    setConditions(next);
    await patchCharacter({ conditions: next }, t('survie.erreur.de.mise.a.jour'));
  };

  const addCondition = async (cond: string) => {
    if (!cond || conditions.includes(cond)) return;
    const next = [...conditions, cond];
    setConditions(next);
    await patchCharacter({ conditions: next }, t('survie.erreur.de.mise.a.jour'));
  };

  return (
    <>
      {/* ---------- 4. États — conditions + épuisement + drapeaux ---------- */}
      <section className="card p-4 sm:p-5 space-y-4" data-tuto="survie-etats">
        <h2 className="section-title">
          <Glyph name="masks" /> {t('survie.etats')}
        </h2>
        <div>
          <span className="text-sm font-medium text-ink-700 block mb-1.5">
            {t('survie.conditions')}
          </span>
          <div className="flex flex-wrap items-center gap-2">
            {conditions.length === 0 && (
              <span className="text-xs text-ink-400 italic">{t('survie.aucun.etat.actif')}</span>
            )}
            {conditions.map((cond) => (
              <span
                key={cond}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-blood-50 text-blood-800 text-xs font-medium border border-blood-200"
              >
                {conditionLabel(cond)}
                <button
                  type="button"
                  onClick={() => removeCondition(cond)}
                  className="text-blood-500 hover:text-blood-400 font-semibold -my-2 -mr-1.5 inline-flex items-center justify-center min-w-11 min-h-11 rounded-full hover:bg-blood-100"
                  aria-label={t('survie.retirer.l.etat.conditionlabel.cond', {
                    conditionLabel: conditionLabel(cond),
                  })}
                >
                  ×
                </button>
              </span>
            ))}
            <button
              type="button"
              onClick={() => setConditionPickerOpen(true)}
              className="inline-flex items-center gap-1 px-2.5 min-h-11 rounded-full text-xs font-medium border border-parchment-300 bg-parchment-100 text-ink-500 hover:border-blood-300 hover:text-blood-400 transition-colors"
              aria-haspopup="dialog"
            >
              <Glyph name="masks" /> {t('survie.ajouter.un.etat')}
            </button>
          </div>
        </div>
        {/* Les drapeaux d'état vivent avec la gestion d'états — Vitalité ne
            garde que la mesure (PV, mort). La règle concentration/dégâts
            s'enseigne au niveau page (ConcentrationAlert). Glyphe à chasse
            fixe : la bascule (✧→✨, ◌→🌀) ne décale jamais la mise en page. */}
        <div className="flex items-center gap-2 max-[379px]:gap-1 flex-wrap">
          <button
            type="button"
            onClick={async () => {
              markLocalMutation();
              try {
                await api.patch(`/api/characters/${charId}`, {
                  inspiration: !character.inspiration,
                });
                await onSaved();
              } catch {
                onError(t('survie.erreur'));
              }
            }}
            className={`inline-flex items-center gap-1.5 px-3 min-h-11 max-[379px]:px-1 max-[379px]:gap-1 rounded-lg text-sm max-[379px]:text-xs font-medium transition-colors border ${
              character.inspiration
                ? 'bg-gold-400/20 text-gold-700 border-gold-400'
                : 'bg-parchment-100 text-ink-400 border-parchment-300 hover:border-gold-400'
            }`}
            aria-pressed={character.inspiration}
            title={t('survie.l.inspiration.permet.de.relancer.un')}
          >
            <span className="inline-block w-5 text-center shrink-0 text-base max-[379px]:text-sm">
              {character.inspiration ? <Glyph name="spark" /> : <Glyph name="spark-outline" />}
            </span>
            {t('survie.inspiration')}
          </button>
          <button
            type="button"
            onClick={() =>
              patchCharacter(
                { concentrating: !character.concentrating },
                t('survie.erreur.de.mise.a.jour'),
              )
            }
            className={`inline-flex items-center gap-1.5 px-3 min-h-11 max-[379px]:px-1 max-[379px]:gap-1 rounded-lg text-sm max-[379px]:text-xs font-medium transition-colors border ${
              character.concentrating
                ? 'bg-indigo-100 text-indigo-700 border-indigo-400'
                : 'bg-parchment-100 text-ink-400 border-parchment-300 hover:border-indigo-400'
            }`}
            aria-pressed={character.concentrating}
            title={t('survie.tu.concentres.un.sort.si.tu')}
          >
            <span className="inline-block w-5 text-center shrink-0 text-base max-[379px]:text-sm">
              {character.concentrating ? <Glyph name="concentration" /> : '◌'}
            </span>
            {t('survie.concentration')}
          </button>
        </div>
        <div>
          <div className="flex items-baseline justify-between mb-1.5">
            <span className="text-sm font-medium text-ink-700">{t('survie.epuisement')}</span>
            <span className={`text-xs font-semibold ${exhaustionTierText(exhaustion)}`}>
              {t('survie.niveau.exhaustion.sur.6', { exhaustion })}
            </span>
          </div>
          <div className="relative">
            {/* Le rail gradué — 7 zones (0–6), remplissage cumulatif qui
                démarre après la première zone vide, † gravé dans la dernière
                (6 = mort, il passe en clair sur le rouge sombre). */}
            <div className="relative h-3 bg-parchment-200 rounded-full" aria-hidden="true">
              <div
                className={`absolute inset-y-0 left-[14.2857%] rounded-r-full transition-all duration-300 ${exhaustionTierFill(exhaustion)}`}
                style={{ width: `${(exhaustion / 7) * 100}%` }}
              />
              {[1, 2, 3, 4, 5, 6].map((i) => (
                <div
                  key={i}
                  className="absolute inset-y-0 w-px bg-parchment-300/70"
                  style={{ left: `${(i / 7) * 100}%` }}
                />
              ))}
              <span
                className={`absolute top-1/2 -translate-x-1/2 -translate-y-1/2 text-[11px] leading-none font-semibold ${
                  exhaustion === 6 ? 'text-white' : 'text-ink-400'
                }`}
                style={{ left: '92.857%' }}
              >
                †
              </span>
            </div>
            {/* NOTE (ex-Biome useSemanticElements): fieldset would add its own border/margin styling and break the compact tap zones row. */}
            <div
              className="absolute inset-x-0 -top-4 -bottom-4 flex"
              role="group"
              aria-label={t('survie.niveau.d.epuisement')}
            >
              {[0, 1, 2, 3, 4, 5, 6].map((level) => (
                <button
                  key={level}
                  type="button"
                  onClick={() => setExhaustionLevel(level)}
                  aria-pressed={level === exhaustion}
                  aria-label={t('survie.niveau.d.epuisement.level', { level: level })}
                  title={t('survie.niveau.level.effet', {
                    level: level,
                    effect: t(`survie.etats.fatigue.${level}`),
                  })}
                  className="flex-1 min-h-11 min-w-0 hover:bg-parchment-300/50 active:bg-parchment-400/50 transition-colors"
                />
              ))}
            </div>
          </div>
          <p
            className={`text-xs mt-1.5 ${exhaustion > 0 ? 'text-ink-500' : 'text-ink-400 italic'}`}
          >
            <Glyph name="masks" /> {t(`survie.etats.fatigue.${exhaustion}`)}
          </p>
          <button
            type="button"
            onClick={() => setLadderOpen((v) => !v)}
            aria-expanded={ladderOpen}
            aria-controls="exhaustion-ladder"
            className="mt-1 -ml-2 px-2 min-h-11 rounded-lg text-ink-500 hover:text-ink-800 hover:bg-parchment-100 transition-colors inline-flex items-center gap-1.5"
          >
            <span className="text-xs font-medium">{t('survie.l.echelle.des.effets')}</span>
            <span className="text-[10px] text-ink-400" aria-hidden="true">
              {ladderOpen ? '▾' : '▸'}
            </span>
          </button>
          {ladderOpen && (
            <ol
              id="exhaustion-ladder"
              className="mt-1 border-t border-parchment-200 pt-2 space-y-1"
            >
              {[1, 2, 3, 4, 5, 6].map((i) => (
                <li key={i} className="flex items-baseline gap-2 text-xs">
                  <span className="font-mono w-3 shrink-0 text-right text-ink-400">{i}</span>
                  <span className="w-3 shrink-0 text-center" aria-hidden="true">
                    {i < exhaustion ? (
                      <span className="text-ink-400">
                        <Glyph name="check" />
                      </span>
                    ) : null}
                    {i === exhaustion ? (
                      <span className={exhaustionTierText(exhaustion)}>●</span>
                    ) : null}
                  </span>
                  <span
                    className={
                      i < exhaustion
                        ? 'text-ink-600'
                        : i === exhaustion
                          ? 'text-ink-900 font-semibold'
                          : 'text-ink-400'
                    }
                  >
                    {t(`survie.etats.fatigue.${i}`)}
                  </span>
                </li>
              ))}
            </ol>
          )}
        </div>
      </section>

      {/* --- Ajouter un état — picker 1 tap avec rappel de règle --- */}
      <BottomSheet
        open={conditionPickerOpen}
        onClose={() => setConditionPickerOpen(false)}
        title={t('survie.ajouter.un.etat')}
        mobileOnly={false}
        size="md"
      >
        <div className="space-y-1.5">
          {DND_CONDITIONS_FR.map((cond) => {
            const active = conditions.includes(cond);
            const breaksConcentration = CONCENTRATION_BREAKING_CONDITIONS_FR.includes(cond);
            return (
              <button
                type="button"
                key={cond}
                disabled={active}
                onClick={() => {
                  addCondition(cond);
                  setConditionPickerOpen(false);
                }}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg border text-left transition-colors bg-parchment-50 border-parchment-200 ${
                  active ? 'opacity-60 cursor-not-allowed' : 'hover:border-blood-300'
                }`}
              >
                <span className="text-lg shrink-0" aria-hidden="true">
                  {CONDITION_ICONS[cond] ?? <Glyph name="question" />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium text-ink-800">
                    {conditionLabel(cond)}
                    {active && (
                      <span className="text-ink-400 font-normal">{t('survie.deja.actif')}</span>
                    )}
                  </span>
                  <span className="block text-xs text-ink-500">{t(conditionHintKey(cond))}</span>
                </span>
                {breaksConcentration && (
                  <span
                    className="text-sm shrink-0 text-indigo-600"
                    title={t('survie.interrompt.la.concentration')}
                  >
                    <Glyph name="concentration" />
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </BottomSheet>
    </>
  );
}
