// déplacement pur depuis CharacterInventoryPage.tsx (ratchet R1) — hooks et
// dérivations de la fiche. Corps des hooks VERBATIM (mêmes clés i18n, mêmes
// commentaires) ; seule la colle change (imports, paramètres de hooks).
import type { CharacterInventory, Item, ItemCategory, Rarity } from '@table-sync/shared';
import { findClass } from '@table-sync/shared';
import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query';
import type { QueryClient } from '@tanstack/react-query';
import type { Dispatch, SetStateAction } from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { TFunction } from 'i18next';
import api from '../api';
import { useOwnEchoGuard, useSyncEvent } from '../sync';
import type { Toast } from '../components/ui';
import type { CoinsState } from './character/types';
import { findCarriedLocation } from './character/types';
import type { CharacterTab } from './character/SheetTabBar';
import { CATALOG_PAGE_SIZE, groupByCategory } from './CharacterInventoryPage-lib';

// Toast system — errors linger longer than successes (noisy table)
export function useInventoryToasts() {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const toastId = useRef(0);
  const pushToast = useCallback(
    (message: string, kind: 'success' | 'error' | 'warn' = 'success') => {
      const id = ++toastId.current;
      setToasts((prev) => [...prev, { id, message, kind }]);
      setTimeout(
        () => {
          setToasts((prev) => prev.filter((t) => t.id !== id));
        },
        kind === 'error' ? 6000 : kind === 'warn' ? 6000 : 2500,
      );
    },
    [],
  );
  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);
  return { toasts, pushToast, dismissToast };
}

// ---------- Sheet data side-effects ----------
// Re-sync the coin draft + active location tab whenever fresh sheet data
// lands. Structural sharing means `data` only changes when the payload
// really did — same contract as the old diff guards.
export function useSheetSync(
  data: CharacterInventory | null,
  setCoins: Dispatch<SetStateAction<CoinsState>>,
  setActiveLocationId: Dispatch<SetStateAction<number | null>>,
) {
  useEffect(() => {
    if (!data) return;
    setCoins({
      copper: data.character.copper,
      silver: data.character.silver,
      electrum: data.character.electrum,
      gold: data.character.gold,
      platinum: data.character.platinum,
    });
    // Default the active tab to the carried location / fall back if deleted
    setActiveLocationId((prev) => {
      const stillExists = prev !== null && data.locations.some((l) => l.id === prev);
      if (stillExists) return prev;
      const carried = findCarriedLocation(data.locations);
      return carried ? carried.id : (data.locations[0]?.id ?? null);
    });
  }, [data, setCoins, setActiveLocationId]);
}

// Anti-double « propre écho » : voir useOwnEchoGuard (sync.tsx) —
// refreshInventory tamponne, le propre écho character:change ne fait pas
// retélécharger la fiche de l'onglet agissant (les autres écrans du MD
// suivent toujours).
export function useInventorySyncEvents(params: {
  currentPartyId: number;
  currentCharId: number;
  queryClient: QueryClient;
  pushToast: (message: string, kind?: 'success' | 'error' | 'warn') => void;
  t: TFunction;
  ownEcho: ReturnType<typeof useOwnEchoGuard>;
}) {
  const { currentPartyId, currentCharId, queryClient, pushToast, t, ownEcho } = params;
  useSyncEvent(
    (event) => {
      // Only react to events for this character or this party
      if (event.partyId !== currentPartyId) return;
      if (event.type === 'inventory:change') {
        // If it involves this character (either as source or transfer target)
        if (event.characterId === currentCharId || event.toCharacterId === currentCharId) {
          queryClient.invalidateQueries({ queryKey: ['inventory', currentCharId] });
          // Notify on incoming transfer
          if (
            event.action === 'transfer' &&
            event.toCharacterId === currentCharId &&
            event.itemName
          ) {
            pushToast(t('inv.objet.recu', { name: event.itemName }));
          }
        }
      } else if (event.type === 'character:change') {
        if (event.characterId === currentCharId && !ownEcho.isOwnEcho(event)) {
          queryClient.invalidateQueries({ queryKey: ['inventory', currentCharId] });
        }
      }
    },
    [currentCharId, currentPartyId],
  );
}

// ---------- Debounced catalog search ----------
export function useCatalogSearch(partyId: string | undefined) {
  const [catalogSearch, setCatalogSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [catalogCategory, setCatalogCategory] = useState<'' | ItemCategory>('');
  const [catalogRarity, setCatalogRarity] = useState<'' | Rarity>('');

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(catalogSearch), 300);
    return () => clearTimeout(t);
  }, [catalogSearch]);

  // ---------- Catalog search (paginated via useInfiniteQuery) ----------
  // Only fetch when there's a search query or active filters — don't show all 599 items
  const hasQuery = !!(debouncedSearch.trim() || catalogCategory || catalogRarity);

  const catalogQuery = useInfiniteQuery({
    queryKey: ['catalog', Number(partyId), debouncedSearch.trim(), catalogCategory, catalogRarity],
    enabled: hasQuery,
    // Catalog is best-effort — fail silently like the old manual fetch
    retry: false,
    // Keep the previous results visible while a new search loads
    placeholderData: keepPreviousData,
    queryFn: async ({ pageParam }) => {
      const params: Record<string, string | number> = {
        limit: CATALOG_PAGE_SIZE,
        offset: pageParam,
        // Party context: SRD + this party's custom items — never another
        // party's, even ones the user belongs to elsewhere.
        partyId: Number(partyId),
      };
      if (debouncedSearch.trim()) params.search = debouncedSearch.trim();
      if (catalogCategory) params.category = catalogCategory;
      if (catalogRarity) params.rarity = catalogRarity;
      const res = await api.get<{ items: Item[]; total: number; limit: number; offset: number }>(
        '/api/items',
        { params },
      );
      return res.data;
    },
    initialPageParam: 0,
    getNextPageParam: (lastPage) =>
      lastPage.offset + lastPage.items.length < lastPage.total
        ? lastPage.offset + CATALOG_PAGE_SIZE
        : undefined,
  });
  // Unfiltered = empty catalog (the old effect cleared the list too)
  const catalogItems: Item[] = hasQuery
    ? (catalogQuery.data?.pages.flatMap((p) => p.items) ?? [])
    : [];
  const catalogTotal = hasQuery ? (catalogQuery.data?.pages[0]?.total ?? 0) : 0;
  const catalogLoading = catalogQuery.isFetching;
  // Offset of the last loaded page — same display semantics as the manual
  // fetch (drives the « Charger plus (N restants) » count)
  const catalogOffset = hasQuery ? (catalogQuery.data?.pages.at(-1)?.offset ?? 0) : 0;

  return {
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
  };
}

// ---------- Dérivations d'inventaire (AVANT les gardes — règle des hooks) ----------
// Mémoïsées : chaque frappe dans la recherche catalogue (état local de la
// page) re-filtrait + re-groupait + re-triait tout l'inventaire.
export function useSheetDerivations(
  data: CharacterInventory | null,
  activeLocationId: number | null,
) {
  const locations = data?.locations ?? [];
  const activeLocation =
    locations.find((l) => l.id === activeLocationId) ??
    findCarriedLocation(locations) ??
    locations[0];
  const activeLocationResolvedId = activeLocation?.id ?? null;
  const entries = useMemo(
    () => (data?.entries ?? []).filter((e) => e.storageLocationId === activeLocationResolvedId),
    [data?.entries, activeLocationResolvedId],
  );
  const grouped = useMemo(() => groupByCategory(entries), [entries]);
  return { locations, activeLocation, activeLocationResolvedId, entries, grouped };
}

// Non-casters never open Sorts: Traits takes its dock slot, Sorts moves to the hub
export function computeDockTabs(character: CharacterInventory['character']): {
  isCasterClass: boolean;
  dockPrimaryList: CharacterTab[];
} {
  const isCasterClass =
    !!findClass(character.characterClass) &&
    findClass(character.characterClass)!.spellcasting !== 'none';
  const dockPrimaryList: CharacterTab[] = isCasterClass
    ? ['survival', 'stats', 'spells', 'skills']
    : ['survival', 'stats', 'features', 'skills'];
  return { isCasterClass, dockPrimaryList };
}
