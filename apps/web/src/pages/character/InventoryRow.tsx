import type { Character, InventoryEntry, StorageLocation } from '@table-sync/shared';
import {
  abilityModifier,
  computeAC,
  computeWeaponStats,
  formatModifier,
  isProficientWithArmor,
  proficiencyBonus,
  resolveMagicArmorBase,
} from '@table-sync/shared';
import { findArtificerInfusion } from '@table-sync/shared/artificerInfusions';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { appLang } from '../../i18n';
import { ItemVignette } from '../../components/ItemImageViewer';
import { Chip, NumberField, RarityBadge, StepButton, WeightBadge } from '../../components/ui';
import {
  abilityShort,
  damageType,
  mundaneArmorLabel,
  weaponPropertyLabel,
} from '../../i18n/labels';
import { useItemDescription } from '../../lazyDetails';
import { LOCATION_TYPE_ICON } from './types';
import { defName } from '../CharacterFeaturesTab-lib';
import { Glyph } from '../../components/Glyph';

// ---------- Inventory row ----------

interface InventoryRowProps {
  entry: InventoryEntry;
  character: Character;
  busy: boolean;
  expanded: boolean;
  flashed: boolean;
  confirmingDelete: boolean;
  locations: StorageLocation[];
  activeLocationId: number | null;
  canEdit: boolean;
  onToggleExpand: () => void;
  onStep: (delta: number) => void;
  onSetQuantity: (n: number) => void;
  onToggleEquipped: () => void;
  onConfirmDelete: () => void;
  onCancelDelete: () => void;
  onTransfer: () => void;
  onMoveLocation: (locationId: number, quantity: number) => void;
}

/** Le champ quantité des deux steppers de la rangée (desktop et mobile) —
 *  même valeur draft, même sémantique Enter = valider ; seule la taille
 *  change (compact = la rangée mobile). */
function QtyInput({
  itemName,
  value,
  onValueChange,
  onCommit,
  busy,
  compact = false,
}: {
  itemName: string;
  value: string;
  onValueChange: (v: string) => void;
  onCommit: () => void;
  busy: boolean;
  compact?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <input
      type="number"
      min={1}
      className={`text-center text-sm bg-raised border border-parchment-300 rounded-md focus:outline-none focus:border-blood-500 ${
        compact ? 'w-8 h-7' : 'w-10 h-8'
      }`}
      value={value}
      disabled={busy}
      onChange={(e) => onValueChange(e.target.value)}
      onBlur={onCommit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
      }}
      aria-label={t('rangee.quantite.de.itemname', { itemName })}
    />
  );
}

export function InventoryRow({
  entry,
  character,
  busy,
  expanded,
  flashed,
  confirmingDelete,
  locations,
  activeLocationId,
  canEdit,
  onToggleExpand,
  onStep,
  onSetQuantity,
  onToggleEquipped,
  onConfirmDelete,
  onCancelDelete,
  onTransfer,
  onMoveLocation,
}: InventoryRowProps) {
  const { t } = useTranslation();
  const { item, quantity } = entry;
  // Empty waterskins weigh only the leather (~0.268 kg), not the full 2.268 kg.
  // The backend applies this override to the encumbrance total; mirror it here so
  // the per-row display stays consistent with the aggregate.
  const EMPTY_WATERSKIN_KG = 0.268;
  const isEmptyWater = !!(entry.notes?.includes('empty') && item.survivalTags?.includes('water'));
  const effectiveWeightKg = isEmptyWater ? EMPTY_WATERSKIN_KG : item.weightKg;
  const totalWeight = effectiveWeightKg !== null ? effectiveWeightKg * quantity : null;
  // Description paresseuse : les listes servent description:null + un drapeau
  // hasDescription — la prose se charge à l'ouverture de la ligne.
  const lazyDescription = useItemDescription(item, expanded);
  const hasDetails =
    !!item.description ||
    item.hasDescription === true ||
    item.damageDice ||
    item.acBase !== null ||
    item.strMin !== null ||
    item.stealthDisadvantage ||
    (item.properties && item.properties.length > 0) ||
    !!entry.notes ||
    item.hasImage; // un objet réduit à son image (carte sans texte) reste dépliable
  const itemName = item.name;
  // Version imprégnée d'un objet ordinaire (artificier) — null : objet ordinaire.
  const infusion = item.infusionId ? findArtificerInfusion(item.infusionId) : null;
  // Stats d'arme mémoïsées : computeWeaponStats (résolution d'armes magiques =
  // tri + regex sur la table SRD) tournait à CHAQUE render de chaque ligne,
  // y compris repliée — la page re-render au moindre état local.
  const weaponStats = useMemo(
    () => (item.category === 'weapon' ? computeWeaponStats(item, character) : null),
    [item, character],
  );

  // CA calculée de l'armure SUR CE PORTEUR (computeAC lit la famille
  // explicite des armures custom) — chip informatives, la CA de la tuile ne
  // bouge qu'à l'équipement. Uniquement quand le moteur peut résoudre
  // l'armure (CA explicite, famille ou base) — sinon on resterait sur le
  // « sans armure 10 + DEX » du porteur.
  const armorAc = useMemo(() => {
    if (item.category !== 'armor') return null;
    if (
      item.acBase === null &&
      !item.armorFamily &&
      !item.baseArmor &&
      !resolveMagicArmorBase(item).base
    )
      return null;
    return computeAC(
      [{ item, equipped: true }],
      abilityModifier(character.dexterity ?? 10),
      false,
      undefined,
      appLang(),
    );
  }, [item, character]);

  // Locations available to move this item to (everything except the active one)
  const otherLocations = locations.filter((l) => l.id !== activeLocationId);
  const canMove = otherLocations.length > 0;
  // Row is expandable if it has details OR if there's a move action to reveal
  const canExpand = hasDetails || (canMove && canEdit);

  const [draftQty, setDraftQty] = useState<string>(String(quantity));
  useEffect(() => {
    setDraftQty(String(quantity));
  }, [quantity]);

  // Déplacement partiel : la destination choisie attend sa quantité. Quantité
  // unique → départ direct (comportement historique, pas d'étape de plus).
  const [pendingMove, setPendingMove] = useState<number | null>(null);
  const [moveQty, setMoveQty] = useState(1);
  const requestMove = (locationId: number) => {
    if (quantity <= 1) {
      onMoveLocation(locationId, 1);
      return;
    }
    setPendingMove(locationId);
    setMoveQty(quantity);
  };

  const commitDraft = () => {
    const parsed = Number(draftQty);
    if (!Number.isFinite(parsed)) {
      setDraftQty(String(quantity));
      return;
    }
    const next = Math.floor(parsed);
    if (next !== quantity) onSetQuantity(next);
    else setDraftQty(String(quantity));
  };

  return (
    <li
      className={`card overflow-hidden ${flashed ? 'row-flash' : ''} ${
        entry.equipped ? 'ring-1 ring-gold-400/40' : ''
      } ${confirmingDelete ? 'ring-2 ring-red-500 pulse-warn' : ''}`}
    >
      <div className="p-3 sm:p-4">
        {/* Confirm-delete state */}
        {confirmingDelete ? (
          <div className="flex items-center justify-between gap-3 py-1">
            <span className="text-sm font-medium text-red-700">
              {t('rangee.retirer.itemname.confirm', { itemName: itemName })}
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={onCancelDelete}
                className="btn-ghost text-ink-700 text-sm"
              >
                {t('rangee.annuler')}
              </button>
              <button
                type="button"
                onClick={onConfirmDelete}
                className="btn-primary text-sm bg-red-600 hover:brightness-90"
              >
                {t('rangee.retirer')}
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* Row 1: star toggle + item name (full width on mobile) */}
            <div className="flex items-start gap-2 sm:gap-3">
              {/* Equipped toggle — star icon */}
              {canEdit ? (
                <button
                  type="button"
                  onClick={onToggleEquipped}
                  disabled={busy}
                  className={`shrink-0 mt-0.5 text-lg leading-none transition-colors ${
                    entry.equipped ? 'text-gold-600' : 'text-ink-400/40 hover:text-ink-400'
                  }`}
                  aria-label={t('rangee.equip.desequip.itemname', {
                    entry_equipped: entry.equipped ? t('rangee.desequiper') : t('rangee.equiper'),
                    itemName: itemName,
                  })}
                  aria-pressed={entry.equipped}
                  title={entry.equipped ? t('rangee.equipe') : t('rangee.non.equipe')}
                >
                  {entry.equipped ? <Glyph name="star" /> : <Glyph name="star-outline" />}
                </button>
              ) : (
                <span
                  className={`shrink-0 mt-0.5 text-lg leading-none ${entry.equipped ? 'text-gold-600' : 'text-ink-400/40'}`}
                  title={entry.equipped ? t('rangee.equipe') : t('rangee.non.equipe')}
                >
                  {entry.equipped ? <Glyph name="star" /> : <Glyph name="star-outline" />}
                </span>
              )}

              {/* Main content — click to expand details */}
              <button
                type="button"
                onClick={canExpand ? onToggleExpand : undefined}
                className="min-w-0 flex-1 text-left"
                aria-expanded={expanded}
                aria-label={t('rangee.itemname.quantity.exemplaire.quantity.1.s', {
                  itemName: itemName,
                  quantity: quantity,
                  s: quantity > 1 ? t('commun.pluriel.s') : '',
                  illus: item.hasImage ? `, ${t('rangee.illustre')}` : '',
                })}
              >
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-medium truncate">{itemName}</span>
                  {item.rarity !== 'none' && <RarityBadge rarity={item.rarity} />}
                  {/* L'imprégnation se retire depuis l'onglet Traits. */}
                  {infusion && (
                    <Chip
                      tone="gold"
                      title={t('rangee.impregnee.title', { name: defName(infusion) })}
                    >
                      <Glyph name="spark" /> {defName(infusion)}
                    </Chip>
                  )}
                  {item.hasImage && (
                    <span
                      aria-hidden="true"
                      title={t('rangee.illustration.touche.la.ligne.pour.la')}
                      className="ml-0.5 text-sm text-ink-400"
                    >
                      <Glyph name="map" />
                    </span>
                  )}
                  {canExpand && (
                    <span
                      className={`text-ink-400 text-xs chevron ${expanded ? 'is-open' : 'is-closed'}`}
                    >
                      ▼
                    </span>
                  )}
                </div>
              </button>

              {/* On desktop, stepper stays inline on the right */}
              {canEdit ? (
                <div className="hidden sm:flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => onStep(-1)}
                    disabled={busy}
                    className="w-8 h-8 rounded-lg bg-parchment-200 hover:bg-parchment-300 disabled:opacity-50 text-sm font-medium flex items-center justify-center transition-colors"
                    aria-label={t('rangee.diminuer.itemname', { itemName: itemName })}
                  >
                    −
                  </button>
                  <QtyInput
                    itemName={itemName}
                    value={draftQty}
                    onValueChange={setDraftQty}
                    onCommit={commitDraft}
                    busy={busy}
                  />
                  <button
                    type="button"
                    onClick={() => onStep(1)}
                    disabled={busy}
                    className="w-8 h-8 rounded-lg bg-parchment-200 hover:bg-parchment-300 disabled:opacity-50 text-sm font-medium flex items-center justify-center transition-colors"
                    aria-label={t('rangee.augmenter.itemname', { itemName: itemName })}
                  >
                    +
                  </button>
                </div>
              ) : (
                <span className="hidden sm:inline text-sm text-ink-500 shrink-0">× {quantity}</span>
              )}
            </div>

            {/* Row 2 (mobile only): weight info + transfer + stepper side by side */}
            <div className="flex items-center justify-between gap-2 mt-1.5 sm:hidden pl-7">
              <div className="flex items-center gap-2 text-xs text-ink-500 min-w-0">
                <WeightBadge weightKg={effectiveWeightKg} />
                {totalWeight !== null && quantity > 1 && (
                  <span className="text-ink-400">
                    × {quantity} = {totalWeight.toFixed(1)} kg
                  </span>
                )}
                {canEdit && (
                  <button
                    type="button"
                    onClick={onTransfer}
                    disabled={busy}
                    className="text-ink-400 hover:text-blood-500 text-xs underline"
                    aria-label={t('rangee.transferer.itemname', { itemName: itemName })}
                  >
                    ↗
                  </button>
                )}
              </div>
              {canEdit ? (
                <div className="flex items-center gap-0.5 shrink-0">
                  <StepButton
                    onClick={() => onStep(-1)}
                    disabled={busy}
                    label={t('rangee.diminuer.itemname', { itemName: itemName })}
                  >
                    −
                  </StepButton>
                  <QtyInput
                    itemName={itemName}
                    value={draftQty}
                    onValueChange={setDraftQty}
                    onCommit={commitDraft}
                    busy={busy}
                    compact
                  />
                  <StepButton
                    onClick={() => onStep(1)}
                    disabled={busy}
                    label={t('rangee.augmenter.itemname', { itemName: itemName })}
                  >
                    +
                  </StepButton>
                </div>
              ) : (
                <span className="text-sm text-ink-500 shrink-0">× {quantity}</span>
              )}
            </div>

            {/* Desktop: weight info + transfer stays under the name */}
            <div className="hidden sm:flex items-center gap-3 mt-1 ml-7 text-xs text-ink-500">
              <WeightBadge weightKg={effectiveWeightKg} />
              {totalWeight !== null && quantity > 1 && (
                <span className="text-ink-400">
                  × {quantity} = {totalWeight.toFixed(1)} kg
                </span>
              )}
              {canEdit && (
                <button
                  type="button"
                  onClick={onTransfer}
                  disabled={busy}
                  className="text-ink-400 hover:text-blood-500 underline"
                  aria-label={t('rangee.transferer.itemname', { itemName: itemName })}
                >
                  {t('rangee.transferer')}
                </button>
              )}
            </div>

            {/* Expanded: details + secondary actions (progressive disclosure) */}
            {canExpand && (
              <div className={`expand-grid mt-3 ${expanded ? '' : 'is-collapsed'}`}>
                <div className="expand-inner">
                  <div className="border-t border-parchment-200 pt-3 space-y-2">
                    {lazyDescription && (
                      <p className="text-sm text-ink-700 whitespace-pre-line">{lazyDescription}</p>
                    )}
                    {item.aliases && item.aliases.length > 0 && (
                      <p className="text-xs text-ink-400">
                        {t('rangee.aussi.connu.sous', { aliases: item.aliases.join(', ') })}
                      </p>
                    )}
                    {/* Illustration en châssis — montée à l'ouverture seulement
                        (zéro requête tant que la ligne est repliée) ; la
                        description est la légende, l'image est la pièce.
                        Ligne éditable → la visionneuse gagne les outils
                        d'annotation (dessin/notes sur l'exemplaire). */}
                    {expanded && item.hasImage && (
                      <ItemVignette
                        itemId={item.id}
                        name={itemName}
                        imageRev={item.imageRev}
                        editableEntryId={canEdit ? entry.id : undefined}
                      />
                    )}
                    {/* Computed attack & damage from character stats (weapons) */}
                    {item.category === 'weapon' &&
                      (() => {
                        const stats = weaponStats;
                        if (!stats) return null;
                        const abilityLabel = abilityShort(stats.ability);
                        const archery =
                          character.fightingStyle === 'archery' && stats.ranged ? 2 : 0;
                        const profBonus = proficiencyBonus(character.level ?? 1);
                        const breakdown =
                          `d20 ${formatModifier(stats.attackBonus - (stats.proficient ? profBonus : 0) - stats.magicBonus - archery)} (${abilityLabel})` +
                          (stats.proficient ? ` + ${profBonus} (${t('rangee.maitrise')})` : '') +
                          (archery > 0 ? ` + ${archery} (${t('rangee.archerie')})` : '') +
                          (stats.magicBonus > 0
                            ? ` + ${stats.magicBonus} (${t('rangee.magique')})`
                            : '');
                        return (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Chip
                              tone={stats.proficient ? 'red' : 'amber'}
                              title={
                                stats.proficient
                                  ? t('survie.attaque.breakdown', { breakdown: breakdown })
                                  : t('rangee.attaque.non.qualifie', { breakdown: breakdown })
                              }
                            >
                              <Glyph name="target" /> {formatModifier(stats.attackBonus)}
                              {!stats.proficient && <Glyph name="warn" />}
                            </Chip>
                            {stats.damageStr && (
                              <Chip
                                tone="orange"
                                title={`${t('rangee.degats', {
                                  damageStr: stats.damageStr,
                                  abilityLabel: abilityLabel,
                                })}${
                                  stats.magicBonus > 0
                                    ? t('rangee.degats.magique', { magicBonus: stats.magicBonus })
                                    : ''
                                }`}
                              >
                                <Glyph name="combat" /> {stats.damageStr}
                                {stats.damageTypeFr ? ` ${damageType(stats.damageTypeFr)}` : ''}
                              </Chip>
                            )}
                            {stats.versatileDamageStr && (
                              <Chip tone="orange" soft title={t('rangee.degats.a.deux.mains')}>
                                {stats.versatileDamageStr} {t('rangee.deux.mains')}
                              </Chip>
                            )}
                            {stats.magicBonus > 0 && (
                              <Chip tone="gold" className="font-semibold">
                                <Glyph name="spark" /> +{stats.magicBonus}
                              </Chip>
                            )}
                            {stats.presumedBase && (
                              <span className="text-[10px] text-ink-400 italic">
                                {t('rangee.base.presumee')}
                              </span>
                            )}
                          </div>
                        );
                      })()}
                    {/* CA calculée de l'armure sur ce porteur (armures
                        custom comprises — la famille explicite pilote le
                        calcul) : chip informative, breakdown en title. */}
                    {armorAc && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Chip
                          tone="orange"
                          title={`${t('rangee.ca.calcullee')} — ${armorAc.source}`}
                        >
                          <Glyph name="shield" /> {armorAc.ac}
                        </Chip>
                        {item.magicBonus != null && item.magicBonus > 0 && (
                          <Chip tone="gold" className="font-semibold">
                            <Glyph name="spark" /> +{item.magicBonus}
                          </Chip>
                        )}
                      </div>
                    )}
                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-500">
                      {item.category === 'armor' &&
                        entry.equipped &&
                        !isProficientWithArmor(item, character) && (
                          <span className="font-semibold text-amber-600">
                            {t('rangee.armure.non.maitrisee')}
                          </span>
                        )}
                      {item.acBase !== null && <span>{t('rangee.ca', { ac: item.acBase })}</span>}
                      {item.acBase === null &&
                        item.category === 'armor' &&
                        (() => {
                          const magic = resolveMagicArmorBase(item);
                          if (magic.shield) return <span>{t('rangee.bouclier.2.a.la.ca')}</span>;
                          if (!magic.base) return null;
                          return (
                            <span>
                              {t('rangee.ca.base', {
                                ac: magic.base.acBase,
                                bonus: magic.magicBonus > 0 ? ` +${magic.magicBonus}` : '',
                                name: mundaneArmorLabel(magic.base),
                              })}
                            </span>
                          );
                        })()}
                      {item.strMin !== null && (
                        <span>{t('rangee.for.min', { min: item.strMin })}</span>
                      )}
                      {item.stealthDisadvantage && (
                        <span>
                          <Glyph name="hide" /> {t('rangee.desavantage.discretion')}
                        </span>
                      )}
                      {item.properties &&
                        item.properties.filter((p) => p !== 'monk').length > 0 && (
                          <span>
                            {t('rangee.proprietes', {
                              properties: item.properties
                                .filter((p) => p !== 'monk')
                                .map((p) => weaponPropertyLabel(p) ?? p)
                                .join(', '),
                            })}
                          </span>
                        )}
                    </div>
                    {entry.notes && (
                      <p className="text-xs text-ink-500 italic">
                        {t('rangee.note', { note: entry.notes })}
                      </p>
                    )}
                    {/* Move to another storage location */}
                    {canMove && canEdit && (
                      <label className="flex items-center gap-2 pt-1 text-sm text-ink-600">
                        <span className="shrink-0">{t('rangee.deplacer.vers')}</span>
                        <select
                          className="input py-1 text-sm flex-1 min-w-0"
                          value=""
                          disabled={busy}
                          onChange={(e) => {
                            const val = e.target.value;
                            if (val !== '') requestMove(Number(val));
                            // Reset so the same target can be re-selected later
                            e.target.value = '';
                          }}
                          aria-label={t('rangee.deplacer.itemname.vers.un.autre.emplacement', {
                            itemName: itemName,
                          })}
                        >
                          <option value="" disabled>
                            {t('rangee.choisir')}
                          </option>
                          {otherLocations.map((l) => (
                            <option key={l.id} value={l.id}>
                              <Glyph name={LOCATION_TYPE_ICON[l.type]} /> {l.name}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                    {/* Quantité à déplacer : la destination est choisie, on
                        demande COMBIEN part (défaut : tout). Une seule unité
                        ne passe jamais ici (départ direct au select). */}
                    {pendingMove !== null && (
                      <div
                        className="flex flex-wrap items-end gap-2 pt-1 rounded-lg bg-parchment-100 p-2"
                        role="group"
                        aria-label={t('rangee.deplacer.quantite.aria', { itemName: itemName })}
                      >
                        <div className="flex-1 min-w-24">
                          <label className="label text-xs" htmlFor={`move-qty-${entry.id}`}>
                            {t('rangee.deplacer.quantite.max', { maxQty: quantity })}
                          </label>
                          <NumberField
                            id={`move-qty-${entry.id}`}
                            min={1}
                            max={quantity}
                            className="input py-1 text-sm"
                            value={moveQty}
                            onChange={(n) => setMoveQty(n)}
                          />
                        </div>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => {
                            const target = pendingMove;
                            setPendingMove(null);
                            onMoveLocation(target, Math.max(1, Math.min(moveQty, quantity)));
                          }}
                          className="btn-primary min-h-11 px-4 text-sm"
                        >
                          {t('rangee.deplacer.confirmer')}
                        </button>
                        <button
                          type="button"
                          onClick={() => setPendingMove(null)}
                          className="btn-secondary min-h-11 px-4 text-sm"
                        >
                          {t('common.cancel')}
                        </button>
                      </div>
                    )}
                    {/* Secondary action: remove (destructive, stays in expanded panel) */}
                    {canEdit && (
                      <div className="flex items-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => onStep(-1)}
                          disabled={busy}
                          className="btn-ghost text-sm text-red-700 hover:bg-red-50"
                          aria-label={t('rangee.retirer.itemname', { itemName: itemName })}
                        >
                          {t('rangee.retirer.du.sac')}
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </li>
  );
}
