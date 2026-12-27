// déplacement pur depuis CharacterInventoryPage.tsx (ratchet R1) — mutations
// et actions de la fiche d'inventaire. Corps VERBATIM (mêmes clés i18n, mêmes
// commentaires) ; seule la colle change (imports, paramètres de hooks).
import type { CharacterInventory, InventoryEntry, Item, StorageLocation } from '@table-sync/shared';
import { computeInventoryWeights } from '@table-sync/shared';
import { useMutation } from '@tanstack/react-query';
import type { QueryClient } from '@tanstack/react-query';
import type * as React from 'react';
import type { Dispatch, RefObject, SetStateAction } from 'react';
import { useCallback, useState } from 'react';
import type { TFunction } from 'i18next';
import api from '../api';
import { EMPTY_ARMOR_DRAFT, type ArmorDraft, armorDraftPayload } from '../components/ArmorFields';
import { EMPTY_ITEM_IMAGE, type ItemImageValue } from '../components/ItemImageField';
import {
  EMPTY_WEAPON_DRAFT,
  type WeaponDraft,
  weaponDraftPayload,
} from '../components/WeaponFields';
import type { CoinMode } from './character/CoinPurse';
import type { SurvivalConsumeResult } from './character/survival-lib';
import { apiError, findCarriedLocation } from './character/types';
import type { CoinsState, NewLocationPayload } from './character/types';

type PushToast = (message: string, kind?: 'success' | 'error' | 'warn') => void;
type SetEntryId = Dispatch<SetStateAction<number | null>>;
type Mutations = ReturnType<typeof useInventoryMutations>;

// Per-entry optimistic in-flight flags
export function useInventoryMutations(charId: string | undefined, markLocalMutation: () => void) {
  const [busyEntryIds, setBusyEntryIds] = useState<Set<number>>(new Set());

  const patchEntryMutation = useMutation({
    mutationFn: (vars: { id: number; patch: Record<string, unknown> }) =>
      api.patch(`/api/inventory/${vars.id}`, vars.patch),
  });
  const deleteEntryMutation = useMutation({
    mutationFn: (id: number) => api.delete(`/api/inventory/${id}`),
  });
  const addCatalogItemMutation = useMutation({
    mutationFn: (vars: { itemId: number; storageLocationId: number | null }) =>
      api.post(`/api/characters/${charId}/inventory`, {
        itemId: vars.itemId,
        quantity: 1,
        storageLocationId: vars.storageLocationId,
      }),
  });
  const createLocationMutation = useMutation({
    mutationFn: (payload: NewLocationPayload) =>
      api.post<{ location: StorageLocation }>(`/api/characters/${charId}/locations`, payload),
  });
  const deleteLocationMutation = useMutation({
    mutationFn: (locationId: number) => api.delete(`/api/locations/${locationId}`),
  });
  const saveCoinsMutation = useMutation({
    mutationFn: (coinsPatch: CoinsState) => api.patch(`/api/characters/${charId}`, coinsPatch),
  });

  const withBusy = async (entryId: number, fn: () => Promise<void>) => {
    markLocalMutation(); // Mark as local mutation so sync echo is skipped
    setBusyEntryIds((prev) => new Set(prev).add(entryId));
    try {
      await fn();
    } finally {
      setBusyEntryIds((prev) => {
        const next = new Set(prev);
        next.delete(entryId);
        return next;
      });
    }
  };

  return {
    busyEntryIds,
    patchEntryMutation,
    deleteEntryMutation,
    addCatalogItemMutation,
    createLocationMutation,
    deleteLocationMutation,
    saveCoinsMutation,
    withBusy,
  };
}

// Mutation locale SANS re-téléchargement : l'API renvoie l'entrée mutée
// ({ entry } des PATCH/POST) — on l'applique au cache react-query et on
// RECALCULE les poids avec le même moteur partagé que la route GET
// (computeInventoryWeights). Sur liaison lente, une quantité = 1 RTT au
// lieu de 2 (PATCH + fiche entière).
export function useInventoryCache(charId: string | undefined, queryClient: QueryClient) {
  const applyEntryChange = useCallback(
    (change: { entry?: InventoryEntry; removedId?: number }) => {
      queryClient.setQueryData<CharacterInventory>(['inventory', Number(charId)], (prev) => {
        if (!prev) return prev;
        const carried = findCarriedLocation(prev.locations)?.id ?? null;
        let entries = prev.entries;
        if (change.removedId !== undefined) {
          entries = entries.filter((e) => e.id !== change.removedId);
        } else if (change.entry) {
          const incoming = {
            ...change.entry,
            storageLocationId: change.entry.storageLocationId ?? carried,
          };
          const i = entries.findIndex((e) => e.id === incoming.id);
          entries =
            i >= 0 ? entries.map((e, k) => (k === i ? incoming : e)) : [...entries, incoming];
        }
        const weights = computeInventoryWeights(
          prev.character,
          entries,
          prev.locations,
          prev.encumbranceMode ?? 'standard',
          carried,
        );
        return {
          ...prev,
          entries,
          encumbrance: weights.encumbrance,
          locationWeights: weights.locationWeights,
        };
      });
    },
    [charId, queryClient],
  );

  // Verbes de survie (tirer/manger/boire/remplir) : la réponse porte les
  // entrées mutées + les compteurs de privation touchés — application locale
  // au cache (moteur de poids déjà rejoué par applyEntryChange), la fiche
  // entière ne redescend pas. Le toast du panneau affirme le geste.
  const applySurvivalResult = useCallback(
    (result: SurvivalConsumeResult) => {
      for (const change of result.changes ?? []) applyEntryChange(change);
      if (result.foodDays === undefined && result.waterDays === undefined) return;
      queryClient.setQueryData<CharacterInventory>(['inventory', Number(charId)], (prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          character: {
            ...prev.character,
            ...(result.foodDays !== undefined ? { foodDays: result.foodDays } : {}),
            ...(result.waterDays !== undefined ? { waterDays: result.waterDays } : {}),
          },
        };
      });
    },
    [charId, queryClient, applyEntryChange],
  );

  return { applyEntryChange, applySurvivalResult };
}

export function useEntryActions(params: {
  patchEntryMutation: Mutations['patchEntryMutation'];
  deleteEntryMutation: Mutations['deleteEntryMutation'];
  addCatalogItemMutation: Mutations['addCatalogItemMutation'];
  withBusy: (entryId: number, fn: () => Promise<void>) => Promise<void>;
  markLocalMutation: () => void;
  applyEntryChange: (change: { entry?: InventoryEntry; removedId?: number }) => void;
  flashEntry: (entryId: number) => void;
  pushToast: PushToast;
  t: TFunction;
  setConfirmDeleteId: SetEntryId;
  confirmDeleteTimer: RefObject<ReturnType<typeof setTimeout> | null>;
  setExpandedId: SetEntryId;
  expandedId: number | null;
  setAddingItemId: SetEntryId;
  activeLocationId: number | null;
}) {
  const {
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
  } = params;

  // Le corps commun du stepper et du champ direct : à 0 on entre en état
  // « confirmer la suppression » (jamais de suppression silencieuse), sinon
  // PATCH quantité + application WS + flash + toast d'erreur.
  const applyQuantity = async (
    entry: InventoryEntry,
    qty: number,
    errorKey: 'inv.erreur.de.mise.a.jour' | 'inv.erreur',
  ) => {
    if (qty <= 0) {
      // Enter confirm-delete state instead of silent deletion
      setConfirmDeleteId(entry.id);
      // Auto-revert after 4 seconds
      if (confirmDeleteTimer.current) clearTimeout(confirmDeleteTimer.current);
      confirmDeleteTimer.current = setTimeout(() => setConfirmDeleteId(null), 4000);
      return;
    }
    await withBusy(entry.id, async () => {
      try {
        const res = await patchEntryMutation.mutateAsync({
          id: entry.id,
          patch: { quantity: qty },
        });
        applyEntryChange({ entry: res.data.entry });
        flashEntry(entry.id);
      } catch (err) {
        pushToast(apiError(err, t(errorKey)), 'error');
      }
    });
  };

  // Stepper: -1 / +1.
  const stepQuantity = async (entry: InventoryEntry, delta: number) => {
    await applyQuantity(entry, entry.quantity + delta, 'inv.erreur.de.mise.a.jour');
  };

  const setQuantity = async (entry: InventoryEntry, raw: number) => {
    const qty = Math.max(0, Math.floor(Number.isFinite(raw) ? raw : 0));
    await applyQuantity(entry, qty, 'inv.erreur');
  };

  const confirmDelete = async (entry: InventoryEntry) => {
    setConfirmDeleteId(null);
    if (confirmDeleteTimer.current) clearTimeout(confirmDeleteTimer.current);
    await withBusy(entry.id, async () => {
      try {
        await deleteEntryMutation.mutateAsync(entry.id);
        if (expandedId === entry.id) setExpandedId(null);
        applyEntryChange({ removedId: entry.id });
        pushToast(t('inv.retire.du.sac.a.dos', { name: entry.item.name }));
      } catch (err) {
        pushToast(apiError(err, t('inv.erreur.de.suppression')), 'error');
      }
    });
  };

  const cancelDelete = (_entryId: number) => {
    setConfirmDeleteId(null);
    if (confirmDeleteTimer.current) clearTimeout(confirmDeleteTimer.current);
  };

  const toggleEquipped = async (entry: InventoryEntry) => {
    await withBusy(entry.id, async () => {
      try {
        const res = await patchEntryMutation.mutateAsync({
          id: entry.id,
          patch: { equipped: !entry.equipped },
        });
        applyEntryChange({ entry: res.data.entry });
        flashEntry(entry.id);
      } catch (err) {
        pushToast(apiError(err, t('inv.erreur')), 'error');
      }
    });
  };

  const addFromCatalog = async (item: Item) => {
    markLocalMutation();
    setAddingItemId(item.id);
    try {
      // Send the carried location id as null (carried), non-carried as its id
      const res = await addCatalogItemMutation.mutateAsync({
        itemId: item.id,
        storageLocationId: activeLocationId,
      });
      applyEntryChange({ entry: res.data.entry });
      pushToast(t('inv.ajoute.au.sac.a.dos', { name: item.name }));
    } catch (err) {
      pushToast(apiError(err, t('inv.impossible.d.ajouter.l.objet')), 'error');
    } finally {
      setAddingItemId(null);
    }
  };

  return {
    applyQuantity,
    stepQuantity,
    setQuantity,
    confirmDelete,
    cancelDelete,
    toggleEquipped,
    addFromCatalog,
  };
}

// ---------- Custom item creation (players too, party setting) ----------
export function useItemCreator(params: {
  partyId: string | undefined;
  queryClient: QueryClient;
  pushToast: PushToast;
  t: TFunction;
  addFromCatalog: (item: Item) => Promise<void>;
  setCatalogOpen: Dispatch<SetStateAction<boolean>>;
}) {
  const { partyId, queryClient, pushToast, t, addFromCatalog, setCatalogOpen } = params;

  // Custom item creation — players too, when the party allows it (GM setting)
  const [createItemOpen, setCreateItemOpen] = useState(false);
  const [createItemName, setCreateItemName] = useState('');
  const [createItemCategory, setCreateItemCategory] = useState('custom');
  const [createItemWeight, setCreateItemWeight] = useState('');
  const [createItemDesc, setCreateItemDesc] = useState('');
  // Illustration stagée du créateur d'objet — envoyée après le POST (une fois
  // l'id connu), jamais dans le JSON de création.
  const [createItemImage, setCreateItemImage] = useState<ItemImageValue>(EMPTY_ITEM_IMAGE);
  // Panneau d'arme du créateur (category 'weapon') — l'aperçu vit dedans,
  // rendu chiffré sur CE personnage.
  const [createItemWeapon, setCreateItemWeapon] = useState<WeaponDraft>(EMPTY_WEAPON_DRAFT);
  // Panneau d'armure du créateur (category 'armor') — même vie, aperçu
  // chiffré par computeAC sur CE personnage (asymétrie armes).
  const [createItemArmor, setCreateItemArmor] = useState<ArmorDraft>(EMPTY_ARMOR_DRAFT);
  const [creatingItem, setCreatingItem] = useState(false);

  function openItemCreator(name: string, presetCategory?: string) {
    setCreateItemName(name);
    // Catégorie pré-positionnée quand le joueur vient d'une recherche
    // filtrée (ex. « Armure ») — le sélecteur reste libre (S6).
    setCreateItemCategory(presetCategory ?? 'custom');
    setCreateItemWeight('');
    setCreateItemDesc('');
    setCreateItemImage(EMPTY_ITEM_IMAGE);
    setCreateItemWeapon(EMPTY_WEAPON_DRAFT);
    setCreateItemArmor(EMPTY_ARMOR_DRAFT);
    // Fold the catalog sheet: the creator modal takes over, and the freshly
    // created item lands in the bag (toast) rather than behind the sheet.
    setCatalogOpen(false);
    setCreateItemOpen(true);
  }

  const submitCreateItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!createItemName.trim() || creatingItem) return;
    setCreatingItem(true);
    try {
      const body: Record<string, unknown> = {
        name: createItemName.trim(),
        category: createItemCategory,
        weightKg: createItemWeight.trim() === '' ? null : Number(createItemWeight),
        description: createItemDesc.trim() || undefined,
      };
      // Champs d'arme : uniquement pour la catégorie Arme (l'API les ignore —
      // et les rejette — sinon).
      if (createItemCategory === 'weapon') {
        Object.assign(body, weaponDraftPayload(createItemWeapon));
      }
      // Champs d'armure : uniquement pour la catégorie Armure (même règle).
      if (createItemCategory === 'armor') {
        Object.assign(body, armorDraftPayload(createItemArmor));
      }
      const res = await api.post(`/api/parties/${partyId}/items`, body);
      const created: Item = res.data.item;
      setCreateItemOpen(false);
      // L'illustration part après la création (l'id vient d'exister). Si elle
      // échoue, l'objet reste créé — toast ciblé, jamais de perte silencieuse.
      if (createItemImage.staged) {
        try {
          const form = new FormData();
          form.append('image', createItemImage.staged.blob, 'illustration.jpg');
          await api.put(`/api/items/${created.id}/image`, form, {
            headers: { 'Content-Type': 'multipart/form-data' },
            // Upload 5 Mo max sur liaison lente : hors du timeout axios par
            // défaut (15 s) pensé pour le JSON.
            timeout: 120_000,
          });
        } catch {
          pushToast(t('inv.illustration.non.envoyee'), 'error');
        }
      }
      setCreateItemImage(EMPTY_ITEM_IMAGE);
      await queryClient.invalidateQueries({ queryKey: ['catalog'] });
      pushToast(t('inv.cree', { name: created.name }));
      // The search was meant to ADD the item — land it in the bag right away.
      addFromCatalog(created);
    } catch (err) {
      pushToast(apiError(err, t('inv.impossible.de.creer.l.objet')), 'error');
    } finally {
      setCreatingItem(false);
    }
  };

  return {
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
  };
}

// ---------- Storage location mutations ----------
export function useLocationActions(params: {
  data: CharacterInventory | null;
  createLocationMutation: Mutations['createLocationMutation'];
  deleteLocationMutation: Mutations['deleteLocationMutation'];
  patchEntryMutation: Mutations['patchEntryMutation'];
  markLocalMutation: () => void;
  refreshInventory: () => Promise<void>;
  pushToast: PushToast;
  t: TFunction;
  setActiveLocationId: Dispatch<SetStateAction<number | null>>;
  setShowNewLocationModal: Dispatch<SetStateAction<boolean>>;
  setConfirmDeleteLocationId: SetEntryId;
  withBusy: (entryId: number, fn: () => Promise<void>) => Promise<void>;
  applyEntryChange: (change: { entry?: InventoryEntry; removedId?: number }) => void;
  flashEntry: (entryId: number) => void;
}) {
  const {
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
  } = params;

  const createLocation = async (payload: NewLocationPayload) => {
    markLocalMutation();
    try {
      const res = await createLocationMutation.mutateAsync(payload);
      await refreshInventory();
      // Auto-select the newly created tab
      setActiveLocationId(res.data.location.id);
      pushToast(t('inv.transport.ajoute', { name: payload.name }));
      setShowNewLocationModal(false);
    } catch (err) {
      pushToast(apiError(err, t('inv.impossible.d.ajouter.le.transport')), 'error');
    }
  };

  const deleteLocation = async (location: StorageLocation) => {
    markLocalMutation();
    setConfirmDeleteLocationId(null);
    try {
      await deleteLocationMutation.mutateAsync(location.id);
      // Fall back to carried tab before the refresh recomputes active id
      const carried = findCarriedLocation(data?.locations ?? []);
      if (carried) setActiveLocationId(carried.id);
      await refreshInventory();
      pushToast(t('inv.transport.supprime', { name: location.name }));
    } catch (err) {
      pushToast(apiError(err, t('inv.erreur.de.suppression')), 'error');
    }
  };

  const moveEntryToLocation = async (entry: InventoryEntry, locationId: number, qty: number) => {
    await withBusy(entry.id, async () => {
      try {
        const res = await patchEntryMutation.mutateAsync({
          id: entry.id,
          patch: {
            storageLocationId: locationId,
            // Tout l'entrée déménage ? Le patch nu suffit (comportement
            // historique). Partie seulement : moveQuantity dit combien part.
            ...(qty < entry.quantity ? { moveQuantity: qty } : {}),
          },
        });
        applyEntryChange({ entry: res.data.entry });
        // #359 : le serveur a supprimé (déménagement complet) ou réduit
        // (moveQuantity partiel) la ligne d'ORIGINE, souvent au profit d'une
        // ligne d'id différent à l'arrivée. Sans ces deux champs, l'entrée
        // restait dans le cache sous son ancien contenant → objet affiché
        // en double jusqu'au rechargement (l'écho WS de l'acteur est
        // supprimé par markLocalMutation).
        if (res.data.removedSourceId !== undefined) {
          applyEntryChange({ removedId: res.data.removedSourceId });
        } else if (res.data.sourceEntry) {
          applyEntryChange({ entry: res.data.sourceEntry });
        }
        flashEntry(res.data.entry.id);
        const target = data?.locations.find((l) => l.id === locationId);
        pushToast(
          qty < entry.quantity
            ? t('inv.deplace.partiel', {
                qty,
                name: entry.item.name,
                target: target?.name ?? t('inv.l.emplacement'),
              })
            : t('inv.deplace.vers', {
                name: entry.item.name,
                target: target?.name ?? t('inv.l.emplacement'),
              }),
        );
      } catch (err) {
        pushToast(apiError(err, t('inv.erreur.lors.du.deplacement')), 'error');
      }
    });
  };

  return { createLocation, deleteLocation, moveEntryToLocation };
}

// Coin purse: every write lands as one full-purse PATCH — the modal's
// change-making already ran client-side in the shared engine, and the
// quick steppers are a plain ±1 on one denomination.
export function useCoinActions(params: {
  saveCoinsMutation: Mutations['saveCoinsMutation'];
  markLocalMutation: () => void;
  refreshInventory: () => Promise<void>;
  pushToast: PushToast;
  t: TFunction;
  coins: CoinsState;
  setCoins: Dispatch<SetStateAction<CoinsState>>;
  setCoinExchange: Dispatch<SetStateAction<CoinMode | null>>;
}) {
  const {
    saveCoinsMutation,
    markLocalMutation,
    refreshInventory,
    pushToast,
    t,
    coins,
    setCoins,
    setCoinExchange,
  } = params;

  const persistCoins = useCallback(
    async (next: CoinsState): Promise<boolean> => {
      markLocalMutation();
      try {
        await saveCoinsMutation.mutateAsync(next);
        await refreshInventory();
        return true;
      } catch (err) {
        pushToast(apiError(err, t('inv.erreur.de.sauvegarde')), 'error');
        await refreshInventory(); // roll an optimistic figure back to server truth
        return false;
      }
    },
    [pushToast, refreshInventory, markLocalMutation, saveCoinsMutation, t],
  );

  const savePurse = useCallback(
    async (next: CoinsState) => {
      if (await persistCoins(next)) {
        pushToast(t('inv.bourse.mise.a.jour'));
        setCoinExchange(null);
      }
    },
    [persistCoins, pushToast, t, setCoinExchange],
  );

  // Quick ±1 on a denomination: the figure moves optimistically so the next
  // tap reads the adjusted purse, then the same PATCH as the modal goes out.
  const adjustCoin = useCallback(
    (field: keyof CoinsState, delta: 1 | -1) => {
      const next: CoinsState = { ...coins, [field]: Math.max(0, coins[field] + delta) };
      if (next[field] === coins[field]) return; // minus on an empty pocket
      setCoins(next);
      void persistCoins(next);
    },
    [coins, persistCoins, setCoins],
  );

  return { persistCoins, savePurse, adjustCoin };
}
