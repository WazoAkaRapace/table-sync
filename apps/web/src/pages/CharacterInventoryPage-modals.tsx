// déplacement pur depuis CharacterInventoryPage.tsx (ratchet R1) — le créateur
// d'objet et la famille de modales de la fiche (bourse, transferts, transport,
// catalogue mobile). JSX VERBATIM ; seule la colle change (imports, props).
import type { CharacterInventory, InventoryEntry, StorageLocation } from '@table-sync/shared';
import type { Dispatch, SetStateAction } from 'react';
import type * as React from 'react';
import type { TFunction } from 'i18next';
import { BottomSheet, Fab, Modal } from '../components/ui';
import { ArmorFields } from '../components/ArmorFields';
import { ItemImageField, type ItemImageValue } from '../components/ItemImageField';
import { WeaponFields } from '../components/WeaponFields';
import { Glyph } from '../components/Glyph';
import { CoinGiveModal } from './character/CoinGiveModal';
import { type CoinMode } from './character/CoinPurse';
import { CoinTransactionModal } from './character/CoinTransactionModal';
import { NewLocationModal } from './character/NewLocationModal';
import { ContainerTransferModal, TransferModal } from './character/TransferModal';
import { findCarriedLocation } from './character/types';
import type { CoinsState, NewLocationPayload } from './character/types';

type Character = CharacterInventory['character'];
type PushToast = (message: string, kind?: 'success' | 'error' | 'warn') => void;

export function ItemCreatorModal(params: {
  createItemOpen: boolean;
  setCreateItemOpen: Dispatch<SetStateAction<boolean>>;
  createItemName: string;
  setCreateItemName: Dispatch<SetStateAction<string>>;
  createItemCategory: string;
  setCreateItemCategory: Dispatch<SetStateAction<string>>;
  createItemWeight: string;
  setCreateItemWeight: Dispatch<SetStateAction<string>>;
  createItemDesc: string;
  setCreateItemDesc: Dispatch<SetStateAction<string>>;
  createItemImage: ItemImageValue;
  setCreateItemImage: Dispatch<SetStateAction<ItemImageValue>>;
  createItemWeapon: import('../components/WeaponFields').WeaponDraft;
  setCreateItemWeapon: Dispatch<SetStateAction<import('../components/WeaponFields').WeaponDraft>>;
  createItemArmor: import('../components/ArmorFields').ArmorDraft;
  setCreateItemArmor: Dispatch<SetStateAction<import('../components/ArmorFields').ArmorDraft>>;
  creatingItem: boolean;
  submitCreateItem: (e: React.FormEvent) => Promise<void>;
  character: Character;
  t: TFunction;
}) {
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
    submitCreateItem,
    character,
    t,
  } = params;

  return (
    <>
      {/* ---------- Custom item creation modal (players too, party setting) ---------- */}
      <Modal
        open={createItemOpen}
        onClose={() => setCreateItemOpen(false)}
        title={t('inv.creer.un.objet')}
      >
        <form onSubmit={submitCreateItem} className="space-y-3">
          <label className="block">
            <span className="label">{t('inv.nom')}</span>
            <input
              className="input"
              value={createItemName}
              onChange={(e) => setCreateItemName(e.target.value)}
              maxLength={60}
              autoFocus
              required
            />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="label">{t('inv.categorie')}</span>
              <select
                className="input"
                value={createItemCategory}
                onChange={(e) => setCreateItemCategory(e.target.value)}
              >
                <option value="custom">{t('inv.personnalise')}</option>
                <option value="weapon">{t('inv.arme')}</option>
                <option value="armor">{t('inv.armure')}</option>
                <option value="gear">{t('inv.equipement')}</option>
                <option value="magic">{t('inv.objet.magique')}</option>
              </select>
            </label>
            <label className="block">
              <span className="label">{t('inv.poids.kg')}</span>
              <input
                type="number"
                step="0.01"
                min={0}
                className="input"
                value={createItemWeight}
                onChange={(e) => setCreateItemWeight(e.target.value)}
                placeholder="—"
              />
            </label>
          </div>
          {/* Panneau Arme : sous la catégorie, uniquement pour les armes —
            aperçu chiffré sur le personnage courant. */}
          {createItemCategory === 'weapon' && (
            <WeaponFields
              draft={createItemWeapon}
              onChange={setCreateItemWeapon}
              previewCharacter={character}
            />
          )}
          {/* Panneau Armure : même emplacement, aperçu chiffré par computeAC
            sur le personnage courant (la CA bouge à l'équipement). */}
          {createItemCategory === 'armor' && (
            <ArmorFields
              draft={createItemArmor}
              onChange={setCreateItemArmor}
              previewCharacter={character}
            />
          )}
          <label className="block">
            <span className="label">{t('onglet.description')}</span>
            <textarea
              className="input"
              rows={3}
              value={createItemDesc}
              onChange={(e) => setCreateItemDesc(e.target.value)}
              placeholder={t('inv.a.quoi.ca.sert')}
            />
          </label>
          {/* L'illustration est le second contenu de l'objet — après la
            description, avant le submit (plan objets-illustrations §5.1). */}
          <ItemImageField value={createItemImage} onChange={setCreateItemImage} />
          <button
            type="submit"
            disabled={creatingItem || !createItemName.trim()}
            className="btn-primary w-full"
          >
            {creatingItem ? (
              '…'
            ) : (
              <span className="inline-flex items-center gap-1">
                <Glyph name="spark" /> {t('inv.creer.et.ajouter')}
              </span>
            )}
          </button>
          <p className="text-xs text-ink-400">{t('inv.l.objet.rejoint.le.catalogue.du')}</p>
        </form>
      </Modal>
    </>
  );
}

export function SheetModals(params: {
  activeTab: string;
  canEdit: boolean;
  catalogOpen: boolean;
  setCatalogOpen: Dispatch<SetStateAction<boolean>>;
  catalogContent: React.ReactNode;
  coinExchange: CoinMode | null;
  setCoinExchange: Dispatch<SetStateAction<CoinMode | null>>;
  coins: CoinsState;
  savePurse: (next: CoinsState) => Promise<void>;
  coinGiveOpen: boolean;
  setCoinGiveOpen: Dispatch<SetStateAction<boolean>>;
  charId: string | undefined;
  partyId: string | undefined;
  refreshInventory: () => Promise<void>;
  pushToast: PushToast;
  transferEntry: InventoryEntry | null;
  setTransferEntry: Dispatch<SetStateAction<InventoryEntry | null>>;
  transferLocation: StorageLocation | null;
  setTransferLocation: Dispatch<SetStateAction<StorageLocation | null>>;
  locations: StorageLocation[];
  setActiveLocationId: Dispatch<SetStateAction<number | null>>;
  showNewLocationModal: boolean;
  setShowNewLocationModal: Dispatch<SetStateAction<boolean>>;
  createLocation: (payload: NewLocationPayload) => Promise<void>;
  data: CharacterInventory | null;
  t: TFunction;
}) {
  const {
    activeTab,
    canEdit,
    catalogOpen,
    setCatalogOpen,
    catalogContent,
    coinExchange,
    setCoinExchange,
    coins,
    savePurse,
    coinGiveOpen,
    setCoinGiveOpen,
    charId,
    partyId,
    refreshInventory,
    pushToast,
    transferEntry,
    setTransferEntry,
    transferLocation,
    setTransferLocation,
    locations,
    setActiveLocationId,
    showNewLocationModal,
    setShowNewLocationModal,
    createLocation,
    data,
    t,
  } = params;

  return (
    <>
      {/* ---------- Mobile FAB: open catalog as bottom sheet (inventory tab only) ---------- */}
      {activeTab === 'inventory' && canEdit && (
        <Fab
          onClick={() => setCatalogOpen(true)}
          label={t('inv.ajouter.un.objet.au.catalogue')}
          mobileOnly
          raised
          dataTuto="inv-fab"
        />
      )}

      {/* ---------- Mobile catalog bottom sheet ---------- */}
      <BottomSheet
        open={catalogOpen}
        onClose={() => setCatalogOpen(false)}
        title={t('inv.catalogue')}
      >
        {catalogContent}
      </BottomSheet>

      {/* ---------- Coin transaction modal ---------- */}
      <CoinTransactionModal
        open={coinExchange !== null}
        initialMode={coinExchange ?? 'gain'}
        coins={coins}
        onClose={() => setCoinExchange(null)}
        onConfirm={savePurse}
      />

      {/* ---------- Coin give modal (« Donner à… » — transfert entre personnages) ---------- */}
      <CoinGiveModal
        open={coinGiveOpen}
        charId={Number(charId)}
        partyId={partyId}
        coins={coins}
        onClose={() => setCoinGiveOpen(false)}
        onTransferred={async () => {
          setCoinGiveOpen(false);
          await refreshInventory();
          pushToast(t('bourse.donnee'));
        }}
        onError={(msg) => pushToast(msg, 'error')}
      />

      {/* ---------- Transfer modal ---------- */}
      <TransferModal
        open={transferEntry !== null}
        entry={transferEntry}
        charId={Number(charId)}
        partyId={partyId}
        onClose={() => setTransferEntry(null)}
        onTransferred={async (itemName: string) => {
          setTransferEntry(null);
          await refreshInventory();
          pushToast(t('inv.transfere', { name: itemName }));
        }}
        onError={(msg) => pushToast(msg, 'error')}
      />

      {/* ---------- Container transfer modal (« Transférer à… ») ---------- */}
      <ContainerTransferModal
        open={transferLocation !== null}
        location={transferLocation}
        contentCount={
          transferLocation
            ? (data?.entries ?? []).filter((e) => e.storageLocationId === transferLocation.id)
                .length
            : 0
        }
        charId={Number(charId)}
        partyId={partyId}
        onClose={() => setTransferLocation(null)}
        onTransferred={async (containerName: string) => {
          setTransferLocation(null);
          // Le conteneur actif vient de partir : retour au sac à dos porté.
          setActiveLocationId(findCarriedLocation(locations)?.id ?? null);
          await refreshInventory();
          pushToast(t('inv.transfere', { name: containerName }));
        }}
        onError={(msg) => pushToast(msg, 'error')}
      />

      {/* ---------- New transport modal ---------- */}
      <NewLocationModal
        open={showNewLocationModal}
        onClose={() => setShowNewLocationModal(false)}
        onCreate={createLocation}
      />
    </>
  );
}
