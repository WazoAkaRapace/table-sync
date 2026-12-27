// déplacement pur depuis CharacterInventoryPage.tsx (ratchet R1) — les
// panneaux d'onglets (non-inventaire) et le contenu de l'onglet Inventaire.
// JSX VERBATIM (mêmes data-tuto, rôles, aria-labels) ; seule la colle change.
import type {
  CharacterInventory,
  ConcentrationCheck,
  InventoryEntry,
  LocationWeight,
  StorageLocation,
} from '@table-sync/shared';
import type { Dispatch, ReactNode, SetStateAction } from 'react';
import type { TFunction } from 'i18next';
import { EmptyState, ErrorMsg } from '../components/ui';
import { Glyph } from '../components/Glyph';
import CharacterDescriptionTab from './CharacterDescriptionTab';
import CharacterFeaturesTab from './CharacterFeaturesTab';
import CharacterMessagesTab from './CharacterMessagesTab';
import CharacterNotesTab from './CharacterNotesTab';
import CharacterSkillsTab from './CharacterSkillsTab';
import CharacterSpellsTab from './CharacterSpellsTab';
import CharacterStatsTab from './CharacterStatsTab';
import NpcPage from './NpcPage';
import { CategoryGroup } from './character/CategoryGroup';
import { type CoinMode, CoinPurse } from './character/CoinPurse';
import { LocationWeightBar } from './character/LocationWeightBar';
import { SurvivalPanel } from './character/SurvivalPanel';
import WeekCalendar from './character/WeekCalendar';
import { LOCATION_TYPE_ICON } from './character/types';
import type { CoinsState } from './character/types';
import type { SurvivalConsumeResult } from './character/survival-lib';
import type { CategoryGroupData } from './CharacterInventoryPage-lib';

type Character = CharacterInventory['character'];
type PushToast = (message: string, kind?: 'success' | 'error' | 'warn') => void;
type SetEntryId = Dispatch<SetStateAction<number | null>>;

export function SheetTabPanels(params: {
  activeTab: string;
  character: Character;
  charId: string | undefined;
  partyId: string | undefined;
  data: CharacterInventory;
  entries: InventoryEntry[];
  encumbrance: CharacterInventory['encumbrance'];
  canEdit: boolean;
  isGM: boolean;
  markLocalMutation: () => void;
  refreshInventory: () => Promise<void>;
  applySurvivalResult: (result: SurvivalConsumeResult) => void;
  pushToast: PushToast;
  setConcCheck: Dispatch<SetStateAction<ConcentrationCheck | null>>;
  setEffectsVersion: Dispatch<SetStateAction<number>>;
  baseAcNoEffects: number | null;
}) {
  const {
    activeTab,
    character,
    charId,
    partyId,
    data,
    entries,
    encumbrance,
    canEdit,
    isGM,
    markLocalMutation,
    refreshInventory,
    applySurvivalResult,
    pushToast,
    setConcCheck,
    setEffectsVersion,
    baseAcNoEffects,
  } = params;

  return (
    <>
      {/* ---------- Non-inventory tabs (rendered when selected) ---------- */}
      {activeTab === 'survival' && (
        <SurvivalPanel
          character={character}
          charId={Number(charId)}
          entries={data.entries}
          canEdit={canEdit}
          markLocalMutation={markLocalMutation}
          onSaved={refreshInventory}
          onApplied={applySurvivalResult}
          onError={(msg) => pushToast(msg, 'error')}
          onNotice={(msg) => pushToast(msg)}
          onConcentrationCheck={setConcCheck}
        />
      )}
      {activeTab === 'calendar' && (
        <WeekCalendar
          partyId={Number(partyId)}
          charId={Number(charId)}
          isGM={isGM}
          onError={(msg) => pushToast(msg, 'error')}
          onNotice={(msg) => pushToast(msg)}
        />
      )}
      {activeTab === 'stats' && (
        <CharacterStatsTab
          character={character}
          charId={Number(charId)}
          entries={entries}
          encumbrance={encumbrance}
          onSaved={refreshInventory}
          onError={(msg) => pushToast(msg, 'error')}
        />
      )}
      {activeTab === 'skills' && (
        <CharacterSkillsTab
          character={character}
          charId={Number(charId)}
          onSaved={refreshInventory}
          onError={(msg) => pushToast(msg, 'error')}
        />
      )}
      {activeTab === 'spells' && (
        <CharacterSpellsTab
          character={character}
          charId={Number(charId)}
          onSaved={refreshInventory}
          onError={(msg) => pushToast(msg, 'error')}
          onWarn={(msg) => pushToast(msg, 'warn')}
          onEffectsChanged={() => setEffectsVersion((v) => v + 1)}
          currentEffectiveAc={baseAcNoEffects ?? undefined}
          heldItems={data.entries}
        />
      )}
      {activeTab === 'features' && (
        <CharacterFeaturesTab
          character={character}
          charId={Number(charId)}
          partyId={partyId}
          onSaved={refreshInventory}
          onError={(msg) => pushToast(msg, 'error')}
        />
      )}
      {activeTab === 'description' && (
        <CharacterDescriptionTab
          character={character}
          charId={Number(charId)}
          onSaved={refreshInventory}
          onError={(msg) => pushToast(msg, 'error')}
        />
      )}
      {activeTab === 'npcs' && <NpcPage embedded />}
      {activeTab === 'notes' && (
        <CharacterNotesTab
          character={character}
          charId={Number(charId)}
          partyId={partyId}
          onSaved={refreshInventory}
          onError={(msg) => pushToast(msg, 'error')}
        />
      )}
      {activeTab === 'messages' && (
        <CharacterMessagesTab
          character={character}
          charId={Number(charId)}
          canModerate={isGM}
          onError={(msg) => pushToast(msg, 'error')}
        />
      )}
    </>
  );
}

export function InventoryTab(params: {
  locations: StorageLocation[];
  activeLocationResolvedId: number | null;
  locationWeights: CharacterInventory['locationWeights'];
  confirmDeleteLocationId: number | null;
  setConfirmDeleteLocationId: SetEntryId;
  setActiveLocationId: Dispatch<SetStateAction<number | null>>;
  canEdit: boolean;
  setTransferLocation: Dispatch<SetStateAction<StorageLocation | null>>;
  deleteLocation: (location: StorageLocation) => Promise<void>;
  setShowNewLocationModal: Dispatch<SetStateAction<boolean>>;
  isActiveCarried: boolean;
  activeLocationWeight: LocationWeight | undefined;
  error: string;
  dismissedError: string;
  dismissError: () => void;
  activeLocation: StorageLocation | undefined;
  entries: InventoryEntry[];
  grouped: CategoryGroupData[];
  character: Character;
  busyEntryIds: Set<number>;
  expandedId: number | null;
  flashEntryId: number | null;
  confirmDeleteId: number | null;
  setExpandedId: SetEntryId;
  stepQuantity: (entry: InventoryEntry, delta: number) => Promise<void>;
  setQuantity: (entry: InventoryEntry, raw: number) => Promise<void>;
  toggleEquipped: (entry: InventoryEntry) => Promise<void>;
  confirmDelete: (entry: InventoryEntry) => Promise<void>;
  cancelDelete: (entryId: number) => void;
  setTransferEntry: Dispatch<SetStateAction<InventoryEntry | null>>;
  moveEntryToLocation: (entry: InventoryEntry, locationId: number, qty: number) => Promise<void>;
  coins: CoinsState;
  setCoinGiveOpen: Dispatch<SetStateAction<boolean>>;
  setCoinExchange: Dispatch<SetStateAction<CoinMode | null>>;
  adjustCoin: (field: keyof CoinsState, delta: 1 | -1) => void;
  catalogContent: ReactNode;
  t: TFunction;
}) {
  const {
    locations,
    activeLocationResolvedId,
    locationWeights,
    confirmDeleteLocationId,
    setConfirmDeleteLocationId,
    setActiveLocationId,
    canEdit,
    setTransferLocation,
    deleteLocation,
    setShowNewLocationModal,
    isActiveCarried,
    activeLocationWeight,
    error,
    dismissedError,
    dismissError,
    activeLocation,
    entries,
    grouped,
    character,
    busyEntryIds,
    expandedId,
    flashEntryId,
    confirmDeleteId,
    setExpandedId,
    stepQuantity,
    setQuantity,
    toggleEquipped,
    confirmDelete,
    cancelDelete,
    setTransferEntry,
    moveEntryToLocation,
    coins,
    setCoinGiveOpen,
    setCoinExchange,
    adjustCoin,
    catalogContent,
    t,
  } = params;

  return (
    <>
      {/* ---------- Storage location tabs ---------- */}
      <div className="-mx-4 px-4 sm:mx-0 sm:px-0" data-tuto="inv-rangs">
        <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
          {locations.map((loc) => {
            const isActive = loc.id === activeLocationResolvedId;
            const lw = locationWeights.find((w) => w.locationId === loc.id);
            const pct = lw ? Math.round(lw.pct) : 0;
            const isConfirming = confirmDeleteLocationId === loc.id;
            return (
              <div key={loc.id} className="flex items-center shrink-0">
                <button
                  type="button"
                  onClick={() => setActiveLocationId(loc.id)}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-sm font-medium whitespace-nowrap transition-colors ${
                    isActive
                      ? 'bg-blood-600 text-white'
                      : 'bg-parchment-200 text-ink-700 hover:bg-parchment-300'
                  }`}
                  aria-pressed={isActive}
                >
                  <Glyph name={LOCATION_TYPE_ICON[loc.type]} />
                  <span>{loc.name}</span>
                  <span
                    className={`text-xs px-1.5 py-0.5 rounded-full ${
                      isActive ? 'bg-white/25' : 'bg-parchment-100 text-ink-500'
                    }`}
                  >
                    {pct}%
                  </span>
                </button>
                {/* Give-container + delete buttons for non-carried locations.
                          « Transférer à… » n'existe que pour les conteneurs
                          (loc.type === 'container') — même gabarit que la
                          suppression voisine, visible au doigt, jamais hover-only. */}
                {loc.type === 'container' && isActive && canEdit && (
                  <button
                    type="button"
                    onClick={() => setTransferLocation(loc)}
                    className="ml-1 w-7 h-7 rounded-full flex items-center justify-center text-sm bg-parchment-200 text-ink-500 hover:bg-parchment-300 hover:text-ink-700 transition-colors shrink-0"
                    aria-label={t('inv.transferer.conteneur.name', { name: loc.name })}
                    title={t('inv.transferer.conteneur.name', { name: loc.name })}
                  >
                    ↗
                  </button>
                )}
                {/* Delete button for non-carried locations */}
                {loc.type !== 'carried' && isActive && canEdit && (
                  <button
                    type="button"
                    onClick={() => {
                      if (isConfirming) {
                        deleteLocation(loc);
                      } else {
                        setConfirmDeleteLocationId(loc.id);
                        setTimeout(() => setConfirmDeleteLocationId(null), 4000);
                      }
                    }}
                    onBlur={() => setConfirmDeleteLocationId(null)}
                    className={`ml-1 w-7 h-7 rounded-full flex items-center justify-center text-sm transition-colors ${
                      isConfirming
                        ? 'bg-red-600 text-white hover:brightness-90'
                        : 'bg-parchment-200 text-ink-500 hover:bg-red-100 hover:text-red-700'
                    }`}
                    aria-label={
                      isConfirming
                        ? t('inv.confirmer.la.suppression.de.name', { name: loc.name })
                        : t('inv.supprimer.name', { name: loc.name })
                    }
                    title={isConfirming ? t('inv.confirmer') : t('inv.supprimer.ce.transport')}
                  >
                    {isConfirming ? <Glyph name="check" /> : <Glyph name="trash" />}
                  </button>
                )}
              </div>
            );
          })}
          {/* Add new transport */}
          {canEdit && (
            <button
              type="button"
              onClick={() => setShowNewLocationModal(true)}
              className="shrink-0 flex items-center gap-1 px-3 py-1.5 rounded-full text-sm font-medium border border-dashed border-parchment-300 text-ink-500 hover:border-blood-400 hover:text-blood-500 transition-colors"
              aria-label={t('inv.ajouter.un.transport')}
              title={t('inv.ajouter.un.transport')}
            >
              <span aria-hidden="true">+</span> {t('inv.transport')}
            </button>
          )}
        </div>

        {/* Per-location weight bar (non-carried only — carried uses the header bar) */}
        {!isActiveCarried &&
          activeLocationWeight &&
          activeLocationWeight.maxCapacityKg !== null && (
            <LocationWeightBar weight={activeLocationWeight} />
          )}
      </div>

      {/* Error toast (non-blocking) */}
      {error && error !== dismissedError && (
        <div className="flex items-start justify-between gap-3">
          <ErrorMsg message={error} />
          <button
            type="button"
            onClick={dismissError}
            className="btn-ghost text-ink-500 text-sm shrink-0"
            aria-label={t('inv.fermer.l.erreur')}
          >
            <Glyph name="close" />
          </button>
        </div>
      )}

      {/* Two-column layout: backpack (3fr) + catalog (2fr) on desktop */}
      <div className="grid gap-4 lg:grid-cols-[3fr_2fr]">
        {/* ---------- LEFT: inventory grouped by category ---------- */}
        <section className="space-y-3" data-tuto="inv-sac">
          <h2 className="section-title">
            {activeLocation ? activeLocation.name : t('inv.sac.a.dos')}{' '}
            <span className="text-ink-400 text-sm font-normal">({entries.length})</span>
          </h2>

          {entries.length === 0 ? (
            <div className="card p-4">
              <EmptyState
                icon={
                  isActiveCarried ? (
                    <Glyph name="pack" />
                  ) : (
                    <Glyph name={LOCATION_TYPE_ICON[activeLocation?.type ?? 'carried']} />
                  )
                }
                title={isActiveCarried ? t('inv.sac.a.dos.vide') : t('inv.aucun.objet.ici')}
                hint={t('inv.appuie.sur.ajouter')}
              />
            </div>
          ) : (
            <div className="space-y-3">
              {grouped.map((group) => (
                <CategoryGroup
                  key={group.category}
                  category={group.category}
                  entries={group.entries}
                  character={character}
                  busyEntryIds={busyEntryIds}
                  expandedId={expandedId}
                  flashEntryId={flashEntryId}
                  confirmDeleteId={confirmDeleteId}
                  locations={locations}
                  activeLocationId={activeLocationResolvedId}
                  canEdit={canEdit}
                  onToggleExpand={(id) => setExpandedId(expandedId === id ? null : id)}
                  onStep={stepQuantity}
                  onSetQuantity={setQuantity}
                  onToggleEquipped={toggleEquipped}
                  onConfirmDelete={confirmDelete}
                  onCancelDelete={cancelDelete}
                  onTransfer={(entry) => setTransferEntry(entry)}
                  onMoveLocation={moveEntryToLocation}
                />
              ))}
            </div>
          )}
        </section>

        {/* ---------- RIGHT: catalog (desktop only — mobile uses FAB + bottom sheet) ---------- */}
        <section className="hidden lg:block space-y-3" data-tuto="inv-catalogue">
          <h2 className="section-title">{t('inv.catalogue')}</h2>
          {catalogContent}
        </section>
      </div>

      {/* ---------- Coin purse (figures at rest, transactions via the modal) ---------- */}
      <section className="card p-4 sm:p-5">
        <CoinPurse
          coins={coins}
          readOnly={!canEdit}
          onOpenExchange={(mode) => {
            if (mode === 'give') setCoinGiveOpen(true);
            else setCoinExchange(mode);
          }}
          onAdjust={adjustCoin}
        />
      </section>
    </>
  );
}
