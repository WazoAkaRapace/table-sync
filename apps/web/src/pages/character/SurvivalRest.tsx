/**
 * Panneau « Repos » de Survie — dés de vie (pool mono ou mixte multiclassage),
 * boutons repos court/long, feuille de dépense des dés du repos court et
 * résumé du repos long (pied commun restSheetFooter).
 *
 * Sorti de SurvivalPanel.tsx (ratchet de taille, 700 l.) par déplacements
 * verbatim : les états du repos (feuille ouverte, dés choisis par ligne de
 * classe, PV annoncés, busy), doRest et le pied commun voyagent avec leur
 * JSX. Le refetch des traits après repos passe par la prop resources (le
 * hook useResourceFeatures reste la propriété du panneau).
 */
import { hitDiceByClassOf, type Character } from '@table-sync/shared';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import api from '../../api';
import { Glyph } from '../../components/Glyph';
import { BottomSheet, Panel, StepButton } from '../../components/ui';
import { useResourceFeatures } from './SurvivalResources';

interface SurvivalRestProps {
  character: Character;
  charId: number;
  canEdit: boolean;
  markLocalMutation: () => void;
  onSaved: () => Promise<void>;
  onError: (msg: string) => void;
  onNotice?: (msg: string) => void;
  resources: ReturnType<typeof useResourceFeatures>;
}

export function SurvivalRest({
  character,
  charId,
  canEdit,
  markLocalMutation,
  onSaved,
  onError,
  onNotice,
  resources,
}: SurvivalRestProps) {
  const { t } = useTranslation();
  // Repos court / long (les ressources vivent dans useResourceFeatures, plus bas)
  const [restSheet, setRestSheet] = useState<'short' | 'long' | null>(null);
  // Dés à dépenser au repos court, PAR LIGNE DE CLASSE (pool mixte : le
  // joueur choisit ses types de dés — SRD). Mono-classe : une seule clé.
  const [restDice, setRestDice] = useState<Record<string, number>>({});
  // Soin annoncé par le joueur après avoir lancé ses dés de vie (repos court)
  const [restHealed, setRestHealed] = useState('');
  const [restBusy, setRestBusy] = useState(false);

  // --- Repos court / long (POST /rest — récupération SRD côté API) ---
  // Les dés de vie sont lancés PAR LE JOUEUR à la table : l'app compte les dés
  // dépensés et applique le total de PV annoncé.
  const doRest = async () => {
    if (!restSheet) return;
    setRestBusy(true);
    markLocalMutation();
    try {
      const announced = restSheet === 'short' ? Number(restHealed) : NaN;
      // Pool mixte : la dépense par type de dé (le joueur a choisi ses dés) ;
      // mono-classe : le compte simple d'avant (contrat inchangé).
      const diceLines = hitDiceByClassOf(character).filter((d) => d.max > 0);
      const multi = diceLines.length > 1;
      const spendTotal = diceLines.reduce((sum, d) => sum + (restDice[d.classKey] ?? 0), 0);
      const res = await api.post(`/api/characters/${charId}/rest`, {
        type: restSheet,
        hitDiceSpent: restSheet === 'short' && !multi ? spendTotal : undefined,
        hitDiceSpentByClass:
          restSheet === 'short' && multi
            ? diceLines
                .filter((d) => (restDice[d.classKey] ?? 0) > 0)
                .map((d) => ({ classKey: d.classKey, count: restDice[d.classKey] ?? 0 }))
            : undefined,
        healedHp: restSheet === 'short' && Number.isFinite(announced) ? announced : undefined,
      });
      const healed = res.data?.healed ?? 0;
      const diceSpent = res.data?.diceSpent ?? 0;
      const resetCount = res.data?.resetFeatures ?? 0;
      const parts: string[] = [];
      if (diceSpent > 0) parts.push(t('survie.de.de.vie.depense', { count: diceSpent }));
      if (healed > 0) parts.push(t('survie.plus.healed.pv', { healed }));
      if (restSheet === 'long') parts.push(t('survie.pv.au.max.emplacements.et.ressources'));
      if (resetCount > 0) parts.push(t('survie.ressource.rechargee', { count: resetCount }));
      onNotice?.(
        `${t(restSheet === 'short' ? 'survie.repos.court.effectue' : 'survie.repos.long.effectue')}${
          parts.length ? ` — ${parts.join(' · ')}` : ''
        }`,
      );
      setRestSheet(null);
      setRestDice({});
      setRestHealed('');
      // Les pips de ressources dépendent du refetch des traits : un repos peut
      // ne changer NI dés NI PV (court sans dé dépensé, long déjà plein) —
      // l'effet à dépendances ne re-déclencherait pas. Refetch explicite (#166).
      resources.reload();
      await onSaved();
    } catch (err: any) {
      onError(err.response?.data?.error || t('survie.erreur.lors.du.repos'));
    } finally {
      setRestBusy(false);
    }
  };

  // Pied COMMUN des feuilles de repos (court & long) — mêmes verbes, mêmes
  // états (doRest / restBusy / fermeture), un seul fragment partagé.
  const restSheetFooter = (
    <>
      <button
        type="button"
        onClick={doRest}
        disabled={restBusy}
        className="btn-primary flex-1 disabled:opacity-50"
      >
        {restBusy ? '…' : t('survie.se.reposer')}
      </button>
      <button type="button" onClick={() => setRestSheet(null)} className="btn-ghost text-ink-700">
        {t('survie.annuler')}
      </button>
    </>
  );

  return (
    <>
      {/* ---------- 6. Repos — dés de vie et boutons réunis (l'économie de récupération) ---------- */}
      <Panel
        title={
          <>
            <Glyph name="dice" /> {t('survie.repos')}
          </>
        }
        tuto="survie-repos"
      >
        {(() => {
          // Dés de vie PAR LIGNE DE CLASSE (multiclassage SRD : le pool garde
          // ses types de dés). Pool mixte : une ligne par type de dé — le
          // joueur choisit LE dé qu'il dépense, chaque +/− vise SA ligne de
          // classe (PATCH classes[] ; le compteur dénormalisé suit la somme).
          const dice = hitDiceByClassOf(character).filter((d) => d.max > 0);
          const total = dice.reduce((sum, d) => sum + d.max, 0);
          const used = dice.reduce((sum, d) => sum + d.used, 0);
          const remaining = Math.max(0, total - used);
          const multi = dice.length > 1;
          const step = async (delta: number) => {
            markLocalMutation();
            try {
              await api.patch(`/api/characters/${charId}`, {
                hitDiceUsed: Math.min(total, Math.max(0, used + delta)),
              });
              await onSaved();
            } catch {
              onError(t('survie.erreur.de.mise.a.jour'));
            }
          };
          // Pool mixte : les lignes repartent telles quelles, SEULE la ligne
          // tapée bouge — le validateur API resynchronise le compteur plat.
          const stepLine = async (classKey: string, delta: number) => {
            markLocalMutation();
            try {
              const lines = (character.classes ?? []).map((c) => ({
                classKey: c.classKey,
                level: c.level,
                subclassKey: c.subclassKey,
                fightingStyle: c.fightingStyle,
                hitDiceUsed:
                  c.classKey === classKey
                    ? Math.min(c.level, Math.max(0, (c.hitDiceUsed ?? 0) + delta))
                    : (c.hitDiceUsed ?? 0),
              }));
              await api.patch(`/api/characters/${charId}`, { classes: lines });
              await onSaved();
            } catch {
              onError(t('survie.erreur.de.mise.a.jour'));
            }
          };
          if (multi) {
            return (
              <div className="space-y-1.5" data-tuto="survie-des-vie">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-medium text-ink-700 flex items-center gap-1.5">
                    <Glyph name="dice" /> {t('survie.des.de.vie')}
                  </span>
                  <span
                    className={`text-sm font-bold tabular-nums ${
                      remaining === 0 ? 'text-red-700' : 'text-ink-800'
                    }`}
                    title={t('survie.total.des.de.vie', { remaining, total })}
                  >
                    {remaining}
                    <span className="text-xs font-normal text-ink-400"> / {total}</span>
                  </span>
                </div>
                {dice.map((d) => {
                  const lineRemaining = Math.max(0, d.max - d.used);
                  const die = `d${d.die}`;
                  return (
                    <div
                      key={d.classKey}
                      className="flex items-center justify-between gap-2 bg-parchment-50 rounded-lg px-3 py-2 border border-parchment-200"
                    >
                      <span className="text-sm font-medium text-ink-800 truncate flex items-center gap-1.5">
                        {d.classKey}
                        <span className="font-mono text-xs text-ink-400">{die}</span>
                      </span>
                      <span className="flex items-center gap-1 shrink-0">
                        <StepButton
                          onClick={() => stepLine(d.classKey, 1)}
                          disabled={lineRemaining <= 0}
                          label={t('survie.depenser.un.de.par.ligne', { die, cls: d.classKey })}
                          title={t('survie.depenser.un.de.de.vie.repos')}
                        >
                          −
                        </StepButton>
                        <span
                          className={`text-sm font-bold tabular-nums min-w-10 text-center ${
                            lineRemaining === 0 ? 'text-red-700' : 'text-ink-800'
                          }`}
                        >
                          {lineRemaining}
                          <span className="text-ink-400 font-normal"> / {d.max}</span>
                        </span>
                        <StepButton
                          onClick={() => stepLine(d.classKey, -1)}
                          disabled={d.used <= 0}
                          label={t('survie.recuperer.un.de.par.ligne', { die, cls: d.classKey })}
                          title={t('survie.recuperer.un.de.repos.long.niveau')}
                        >
                          +
                        </StepButton>
                      </span>
                    </div>
                  );
                })}
              </div>
            );
          }
          return (
            <div
              className="flex items-center justify-between gap-2 flex-wrap"
              data-tuto="survie-des-vie"
            >
              <span className="text-sm font-medium text-ink-700 flex items-center gap-1.5">
                <Glyph name="dice" /> {t('survie.des.de.vie')}
                <span className="text-xs font-normal text-ink-400">d{dice[0]?.die ?? 8}</span>
              </span>
              <span className="flex items-center gap-1">
                <StepButton
                  onClick={() => step(1)}
                  disabled={remaining <= 0}
                  label={t('survie.depenser.un.de.de.vie')}
                  title={t('survie.depenser.un.de.de.vie.repos')}
                >
                  −
                </StepButton>
                <span
                  className={`text-sm font-bold tabular-nums ${remaining === 0 ? 'text-red-700' : 'text-ink-800'}`}
                >
                  {remaining}
                </span>
                <span className="text-xs text-ink-400">/ {total}</span>
                <StepButton
                  onClick={() => step(-1)}
                  disabled={used <= 0}
                  label={t('survie.recuperer.un.de.de.vie')}
                  title={t('survie.recuperer.un.de.repos.long.niveau')}
                >
                  +
                </StepButton>
              </span>
            </div>
          );
        })()}
        {canEdit && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setRestDice({});
                setRestHealed('');
                setRestSheet('short');
              }}
              className="btn-rest-short"
              title={t('survie.emplacements.de.pacte.forme.sauvage.ressources')}
            >
              <Glyph name="camp" /> {t('survie.repos.court')}
            </button>
            <button
              type="button"
              onClick={() => setRestSheet('long')}
              className="btn-rest-long"
              title={t('survie.pv.au.maximum.tous.les.emplacements')}
            >
              <Glyph name="moon" /> {t('survie.repos.long')}
            </button>
          </div>
        )}
      </Panel>

      {/* --- Sheet repos court : dépense de dés de vie + résumé --- */}
      <BottomSheet
        open={restSheet === 'short'}
        onClose={() => setRestSheet(null)}
        title={t('survie.repos.court.1.h')}
        mobileOnly={false}
        size="md"
        footer={restSheetFooter}
      >
        <div className="space-y-3 text-sm text-ink-700">
          <p>{t('survie.recupere.apres.un.repos.court.emplacements')}</p>
          {(() => {
            const dice = hitDiceByClassOf(character).filter((d) => d.max > 0);
            const multi = dice.length > 1;
            const total = dice.reduce((sum, d) => sum + d.max, 0);
            const remaining = Math.max(0, total - dice.reduce((sum, d) => sum + d.used, 0));
            const conMod = Math.floor(((character.constitution ?? 10) - 10) / 2);
            const spendTotal = dice.reduce((sum, d) => sum + (restDice[d.classKey] ?? 0), 0);
            // Types du pool + mod. de CON une fois (l'étiquette du compteur)
            const dieTypes = `${dice.map((d) => `d${d.die}`).join('+')}${
              conMod !== 0 ? ` ${conMod > 0 ? '+' : ''}${conMod}` : ''
            }`;
            // La vraie formule à lancer, mixte comprise (ex. « 2d10 + 1d8 + 3 »)
            const rollStr = dice
              .map((d) => ({ die: d.die, n: restDice[d.classKey] ?? 0 }))
              .filter((x) => x.n > 0)
              .map((x) => `${x.n}d${x.die}`)
              .join(' + ');
            const rollFormula =
              rollStr !== '' && conMod !== 0
                ? `${rollStr} ${conMod > 0 ? '+' : '−'} ${Math.abs(conMod * spendTotal)}`
                : rollStr;
            // Mono-classe : le stepper simple d'avant, sur la clé unique
            const singleKey = dice[0]?.classKey ?? '';
            const singleCount = restDice[singleKey] ?? 0;
            return (
              <div className="bg-parchment-100 rounded-lg p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium">
                    <Glyph name="dice" /> {t('survie.des.de.vie')}
                    {t('survie.des.de.vie.depenses', { diceStr: dieTypes })}
                  </span>
                  {multi ? (
                    <span className="font-bold tabular-nums">
                      {spendTotal}
                      <span className="text-ink-400 font-normal"> / {remaining}</span>
                    </span>
                  ) : (
                    <span className="flex items-center gap-1">
                      <StepButton
                        onClick={() =>
                          setRestDice((m) => ({ ...m, [singleKey]: Math.max(0, singleCount - 1) }))
                        }
                        disabled={singleCount <= 0}
                        label={t('survie.un.de.de.vie.de.moins')}
                      >
                        −
                      </StepButton>
                      <span className="font-bold tabular-nums w-10 text-center">
                        {singleCount}
                        <span className="text-ink-400 font-normal"> / {remaining}</span>
                      </span>
                      <StepButton
                        onClick={() =>
                          setRestDice((m) => ({
                            ...m,
                            [singleKey]: Math.min(remaining, singleCount + 1),
                          }))
                        }
                        disabled={singleCount >= remaining}
                        label={t('survie.un.de.de.vie.de.plus')}
                      >
                        +
                      </StepButton>
                    </span>
                  )}
                </div>
                {multi &&
                  dice.map((d) => {
                    const n = restDice[d.classKey] ?? 0;
                    const lineRemaining = Math.max(0, d.max - d.used);
                    const die = `d${d.die}`;
                    return (
                      <div
                        key={d.classKey}
                        className="flex items-center justify-between gap-2 bg-parchment-50 rounded-lg px-3 py-2 border border-parchment-200"
                      >
                        <span className="text-sm font-medium text-ink-800 truncate flex items-center gap-1.5">
                          {d.classKey}
                          <span className="font-mono text-xs text-ink-400">{die}</span>
                        </span>
                        <span className="flex items-center gap-1 shrink-0">
                          <StepButton
                            onClick={() =>
                              setRestDice((m) => ({ ...m, [d.classKey]: Math.max(0, n - 1) }))
                            }
                            disabled={n <= 0}
                            label={t('survie.un.de.de.vie.de.moins.ligne', {
                              die,
                              cls: d.classKey,
                            })}
                          >
                            −
                          </StepButton>
                          <span className="font-bold tabular-nums min-w-10 text-center">
                            {n}
                            <span className="text-ink-400 font-normal"> / {lineRemaining}</span>
                          </span>
                          <StepButton
                            onClick={() =>
                              setRestDice((m) => ({
                                ...m,
                                [d.classKey]: Math.min(lineRemaining, n + 1),
                              }))
                            }
                            disabled={n >= lineRemaining}
                            label={t('survie.un.de.de.vie.de.plus.ligne', {
                              die,
                              cls: d.classKey,
                            })}
                          >
                            +
                          </StepButton>
                        </span>
                      </div>
                    );
                  })}
                {spendTotal > 0 && (
                  <label className="block">
                    <span className="text-xs font-medium text-ink-500">
                      {t('survie.lance.tes.des.puis.indique', { dice: rollFormula })}
                    </span>
                    <input
                      type="number"
                      min={0}
                      className="input py-1.5 text-sm mt-1"
                      value={restHealed}
                      onChange={(e) => setRestHealed(e.target.value)}
                      placeholder={t('survie.pv.regagnes.ex.23')}
                      inputMode="numeric"
                    />
                    <span className="text-[10px] text-ink-400 block mt-1">
                      {t('survie.le.compteur.de.des.est.mis')}
                    </span>
                  </label>
                )}
              </div>
            );
          })()}
        </div>
      </BottomSheet>

      {/* --- Sheet repos long : résumé de récupération --- */}
      <BottomSheet
        open={restSheet === 'long'}
        onClose={() => setRestSheet(null)}
        title={t('survie.repos.long.8.h')}
        mobileOnly={false}
        size="md"
        footer={restSheetFooter}
      >
        <div className="space-y-3 text-sm text-ink-700">
          <p>{t('survie.apres.un.repos.long.au.plus')}</p>
          <ul className="list-disc pl-5 space-y-1 text-sm">
            <li>{t('survie.tous.tes.pv.les.pv.temporaires')}</li>
            <li>{t('survie.tous.tes.emplacements.de.sort')}</li>
            <li>
              {t(
                hitDiceByClassOf(character).length > 1
                  ? 'survie.des.de.vie.gros.des.dabord'
                  : 'survie.des.de.vie.la.moitie.du.niveau',
                { count: Math.max(1, Math.floor((character.level ?? 1) / 2)) },
              )}
            </li>
            {character.exhaustion > 0 && <li>{t('survie.1.niveau.d.epuisement.en.moins')}</li>}
            <li>{t('survie.forme.sauvage.et.toutes.les.ressources')}</li>
            {(character.concentrating ?? false) && (
              <li>{t('survie.la.concentration.prend.fin')}</li>
            )}
          </ul>
          <p className="text-xs text-ink-400">{t('survie.les.etats.et.la.soif.faim')}</p>
        </div>
      </BottomSheet>
    </>
  );
}
