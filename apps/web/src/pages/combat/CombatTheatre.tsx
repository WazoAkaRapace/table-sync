// ══════════════════════════════════════════════════════════════════════════
// LE THÉÂTRE DU TOUR — rail (the whole field) + stage (the current turn)
// ══════════════════════════════════════════════════════════════════════════

import type { Combatant, EncounterDetail, PartyDetail } from '@table-sync/shared';
import { type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { EmptyState } from '../../components/ui';
import { Glyph } from '../../components/Glyph';
import { findNext } from '../CombatPage-lib';
import DamageChipDock from './DamageChipDock';
import { OutcomePill } from './EncounterOutcome';
import InitiativeRail from './InitiativeRail';
import StagePanel from './StagePanel';

export default function CombatTheatre({
  encounter,
  party,
  userId,
  isGM,
  focusId,
  onFocus,
  onPatch,
  onDelete,
  onSetInitiative,
  onRollAll,
  rollingInit,
  onNextTurn,
  onPrevTurn,
  onEndMyTurn,
  endMyTurnBusy,
  onEnd,
  onEditOutcome,
  onAddMonster,
  onAddPlayer,
  onAddNpc,
  canAddPlayer,
  damageChip,
  applyMode,
  onToggleChip,
  onToggleHalf,
  onCancelChip,
  onApplyDamage,
  onOpenStatBlock,
  statDock,
}: {
  encounter: EncounterDetail;
  party: PartyDetail;
  userId: number;
  isGM: boolean;
  focusId: number | null;
  onFocus: (id: number | null) => void;
  onPatch: (id: number, patch: Partial<Combatant>) => void;
  onDelete: (id: number) => void;
  onSetInitiative: (id: number, initiative: number) => void;
  onRollAll: () => void;
  rollingInit: boolean;
  onNextTurn: () => void;
  onPrevTurn: () => void;
  onEndMyTurn: () => void;
  endMyTurnBusy: boolean;
  onEnd: () => void;
  /** Combat terminé : le MD reprend l'issue depuis sa pastille sur la scène. */
  onEditOutcome: () => void;
  onAddMonster: () => void;
  onAddPlayer: () => void;
  /** Participant sans bloc de stats (nom/CA/PV à la main). */
  onAddNpc: () => void;
  canAddPlayer: boolean;
  damageChip: { value: number; source: string; half: boolean } | null;
  applyMode: boolean;
  onToggleChip: () => void;
  onToggleHalf: () => void;
  onCancelChip: () => void;
  onApplyDamage: (id: number) => void;
  onOpenStatBlock?: (slug: string) => void;
  statDock: ReactNode;
}) {
  const { t } = useTranslation();
  const combatants = encounter.combatants;
  const status = encounter.status;
  const current = combatants[encounter.turnIndex];
  const focused = combatants.find((c) => c.id === focusId) ?? current;
  const isCurrentTurn =
    !!focused &&
    status === 'active' &&
    !!current &&
    (current.groupId !== null ? focused.groupId === current.groupId : focused.id === current.id);
  const targetMode = isGM && applyMode && !!damageChip;
  const needsInitiative =
    status === 'setup' && combatants.some((c) => !c.defeated && c.initiative === null);
  const next = status === 'active' ? findNext(combatants, encounter.turnIndex) : null;

  // #169 — the prev button guards itself client-side at the earliest undoable
  // position (round 1, first active combatant); the real single-step history
  // gate lives server-side and answers 400 (« Plus d'historique »).
  const firstActiveIdx = combatants.findIndex((c) => !c.defeated);
  const prevDisabled = encounter.round === 1 && encounter.turnIndex <= Math.max(0, firstActiveIdx);

  const canSetInitiative = (c: Combatant) =>
    !!c.characterId &&
    party.characters.some((ch) => ch.id === c.characterId && ch.ownerId === userId);

  // Does the CURRENT turn belong to one of the viewer's own characters?
  // (group-aware, mirroring the server's same-turn rule)
  const currentIsMine =
    status === 'active' &&
    !!current &&
    combatants.some(
      (c) =>
        canSetInitiative(c) &&
        (current.groupId !== null ? c.groupId === current.groupId : c.id === current.id),
    );

  const sheetPath = (c: Combatant) =>
    c.characterId && party.characters.some((ch) => ch.id === c.characterId)
      ? `/party/${encounter.partyId}/character/${c.characterId}`
      : undefined;

  // Turn controls + add actions, staged at the combatant's foot (active) or on
  // the bench bar (setup).
  const startDisabled = combatants.length === 0 || needsInitiative;
  const nextHint = next ? (
    <span className="ml-auto text-sm text-ink-400">
      {t('combat.puis', { name: next.name })}
      {next.groupId !== null &&
        combatants.filter((c) => c.groupId === next.groupId).length > 1 &&
        ` (×${combatants.filter((c) => c.groupId === next.groupId).length})`}
    </span>
  ) : null;
  const stageFooter =
    isGM && status === 'active' ? (
      <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-parchment-200 pt-4">
        <button
          type="button"
          onClick={onPrevTurn}
          disabled={prevDisabled}
          className="btn-secondary min-h-[44px] text-sm disabled:cursor-not-allowed disabled:opacity-40"
          aria-label={t('combat.tour.precedent.revenir.au.tour.d')}
          title={t('combat.tour.precedent.revenir.au.tour.d')}
        >
          {t('combat.tour.precedent')}
        </button>
        <button type="button" onClick={onNextTurn} className="btn-primary min-h-[44px] text-sm">
          {t('combat.tour.suivant')}
        </button>
        <button type="button" onClick={onEnd} className="btn-secondary min-h-[44px] text-sm">
          {t('combat.fin')}
        </button>
        <button type="button" onClick={onAddMonster} className="btn-secondary min-h-[44px] text-sm">
          {t('combat.monstre')}
        </button>
        <button type="button" onClick={onAddNpc} className="btn-secondary min-h-[44px] text-sm">
          {t('combat.pnj')}
        </button>
        {canAddPlayer && (
          <button
            type="button"
            onClick={onAddPlayer}
            className="btn-secondary min-h-[44px] text-sm"
          >
            {t('combat.pj')}
          </button>
        )}
        {nextHint}
      </div>
    ) : !isGM && currentIsMine ? (
      // Player foot — the mirror of the MD's: the owner closes their own turn,
      // handing it to the announced next combatant
      <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-parchment-200 pt-4">
        <button
          type="button"
          onClick={onEndMyTurn}
          disabled={endMyTurnBusy}
          className="btn-primary min-h-[44px] text-sm"
          aria-label={t('combat.terminer.mon.tour.passer.au.combattant')}
        >
          <span className="inline-flex items-center gap-1">
            <Glyph name="check" /> {t('combat.j.ai.fini.mon.tour')}
          </span>
        </button>
        {nextHint}
      </div>
    ) : null;

  return (
    <div
      className={`register-rise lg:grid lg:items-start lg:gap-4 ${
        isGM ? 'lg:grid-cols-[15rem_minmax(0,1fr)_340px]' : 'lg:grid-cols-[15rem_minmax(0,1fr)]'
      }`}
    >
      {/* The rail — the whole field, always visible */}
      <aside className="sticky top-[calc(var(--app-header-h)+env(safe-area-inset-top)+0.5rem)] z-20 -mx-1 bg-parchment-50/95 px-1 py-1 lg:sticky lg:top-[calc(var(--app-header-h)+env(safe-area-inset-top)+0.75rem)] lg:z-auto lg:mx-0 lg:max-h-[calc(100vh-var(--app-header-h)-env(safe-area-inset-top)-2rem)] lg:overflow-y-auto lg:bg-transparent lg:px-0 lg:py-0">
        <InitiativeRail
          combatants={combatants}
          turnIndex={encounter.turnIndex}
          status={status}
          isGM={isGM}
          focusId={focusId}
          onFocus={onFocus}
          targetMode={targetMode}
          onApplyDamage={onApplyDamage}
        />
      </aside>

      {/* The stage */}
      <div className="mt-3 min-w-0 space-y-3 lg:mt-0">
        {/* Damage chip dock — the rolled damage waits here until applied */}
        {isGM && damageChip && (
          <DamageChipDock
            chip={damageChip}
            applyMode={applyMode}
            onToggle={onToggleChip}
            onToggleHalf={onToggleHalf}
            onCancel={onCancelChip}
          />
        )}

        {/* Bench bar — assembly controls while the fight is not started */}
        {isGM && status === 'setup' && (
          <div className="card p-3">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`rounded-full px-3 py-1 text-sm font-medium ${
                  needsInitiative ? 'bg-yellow-100 text-yellow-700' : 'bg-green-100 text-green-700'
                }`}
              >
                {needsInitiative ? (
                  t('combat.en.attente.d.initiative')
                ) : (
                  <span className="inline-flex items-center gap-1">
                    <Glyph name="check" /> {t('combat.pret.a.demarrer')}
                  </span>
                )}
              </span>
              <div className="ml-auto flex flex-wrap items-center gap-2">
                {needsInitiative && (
                  <button
                    type="button"
                    onClick={onRollAll}
                    disabled={rollingInit}
                    className="btn-secondary min-h-[44px] text-sm disabled:opacity-40"
                    title={t('combat.lancer.d20.dex.pour.toutes.les')}
                  >
                    {rollingInit ? (
                      <span className="inline-flex items-center gap-1">
                        <Glyph name="dice" /> {t('combat.lances')}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1">
                        <Glyph name="dice" /> {t('combat.tout.lancer')}
                      </span>
                    )}
                  </button>
                )}
                <button
                  type="button"
                  onClick={onAddMonster}
                  className="btn-secondary min-h-[44px] text-sm"
                >
                  {t('combat.monstre')}
                </button>
                <button
                  type="button"
                  onClick={onAddNpc}
                  className="btn-secondary min-h-[44px] text-sm"
                >
                  {t('combat.pnj')}
                </button>
                {canAddPlayer && (
                  <button
                    type="button"
                    onClick={onAddPlayer}
                    className="btn-secondary min-h-[44px] text-sm"
                  >
                    {t('combat.pj')}
                  </button>
                )}
                <button
                  type="button"
                  onClick={onNextTurn}
                  disabled={startDisabled}
                  className="btn-primary min-h-[44px] text-sm disabled:cursor-not-allowed disabled:opacity-40"
                  title={
                    needsInitiative
                      ? t('combat.tous.les.combattants.doivent.lancer')
                      : t('combat.demarrer.le.combat.tour.1')
                  }
                >
                  {t('combat.demarrer.le.combat')}
                </button>
              </div>
            </div>
          </div>
        )}

        {combatants.length === 0 ? (
          <div className="card p-4 sm:p-5">
            {/* The bench carries its encounter's name — a fresh fight is not an anonymous void */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-parchment-200 pb-3">
              <h2 className="font-display text-2xl font-bold leading-tight">{encounter.name}</h2>
              {status === 'setup' && (
                <span className="rounded-full bg-yellow-100 px-2.5 py-1 text-xs font-medium text-yellow-700">
                  {t('combat.preparation')}
                </span>
              )}
              {status === 'active' && (
                <span className="rounded-full bg-blood-600 px-2.5 py-1 font-mono text-xs font-semibold text-white">
                  {t('combat.tour', { round: encounter.round })}
                </span>
              )}
              {status === 'ended' && (
                <span className="rounded-full bg-parchment-200 px-2.5 py-1 text-xs font-medium text-ink-500">
                  {t('combat.terminee.tour', { round: encounter.round })}
                </span>
              )}
            </div>
            {/* Terminé SANS combattant : la scène n'a plus de panneau, la marque
                garde ici son contrôle — le MD reprend ou efface l'issue. */}
            {status === 'ended' && (
              <div className="pt-3">
                <OutcomePill outcome={encounter.outcome} editable={isGM} onEdit={onEditOutcome} />
              </div>
            )}
            <EmptyState
              icon={<Glyph name="masks" />}
              title={t('combat.aucun.combattant')}
              hint={
                isGM
                  ? t('combat.ajoute.des.monstres.et.des.personnages')
                  : t('combat.le.md.prepare.la.rencontre')
              }
            />
          </div>
        ) : (
          focused && (
            <div key={focused.id} className="stage-swap">
              <StagePanel
                encounter={encounter}
                combatant={focused}
                isCurrentTurn={isCurrentTurn}
                isGM={isGM}
                canSetInitiative={canSetInitiative(focused)}
                sheetPath={sheetPath(focused)}
                onPatch={onPatch}
                onDelete={onDelete}
                onSetInitiative={onSetInitiative}
                targetMode={targetMode}
                onApplyDamage={onApplyDamage}
                onFocus={onFocus}
                onOpenStatBlock={onOpenStatBlock}
                onEditOutcome={onEditOutcome}
                footer={stageFooter}
              />
            </div>
          )
        )}
      </div>

      {/* Docked stat block (desktop) — rolls feed the damage chip above */}
      {isGM && (
        <aside className="hidden lg:sticky lg:top-[calc(var(--app-header-h)+env(safe-area-inset-top)+0.75rem)] lg:block lg:max-h-[calc(100vh-var(--app-header-h)-env(safe-area-inset-top)-2rem)]">
          {statDock}
        </aside>
      )}
    </div>
  );
}
