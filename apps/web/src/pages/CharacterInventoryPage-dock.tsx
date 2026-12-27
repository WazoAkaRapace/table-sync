// déplacement pur depuis CharacterInventoryPage.tsx (ratchet R1) — le dock
// mobile de la fiche (carte de combat, barre d'onglets, cadran « Plus »).
// JSX VERBATIM (mêmes data-tuto, rôles, aria-labels) ; seule la colle change.
import type { QueryClient } from '@tanstack/react-query';
import type { Dispatch, SetStateAction } from 'react';
import { useState } from 'react';
import type { TFunction } from 'i18next';
import { Link } from 'react-router-dom';
import api from '../api';
import { invalidateCombat } from '../combatLive';
import { Glyph } from '../components/Glyph';
import { UnreadBadge } from '../useMessagesUnread';
import { CHARACTER_TABS, type CharacterTab } from './character/SheetTabBar';
import type { HubCombat } from './CharacterInventoryPage-lib';

export function SheetDock(params: {
  hubCombat: HubCombat | null;
  hubInitOpen: boolean;
  setHubInitOpen: Dispatch<SetStateAction<boolean>>;
  endingTurn: boolean;
  endMyTurn: () => Promise<void>;
  dockPrimaryList: CharacterTab[];
  activeTab: CharacterTab;
  setActiveTab: (tab: CharacterTab) => void;
  moreOpen: boolean;
  setMoreOpen: Dispatch<SetStateAction<boolean>>;
  messagesUnread: number;
  queryClient: QueryClient;
  partyId: string | undefined;
  refreshInventory: () => Promise<void>;
  t: TFunction;
}) {
  const {
    hubCombat,
    hubInitOpen,
    setHubInitOpen,
    endingTurn,
    endMyTurn,
    dockPrimaryList,
    activeTab,
    setActiveTab,
    moreOpen,
    setMoreOpen,
    messagesUnread,
    queryClient,
    partyId,
    refreshInventory,
    t,
  } = params;
  const [hubInitInput, setHubInitInput] = useState('');
  const [hubInitError, setHubInitError] = useState(false);

  return (
    <>
      {/* ---------- Tab navigation — floating mobile dock with sliding indicator ---------- */}
      <div className="vv-anchor lg:hidden fixed bottom-[calc(1rem+env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2 z-30 max-w-[calc(100vw-2rem)]">
        {/* Combat status card — always visible, attached to the top of the dock.
            Initiative pending: expands inline with input + dice.
            Le rentré sous la pilule reste ≤ ~2px : l'anneau du hub central
            affleure le bord haut de la pilule, un rentré plus profond fait
            passer la carte SOUS le hub (jonction cassée, vu sur mobile). */}
        {hubCombat?.needsInitiative && hubCombat.myCombatantId ? (
          <div
            className={`mb-[-1px] mx-auto w-fit max-w-full rounded-t-xl rounded-b-md shadow-md border border-b-0 overflow-hidden transition-all duration-300 bg-yellow-400 border-yellow-500 ${
              hubInitOpen ? 'max-h-44' : 'max-h-12'
            }`}
          >
            <button
              type="button"
              onClick={() => setHubInitOpen((o) => !o)}
              className="block w-full px-3 min-h-11 py-2 text-xs font-semibold text-ink-900"
              aria-expanded={hubInitOpen}
            >
              <Glyph name="dice" /> {t('inv.lance.ton.initiative')}
            </button>
            {hubInitOpen && (
              <>
                <div className="px-3 pb-2 pt-1 flex items-center gap-2 bg-yellow-50 border-t border-yellow-300">
                  <input
                    type="number"
                    min={1}
                    max={40}
                    value={hubInitInput}
                    onChange={(e) => {
                      setHubInitInput(e.target.value);
                      if (hubInitError) setHubInitError(false);
                    }}
                    placeholder="—"
                    className="input input-compact text-sm py-1"
                    autoFocus
                    aria-label={t('inv.ton.initiative')}
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      const v = parseInt(hubInitInput, 10);
                      if (Number.isNaN(v)) return;
                      try {
                        await api.patch(
                          `/api/encounters/${hubCombat.encounterId}/combatants/${hubCombat.myCombatantId}/initiative`,
                          { initiative: v },
                        );
                        setHubInitOpen(false);
                        setHubInitInput('');
                        setHubInitError(false);
                        // The combat:change echo is suppressed server-side for the
                        // actor, so the hub card would keep asking for initiative.
                        // Bump the refresh counter to reload the combat status now.
                        invalidateCombat(queryClient, partyId);
                        await refreshInventory();
                      } catch {
                        setHubInitError(true);
                      }
                    }}
                    className="btn-primary text-xs px-3 min-h-11 py-2"
                  >
                    OK
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const roll = Math.floor(Math.random() * 20) + 1;
                      setHubInitInput(String(roll + hubCombat.initiativeBonus));
                      if (hubInitError) setHubInitError(false);
                    }}
                    className="btn-secondary text-xs px-2 min-h-11 min-w-11 py-2"
                    title={t('inv.d20.hubcombat.initiativebonu.dex', {
                      initiativeBonus: hubCombat.initiativeBonus,
                    })}
                  >
                    <Glyph name="dice" />
                  </button>
                </div>
                {hubInitError && (
                  <p className="px-3 pb-2 text-xs text-red-700" role="alert">
                    {t('inv.echec.de.l.enregistrement.reessaie')}
                  </p>
                )}
              </>
            )}
          </div>
        ) : hubCombat?.isMyTurn ? (
          // Your turn: the announce card becomes the action card — the card
          // that opens the turn closes it (header + body grammar mirrors the
          // initiative card above). One tap ends the turn; the link keeps the
          // path to the full tracker. combat-turn-banner : l'étendard — la
          // carte se déroule depuis le dock, le titre se tamponne, puis le
          // corps bat en rythme cardiaque (synchrone du halo).
          <div className="combat-turn-banner relative mb-[-1px] mx-auto w-fit max-w-full rounded-t-xl rounded-b-md shadow-md border border-b-0 bg-blood-600 border-blood-700 combat-turn-glow">
            <div className="combat-turn-stamp relative px-3 py-1.5 text-xs font-bold text-white text-center">
              <Glyph name="combat" /> {t('inv.a.toi.de.jouer')}
            </div>
            <div className="flex items-center gap-2 px-2 py-1.5 bg-parchment-50 border-t border-blood-300">
              <button
                type="button"
                onClick={endMyTurn}
                disabled={endingTurn}
                className="btn-primary relative overflow-hidden min-h-[44px] flex-1 px-4 text-sm whitespace-nowrap"
                aria-label={t('inv.terminer.mon.tour.passer.au.combattant')}
              >
                <span className="inline-flex items-center gap-1">
                  <Glyph name="check" /> {t('inv.j.ai.fini.mon.tour')}
                </span>
                <span className="btn-sheen" aria-hidden="true" />
              </button>
              <Link
                to={`/party/${hubCombat.partyId}/combat?enc=${hubCombat.encounterId}`}
                className="btn-secondary min-h-[44px] px-3 text-xs whitespace-nowrap"
              >
                {t('inv.voir.le.combat')}
              </Link>
            </div>
          </div>
        ) : (
          hubCombat && (
            <Link
              to={`/party/${hubCombat.partyId}/combat?enc=${hubCombat.encounterId}`}
              className="relative block mb-[-1px] mx-auto w-fit max-w-full px-3 py-1.5 rounded-t-xl rounded-b-md text-xs font-semibold shadow-md border border-b-0 transition-colors bg-night-900 text-night-100 border-night-700"
              aria-label={t('inv.combat.en.cours.ouvrir.le.traqueur')}
            >
              {hubCombat.currentCombatantName ? (
                <span className="inline-flex items-center gap-1">
                  <Glyph name="combat" /> {hubCombat.currentCombatantName}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1">
                  <Glyph name="combat" /> {t('inv.combat.en.preparation')}
                </span>
              )}
            </Link>
          )
        )}
        {(() => {
          const dockPrimary = dockPrimaryList;
          const primaries = dockPrimary.map((k) => CHARACTER_TABS.find((t) => t.key === k)!);
          const left = primaries.slice(0, 2);
          const right = primaries.slice(2);
          const secondary = CHARACTER_TABS.find(
            (t) => t.key === activeTab && !dockPrimary.includes(t.key),
          );
          // Flex order: [slot][slot][hub][slot][slot] — equal 56px blocks with
          // 4px gaps after an 8px padding. The hub occupies visual slot 2, so
          // right-side tabs skip it; the indicator slides behind the hub only
          // when a secondary tab is selected.
          const activeIdx = primaries.findIndex((p) => p.key === activeTab);
          const indicatorIdx = activeIdx === -1 ? 2 : activeIdx <= 1 ? activeIdx : activeIdx + 1;
          const slot = (tab: (typeof primaries)[number]) => {
            const active = activeTab === tab.key;
            return (
              <button
                type="button"
                key={tab.key}
                onClick={() => setActiveTab(tab.key)}
                className={`relative z-10 flex flex-col items-center justify-center gap-0.5 w-14 h-11 rounded-full transition-[color,transform] duration-200 active:scale-95 whitespace-nowrap ${
                  active ? 'text-white' : 'text-ink-400 hover:text-ink-700'
                }`}
                aria-pressed={active}
                aria-label={t(tab.label)}
              >
                <span className="text-lg leading-none" aria-hidden="true">
                  {tab.icon}
                </span>
                <span className="text-[10px] font-medium leading-none">
                  {tab.short ? t(tab.short) : t(tab.label)}
                </span>
              </button>
            );
          };
          return (
            <div
              className={`dock-rise relative flex items-center gap-1 bg-raised/95 backdrop-blur rounded-full shadow-xl border border-parchment-200 px-2 py-1.5 ${
                hubCombat?.isMyTurn ? 'combat-turn-glow' : ''
              }`}
              data-tuto="dock"
            >
              {/* Sliding active indicator — 8px padding + 60px per block */}
              <span
                className="dock-indicator absolute top-1 bottom-1 left-2 w-14 rounded-full bg-blood-600 shadow-sm"
                style={{ transform: `translateX(${indicatorIdx * 60}px)` }}
                aria-hidden="true"
              />
              {left.map(slot)}
              {/* Center: expandable button — doubles as the combat indicator */}
              <button
                type="button"
                onClick={() => setMoreOpen((o) => !o)}
                data-tuto="dock-hub"
                className={`hub-button relative z-10 mx-1 -my-3 w-12 h-12 shrink-0 rounded-full shadow-lg flex items-center justify-center text-xl leading-none active:scale-90 border-4 border-parchment-50 ${
                  moreOpen
                    ? 'bg-night-900 rotate-90 text-white'
                    : hubCombat?.isMyTurn
                      ? 'bg-blood-700 text-white'
                      : hubCombat?.needsInitiative
                        ? 'bg-yellow-500 text-ink-900 shadow-[0_0_0_3px_rgba(var(--glow-gold),0.5),0_0_18px_rgba(var(--glow-gold),0.5)]'
                        : hubCombat
                          ? 'bg-blood-600 text-white shadow-[0_0_0_2px_rgba(var(--glow-blood),0.3),0_0_12px_rgba(var(--glow-blood),0.25)]'
                          : 'bg-blood-600 hover:bg-blood-700 text-white'
                }`}
                aria-expanded={moreOpen}
                aria-label={
                  hubCombat
                    ? t('inv.hub.combat.en.cours')
                    : moreOpen
                      ? t('inv.hub.fermer.les.autres.onglets')
                      : t('inv.hub.autres.onglets')
                }
              >
                <span
                  key={moreOpen ? 'x' : hubCombat ? 'combat' : secondary ? secondary.key : 'menu'}
                  className="icon-swap"
                  aria-hidden="true"
                >
                  {moreOpen ? (
                    <Glyph name="close" />
                  ) : hubCombat ? (
                    <Glyph name="combat" />
                  ) : secondary ? (
                    secondary.icon
                  ) : (
                    <Glyph name="list" />
                  )}
                </span>
                {/* Non-lus de correspondance : la pastille vit sur le hub, seul
                    bouton toujours visible — même combattant, même anneau. */}
                {messagesUnread > 0 && (
                  <UnreadBadge
                    count={messagesUnread}
                    label={t('msgs.non.lus', { n: messagesUnread })}
                    className="absolute top-0 right-0"
                  />
                )}
              </button>
              {right.map(slot)}
            </div>
          );
        })()}
      </div>

      {/* Expanding dial: scrim + secondary tab stack above the center button,
          with the same sliding indicator (vertical) behind the active tab */}
      {moreOpen && (
        <>
          <div
            className="vv-anchor scrim-fade lg:hidden fixed inset-0 z-40 bg-black/40"
            onClick={() => setMoreOpen(false)}
          />
          {(() => {
            const secondaryTabs = CHARACTER_TABS.filter((t) => !dockPrimaryList.includes(t.key));
            const activeIdx = secondaryTabs.findIndex((t) => t.key === activeTab);
            // Compact 2-column grid anchored just above the dock — stays in
            // thumb reach. Cells are w-36 (144px) + 8px gaps; with an ODD
            // count the last item spans both columns (296px). No highlight
            // when a dock tab is active.
            const indPos = (idx: number) => {
              const row = Math.floor(idx / 2);
              const span = secondaryTabs.length % 2 === 1 && idx === secondaryTabs.length - 1;
              return {
                x: span ? 0 : (idx % 2) * 152,
                y: row * 48,
                w: span ? 296 : 144,
              };
            };
            const p = activeIdx >= 0 ? indPos(activeIdx) : null;
            return (
              <div className="vv-anchor lg:hidden fixed z-50 bottom-[calc(6rem+env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2">
                <div className="w-[296px] grid grid-cols-2 gap-2">
                  {p && (
                    <span
                      className="dock-indicator absolute top-0 left-0 h-10 rounded-full bg-blood-600 shadow-sm"
                      style={{ width: p.w, transform: `translate(${p.x}px, ${p.y}px)` }}
                      aria-hidden="true"
                    />
                  )}
                  {secondaryTabs.map((tab, i) => {
                    const active = activeTab === tab.key;
                    const span = secondaryTabs.length % 2 === 1 && i === secondaryTabs.length - 1;
                    return (
                      <button
                        type="button"
                        key={tab.key}
                        onClick={() => {
                          setActiveTab(tab.key);
                          setMoreOpen(false);
                        }}
                        className={`dial-item relative z-10 ${span ? 'col-span-2 w-full' : 'w-36'} h-10 flex items-center justify-center gap-2 rounded-full border shadow-lg text-sm font-medium whitespace-nowrap transition-[color,border-color,background-color] duration-200 active:scale-95 ${
                          active
                            ? 'bg-transparent text-white border-blood-700'
                            : 'bg-raised text-ink-700 border-parchment-200 hover:border-blood-400'
                        }`}
                        style={{ animationDelay: `${i * 30}ms` }}
                      >
                        <span className="text-lg leading-none" aria-hidden="true">
                          {tab.icon}
                        </span>
                        {t(tab.label)}
                        {tab.key === 'messages' && messagesUnread > 0 && (
                          <UnreadBadge
                            count={messagesUnread}
                            label={t('msgs.non.lus', { n: messagesUnread })}
                          />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })()}
        </>
      )}
    </>
  );
}
