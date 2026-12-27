import type {
  CharacterInventory,
  ConcentrationCheck,
  InventoryEntry,
  LocationWeight,
  StorageLocation,
} from '@table-sync/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useParams, useSearchParams } from 'react-router-dom';
import api from '../api';
import { useAuth } from '../auth';
import CharacterStateBand from '../components/CharacterStateBand';
import ConcentrationAlert from '../components/ConcentrationAlert';
import InitiativeStrip from '../components/InitiativeStrip';
import { ErrorMsg, SkeletonCard, SkeletonRegion, SkeletonRow, ToastStack } from '../components/ui';
import { useOwnEchoGuard, useSync } from '../sync';
import { useMessagesUnread } from '../useMessagesUnread';
import { usePartyRole } from '../usePartyRole';
import { CatalogSearch } from './character/CatalogSearch';
import { type CoinMode } from './character/CoinPurse';
import { CHARACTER_TABS, type CharacterTab, SheetTabBar } from './character/SheetTabBar';
import { apiError, type CoinsState } from './character/types';
import {
  useInventoryToasts,
  useSheetSync,
  useInventorySyncEvents,
  useCatalogSearch,
  useSheetDerivations,
  computeDockTabs,
} from './CharacterInventoryPage-hooks';
import {
  useInventoryMutations,
  useInventoryCache,
  useEntryActions,
  useItemCreator,
  useLocationActions,
  useCoinActions,
} from './CharacterInventoryPage-actions';
import { useSheetCombat } from './CharacterInventoryPage-combat';
import { SheetDock } from './CharacterInventoryPage-dock';
import { SheetTabPanels, InventoryTab } from './CharacterInventoryPage-panels';
import { ItemCreatorModal, SheetModals } from './CharacterInventoryPage-modals';
import { TutorialHost, tutorialPending } from './CharacterInventoryPage-lib';
// ---------- Main component ----------

export default function CharacterInventoryPage() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { partyId, charId } = useParams<{ partyId: string; charId: string }>();
  const queryClient = useQueryClient();
  // Visite guidée : évalué au montage (avant les gardes de rendu — règle des
  // hooks). Si une visite reste possible, TutorialHost (joyride, ~75 KB) se
  // charge en chunk paresseux ; sinon les joueurs établis ne le téléchargent
  // jamais.
  const [tutorialMaybePending] = useState(tutorialPending);

  // ---------- Inventory / character state (react-query) ----------
  // ['inventory', charId] is the single source of truth for the sheet: every
  // mutation and every WS sync event invalidates it. Structural sharing keeps
  // `data` referentially stable across refetches when the payload is deep-equal
  // — the old JSON.stringify diff guard, for free.
  const inventoryQuery = useQuery({
    queryKey: ['inventory', Number(charId)],
    enabled: !!charId,
    queryFn: async () => {
      const res = await api.get<CharacterInventory>(`/api/characters/${charId}/inventory`);
      return res.data;
    },
  });
  const data = inventoryQuery.data ?? null;
  const loading = inventoryQuery.isPending;
  const error = inventoryQuery.error
    ? apiError(inventoryQuery.error, t('inv.impossible.de.charger.l.inventaire'))
    : '';
  // The in-tab banner is dismissible; remembering WHICH message was dismissed
  // re-arms it automatically when a different error lands.
  const [dismissedError, setDismissedError] = useState('');

  // Party role: the GM can edit any sheet in their party (mirrors the
  // server's isPartyGM check) — hook partagé, l'entrée ['party-role'] n'a
  // qu'une forme pour tous ses lecteurs
  const gmQuery = usePartyRole(partyId ? Number(partyId) : null);
  const isGM = gmQuery.data?.isGM ?? false;

  // Correspondance secrète : pastille de non-lus pour CE personnage (hub
  // mobile, onglet desktop, grille du hub) — hook avant les gardes de rendu.
  const messagesUnreadQuery = useMessagesUnread(partyId ? Number(partyId) : null);
  const messagesUnread = messagesUnreadQuery.data?.byCharacter[String(charId)] ?? 0;

  // Inline-editable character name lives in the state band; the portage
  // multiplier too (a derived stat of the encumbrance line).
  const { toasts, pushToast, dismissToast } = useInventoryToasts();

  // Row highlight (flash newly added/changed rows)
  const [flashEntryId, setFlashEntryId] = useState<number | null>(null);
  // Signal « les effets de sort ont changé » (POST/DELETE) : le bandeau d'état
  // lit ses effets depuis un état LOCAL (hors react-query) — son propre écho
  // WS est supprimé par l'anti-écho, ce compteur est le seul chemin qui le
  // réveille après UN CAST DEPUIS CETTE PAGE (bug CA périmée, Agathys).
  const [effectsVersion, setEffectsVersion] = useState(0);

  // Expanded entries (show description + actions)
  const [expandedId, setExpandedId] = useState<number | null>(null);

  // Confirm-delete state (per entry)
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const confirmDeleteTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Coin purse (display draft; transactions go through the coin modal)
  const [coins, setCoins] = useState<CoinsState>({
    copper: 0,
    silver: 0,
    electrum: 0,
    gold: 0,
    platinum: 0,
  });
  // The coin modal's open door: 'gain' | 'spend' — null = closed ('set' only via chips)
  const [coinExchange, setCoinExchange] = useState<CoinMode | null>(null);
  // « Donner à… » — its own sheet (transfer between characters, not a purse write)
  const [coinGiveOpen, setCoinGiveOpen] = useState(false);

  // Catalog (in bottom-sheet on mobile, right column on desktop)
  const [catalogOpen, setCatalogOpen] = useState(false); // mobile sheet
  const [moreOpen, setMoreOpen] = useState(false); // mobile « Plus » tabs sheet
  const [addingItemId, setAddingItemId] = useState<number | null>(null);

  // Transfer modal
  const [transferEntry, setTransferEntry] = useState<InventoryEntry | null>(null);
  // Container transfer modal (« Transférer à… » on a container location tab)
  const [transferLocation, setTransferLocation] = useState<StorageLocation | null>(null);

  // Storage locations: active tab + new-transport modal
  const [activeLocationId, setActiveLocationId] = useState<number | null>(null);
  const [showNewLocationModal, setShowNewLocationModal] = useState(false);
  // Confirm-delete location (per location id)
  const [confirmDeleteLocationId, setConfirmDeleteLocationId] = useState<number | null>(null);

  // Active tab — the fiche opens on state (Survie), not on the bag
  const [activeTab, setActiveTab] = useState<CharacterTab>('survival');
  // Concentration save popup — page-level because the state band's HP quick-edit
  // (pinned above EVERY tab) must surface it wherever the player stands.
  const [concCheck, setConcCheck] = useState<ConcentrationCheck | null>(null);
  useSheetSync(data, setCoins, setActiveLocationId);

  // ---------- Real-time sync: WS events invalidate the sheet query ----------
  const { markLocalMutation } = useSync();
  const currentCharId = Number(charId);
  const currentPartyId = Number(partyId);
  // Anti-double « propre écho » : voir useOwnEchoGuard (sync.tsx) —
  // refreshInventory tamponne, le propre écho character:change ne fait pas
  // retélécharger la fiche de l'onglet agissant (les autres écrans du MD
  // suivent toujours).
  const ownEcho = useOwnEchoGuard();

  useInventorySyncEvents({ currentPartyId, currentCharId, queryClient, pushToast, t, ownEcho });

  // ---------- Debounced catalog search + catalogue paginé ----------
  const {
    catalogSearch,
    setCatalogSearch,
    catalogCategory,
    setCatalogCategory,
    catalogRarity,
    setCatalogRarity,
    catalogItems,
    catalogTotal,
    catalogLoading,
    catalogOffset,
    catalogQuery,
  } = useCatalogSearch(partyId);

  // ---------- Mutations ----------
  // All writes go through useMutation; success paths invalidate ['inventory']
  // (refreshInventory below) while toasts keep the err.response?.data?.error
  // message priority via apiError().
  const {
    busyEntryIds,
    patchEntryMutation,
    deleteEntryMutation,
    addCatalogItemMutation,
    createLocationMutation,
    deleteLocationMutation,
    saveCoinsMutation,
    withBusy,
  } = useInventoryMutations(charId, markLocalMutation);

  // Every write path funnels here: invalidate the sheet query (active
  // observers refetch immediately) and flash the touched row when asked.
  // Tamponne l'anti-double écho (voir le useSyncEvent ci-dessus).
  const refreshInventory = useCallback(
    async (flashId?: number) => {
      if (!charId) return;
      ownEcho.stamp();
      if (flashId !== undefined) {
        setFlashEntryId(flashId);
        setTimeout(() => setFlashEntryId(null), 1200);
      }
      await queryClient.invalidateQueries({ queryKey: ['inventory', Number(charId)] });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- ownEcho is a stable ref object (useOwnEchoGuard); `.stamp` is listed by name, the object identity must not re-create the callback every render.
    [charId, queryClient, ownEcho.stamp],
  );

  const { applyEntryChange, applySurvivalResult } = useInventoryCache(charId, queryClient);
  const flashEntry = useCallback((entryId: number) => {
    setFlashEntryId(entryId);
    setTimeout(() => setFlashEntryId(null), 1200);
  }, []);

  const { stepQuantity, setQuantity, confirmDelete, cancelDelete, toggleEquipped, addFromCatalog } =
    useEntryActions({
      patchEntryMutation,
      deleteEntryMutation,
      addCatalogItemMutation,
      withBusy,
      markLocalMutation,
      applyEntryChange,
      flashEntry,
      pushToast,
      t,
      setConfirmDeleteId,
      confirmDeleteTimer,
      setExpandedId,
      expandedId,
      setAddingItemId,
      activeLocationId,
    });

  const {
    createItemOpen,
    setCreateItemOpen,
    createItemName,
    setCreateItemName,
    createItemCategory,
    setCreateItemCategory,
    createItemWeight,
    setCreateItemWeight,
    createItemDesc,
    setCreateItemDesc,
    createItemImage,
    setCreateItemImage,
    createItemWeapon,
    setCreateItemWeapon,
    createItemArmor,
    setCreateItemArmor,
    creatingItem,
    openItemCreator,
    submitCreateItem,
  } = useItemCreator({ partyId, queryClient, pushToast, t, addFromCatalog, setCatalogOpen });

  const { createLocation, deleteLocation, moveEntryToLocation } = useLocationActions({
    data,
    createLocationMutation,
    deleteLocationMutation,
    patchEntryMutation,
    markLocalMutation,
    refreshInventory,
    pushToast,
    t,
    setActiveLocationId,
    setShowNewLocationModal,
    setConfirmDeleteLocationId,
    withBusy,
    applyEntryChange,
    flashEntry,
  });

  const { savePurse, adjustCoin } = useCoinActions({
    saveCoinsMutation,
    markLocalMutation,
    refreshInventory,
    pushToast,
    t,
    coins,
    setCoins,
    setCoinExchange,
  });

  const dismissError = () => setDismissedError(error);

  const {
    hubCombat,
    railExit,
    railWrapRef,
    baseAcNoEffects,
    endingTurn,
    endMyTurn,
    hubInitOpen,
    setHubInitOpen,
  } = useSheetCombat({ queryClient, partyId, charId, user, data, pushToast, t });

  // Lien profond des notifications push : `?tab=…` (tour de jeu → Survie)
  // sélectionne l'onglet, `?combat=init` (lance ton initiative) déploie la
  // carte d'initiative du dock. Les paramètres sont retirés après lecture —
  // un clic ultérieur sur une notification doit pouvoir re-naviguer même si
  // la fiche est déjà ouverte (le SW compare aussi la query string).
  const [searchParams, setSearchParams] = useSearchParams();
  useEffect(() => {
    const tab = searchParams.get('tab');
    if (tab && CHARACTER_TABS.some((t) => t.key === tab)) {
      setActiveTab(tab as CharacterTab);
      window.scrollTo(0, 0);
    }
    if (searchParams.get('combat') === 'init') setHubInitOpen(true);
    if (tab || searchParams.get('combat')) {
      searchParams.delete('tab');
      searchParams.delete('combat');
      setSearchParams(searchParams, { replace: true });
    }
  }, [searchParams, setSearchParams, setHubInitOpen]);

  const { locations, activeLocation, activeLocationResolvedId, entries, grouped } =
    useSheetDerivations(data, activeLocationId);

  // ---------- Render guards ----------
  if (loading)
    return (
      // Fantôme du sac à dos : la carte bourse puis les rangées d'objets —
      // le squelette reste sous la garde de rendu, les hooks vivent au-dessus.
      <SkeletonRegion label={t('inv.chargement.du.sac.a.dos')} className="space-y-4">
        <SkeletonCard lines={2} />
        <div>
          <SkeletonRow />
          <SkeletonRow />
          <SkeletonRow />
          <SkeletonRow />
        </div>
      </SkeletonRegion>
    );
  if (error && !data) return <ErrorMsg message={error} />;
  if (!data) return <ErrorMsg message={t('inv.personnage.introuvable')} />;

  const { character, encumbrance, locationWeights } = data;

  // Only the sheet owner or the party GM can edit (the API enforces the same rule)
  const canEdit = data.character.ownerId === user?.id || isGM;

  const { dockPrimaryList } = computeDockTabs(character);

  const isActiveCarried = activeLocation?.type === 'carried';

  // Active location's weight info (for the per-location bar)
  const activeLocationWeight: LocationWeight | undefined = locationWeights.find(
    (lw) => lw.locationId === activeLocationResolvedId,
  );

  // Catalog content (shared between desktop column and mobile bottom-sheet)
  const catalogContent = (
    <CatalogSearch
      search={catalogSearch}
      setSearch={setCatalogSearch}
      category={catalogCategory}
      setCategory={setCatalogCategory}
      rarity={catalogRarity}
      setRarity={setCatalogRarity}
      items={catalogItems}
      total={catalogTotal}
      loading={catalogLoading}
      addingItemId={addingItemId}
      offset={catalogOffset}
      readOnly={!canEdit}
      canCreateItem={canEdit && (isGM || (gmQuery.data?.playersCreateItems ?? false))}
      onCreateItem={(name) =>
        openItemCreator(name, catalogCategory === 'armor' ? 'armor' : undefined)
      }
      onAdd={addFromCatalog}
      onLoadMore={() => catalogQuery.fetchNextPage()}
    />
  );

  return (
    <div className="space-y-4 pb-16 lg:pb-0">
      {/* Bandeau d'état — pinned state masthead above every tab. The sheet's
          arrival: the band rises first, the content settles beneath it. */}
      <div className="sheet-rise">
        <CharacterStateBand
          character={character}
          entries={data.entries}
          encumbrance={encumbrance}
          canEdit={canEdit}
          combat={hubCombat}
          combatHref={
            hubCombat ? `/party/${hubCombat.partyId}/combat?enc=${hubCombat.encounterId}` : null
          }
          onNavigate={(tab) => {
            setActiveTab(tab);
            window.scrollTo(0, 0);
          }}
          onOpenInitiative={() => setHubInitOpen(true)}
          onSaved={refreshInventory}
          onError={(msg) => pushToast(msg, 'error')}
          onNotice={(msg) => pushToast(msg)}
          onConcentrationCheck={setConcCheck}
          effectsVersion={effectsVersion}
        />
      </div>

      {/* Rail d'initiative — l'ordre complet du combat sous le bandeau
          d'état, sur le parchemin de la page, à la même place sur mobile et
          desktop. La pilule d'en-tête (lg+) garde SA ligne (acteur courant) ;
          la carte dockée garde l'acteur courant au pouce quand la page
          défile — le rail apporte ce qu'aucune des deux ne montre : tout
          l'ordre. Fin de combat : railExit garde le rail monté 700 ms —
          distribution rappelée vers le haut + fourreau qui se referme. */}
      {(() => {
        const liveRail = hubCombat ?? railExit;
        if (!liveRail) return null;
        return (
          <div
            ref={railWrapRef}
            className="band-rise -mx-4 px-4 sm:mx-0 sm:px-0 border-b border-parchment-200 overflow-hidden"
          >
            <div className="py-2 overflow-hidden">
              <InitiativeStrip
                encounter={liveRail.detail}
                myCombatantId={liveRail.myCombatantId}
                exiting={!hubCombat}
              />
            </div>
          </div>
        );
      })()}

      {/* Concentration save after damage — portaled banner, fed by the band
          (any tab) and the Survie tracker alike. */}
      {concCheck && (
        <ConcentrationAlert
          check={concCheck}
          onDone={() => setConcCheck(null)}
          onBreak={async () => {
            await api.patch(`/api/characters/${Number(charId)}`, { concentrating: false });
            await refreshInventory();
          }}
        />
      )}

      {/* ---------- Tab navigation — desktop top bar, mesurée (settle 60ms
              behind the band) : les onglets de queue se replient derrière
              « ⋯ Plus » quand la mesure manque, pastille de non-lus en tête ---------- */}
      <SheetTabBar activeTab={activeTab} onSelect={setActiveTab} messagesUnread={messagesUnread} />

      <SheetDock
        hubCombat={hubCombat}
        hubInitOpen={hubInitOpen}
        setHubInitOpen={setHubInitOpen}
        endingTurn={endingTurn}
        endMyTurn={endMyTurn}
        dockPrimaryList={dockPrimaryList}
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        moreOpen={moreOpen}
        setMoreOpen={setMoreOpen}
        messagesUnread={messagesUnread}
        queryClient={queryClient}
        partyId={partyId}
        refreshInventory={refreshInventory}
        t={t}
      />

      {/* ---------- Tab panels — keyed by the active tab, each switch rises into place ---------- */}
      <div key={activeTab} className="sheet-tab-swap space-y-4">
        <SheetTabPanels
          activeTab={activeTab}
          character={character}
          charId={charId}
          partyId={partyId}
          data={data}
          entries={entries}
          encumbrance={encumbrance}
          canEdit={canEdit}
          isGM={isGM}
          markLocalMutation={markLocalMutation}
          refreshInventory={refreshInventory}
          applySurvivalResult={applySurvivalResult}
          pushToast={pushToast}
          setConcCheck={setConcCheck}
          setEffectsVersion={setEffectsVersion}
          baseAcNoEffects={baseAcNoEffects}
        />

        {/* ---------- Inventory tab content ---------- */}
        {activeTab === 'inventory' && (
          <InventoryTab
            locations={locations}
            activeLocationResolvedId={activeLocationResolvedId}
            locationWeights={locationWeights}
            confirmDeleteLocationId={confirmDeleteLocationId}
            setConfirmDeleteLocationId={setConfirmDeleteLocationId}
            setActiveLocationId={setActiveLocationId}
            canEdit={canEdit}
            setTransferLocation={setTransferLocation}
            deleteLocation={deleteLocation}
            setShowNewLocationModal={setShowNewLocationModal}
            isActiveCarried={isActiveCarried}
            activeLocationWeight={activeLocationWeight}
            error={error}
            dismissedError={dismissedError}
            dismissError={dismissError}
            activeLocation={activeLocation}
            entries={entries}
            grouped={grouped}
            character={character}
            busyEntryIds={busyEntryIds}
            expandedId={expandedId}
            flashEntryId={flashEntryId}
            confirmDeleteId={confirmDeleteId}
            setExpandedId={setExpandedId}
            stepQuantity={stepQuantity}
            setQuantity={setQuantity}
            toggleEquipped={toggleEquipped}
            confirmDelete={confirmDelete}
            cancelDelete={cancelDelete}
            setTransferEntry={setTransferEntry}
            moveEntryToLocation={moveEntryToLocation}
            coins={coins}
            setCoinGiveOpen={setCoinGiveOpen}
            setCoinExchange={setCoinExchange}
            adjustCoin={adjustCoin}
            catalogContent={catalogContent}
            t={t}
          />
        )}
      </div>

      <SheetModals
        activeTab={activeTab}
        canEdit={canEdit}
        catalogOpen={catalogOpen}
        setCatalogOpen={setCatalogOpen}
        catalogContent={catalogContent}
        coinExchange={coinExchange}
        setCoinExchange={setCoinExchange}
        coins={coins}
        savePurse={savePurse}
        coinGiveOpen={coinGiveOpen}
        setCoinGiveOpen={setCoinGiveOpen}
        charId={charId}
        partyId={partyId}
        refreshInventory={refreshInventory}
        pushToast={pushToast}
        transferEntry={transferEntry}
        setTransferEntry={setTransferEntry}
        transferLocation={transferLocation}
        setTransferLocation={setTransferLocation}
        locations={locations}
        setActiveLocationId={setActiveLocationId}
        showNewLocationModal={showNewLocationModal}
        setShowNewLocationModal={setShowNewLocationModal}
        createLocation={createLocation}
        data={data}
        t={t}
      />

      <ItemCreatorModal
        createItemOpen={createItemOpen}
        setCreateItemOpen={setCreateItemOpen}
        createItemName={createItemName}
        setCreateItemName={setCreateItemName}
        createItemCategory={createItemCategory}
        setCreateItemCategory={setCreateItemCategory}
        createItemWeight={createItemWeight}
        setCreateItemWeight={setCreateItemWeight}
        createItemDesc={createItemDesc}
        setCreateItemDesc={setCreateItemDesc}
        createItemImage={createItemImage}
        setCreateItemImage={setCreateItemImage}
        createItemWeapon={createItemWeapon}
        setCreateItemWeapon={setCreateItemWeapon}
        createItemArmor={createItemArmor}
        setCreateItemArmor={setCreateItemArmor}
        creatingItem={creatingItem}
        submitCreateItem={submitCreateItem}
        character={character}
        t={t}
      />

      {/* ---------- Visite guidée (déclenchement + scripts : docs/tutorial-script.md) ---------- */}
      {data && user && tutorialMaybePending && (
        <Suspense fallback={null}>
          <TutorialHost
            character={data.character}
            canEdit={canEdit}
            activeTab={activeTab}
            onNavigateTab={setActiveTab}
          />
        </Suspense>
      )}

      {/* ---------- Toast stack ---------- */}
      <ToastStack toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
