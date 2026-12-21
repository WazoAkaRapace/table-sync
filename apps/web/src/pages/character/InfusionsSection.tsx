/**
 * Imprégnations d'artificier — sous-section du catalogue de classe.
 *
 * Deux limites, comme la table de la classe : les imprégnations CONNUES
 * (lignes de trait du catalogue, choisies ici) et, pour chacune à cible,
 * l'OBJET imprégné qui en porte la version magique. Imprégner retire une
 * unité d'une ligne de la fiche pour poser sa version « +1 » au même
 * emplacement (l'API garde les limites) ; retirer la rend — où que l'objet
 * soit porté (RAW : sans action, à tout moment).
 */
import {
  type Character,
  type CharacterFeature,
  type InventoryEntry,
  classLevelOf,
  renderFeatureTemplate,
} from '@table-sync/shared';
import {
  type ArtificerInfusedObject,
  type ArtificerInfusion,
  type ArtificerInfusionProblem,
  type ArtificerInfusionState,
  ARTIFICER_INFUSIONS,
  artificerInfusedItems,
  artificerInfusionsKnown,
  infusionTargetProblem,
  isArtificerInfusionId,
} from '@table-sync/shared/artificerInfusions';
import { type ReactNode, useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import api from '../../api';
import { Glyph } from '../../components/Glyph';
import { EmptyState, ErrorMsg, Modal } from '../../components/ui';
import { appLang } from '../../i18n';
import { useResyncOnReconnect, useSyncEvent } from '../../sync';
import { defDesc, defName } from '../CharacterFeaturesTab-lib';
import { AddedTag, LockBadge, PickButton, PicksRow, PicksSection } from './CatalogPicks';

/** Raisons qui grisent une ligne de la bonne famille (objet magique, déjà
 *  imprégné, sans la propriété lancer) — les autres familles ne se listent pas. */
const FAMILY_PROBLEMS = new Set<ArtificerInfusionProblem>([
  'magical',
  'already-infused',
  'not-thrown',
]);

const objectName = (o: ArtificerInfusedObject): string =>
  appLang() === 'en' ? o.name : (o.nameFr ?? o.name);

export function InfusionsSection({
  character,
  charId,
  features,
  onAdd,
  onError,
}: {
  character: Character;
  charId: number;
  /** Toute liste de traits recharge les objets imprégnés (retrait d'une
   *  imprégnation connue depuis la grille, remise à niveau…). */
  features: CharacterFeature[];
  onAdd: (inf: ArtificerInfusion) => Promise<void>;
  onError: (msg: string) => void;
}) {
  const { t } = useTranslation();
  const level = classLevelOf(character, 'Artificier');
  const knownMax = artificerInfusionsKnown(level);
  const infusedMax = artificerInfusedItems(level);
  const [state, setState] = useState<ArtificerInfusionState | null>(null);
  // Une lecture en échec n'est pas un résultat vide : l'état lu reste affiché
  // (jamais remplacé par « 0 objet ») et la reprise est proposée sur place.
  const [loadFailed, setLoadFailed] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [addingId, setAddingId] = useState<string | null>(null);
  const [imbuing, setImbuing] = useState<ArtificerInfusion | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await api.get(`/api/characters/${charId}/infusions`);
      setState(res.data);
      setLoadFailed(false);
    } catch {
      // L'état lu reste tel quel : la reprise est proposée, et l'état se relit
      // au prochain rafraîchissement (événement, reconnexion).
      setLoadFailed(true);
    }
  }, [charId]);

  useEffect(() => {
    void load();
  }, [load, features]);
  useResyncOnReconnect(() => void load());

  // L'objet prêté vit sur une AUTRE fiche : toute écriture d'inventaire du
  // groupe peut avoir déplacé ou rendu un objet imprégné. Les événements de
  // fiche d'un AUTRE personnage suivent le même chemin ; ceux de la fiche
  // passent par la liste de traits du parent (effet sur `features`).
  const partyId = character.partyId ? Number(character.partyId) : undefined;
  useSyncEvent(
    (event) => {
      if (event.partyId !== partyId) return;
      // Un porteur supprimé (party:change action stats) : son objet imprégné
      // redevient orphelin, la lecture le balaye et libère la place.
      const holderGone =
        event.type === 'party:change' && event.action === 'stats' && !!event.characterId;
      const ownSheet = event.type === 'character:change' && event.characterId === charId;
      if (
        holderGone ||
        (!ownSheet && (event.type === 'inventory:change' || event.type === 'character:change'))
      ) {
        void load();
      }
    },
    [partyId, charId],
  );

  const knownIds = features.map((f) => f.catalogId).filter(isArtificerInfusionId);
  const objects = state?.objects ?? [];
  const held = objects.filter((o) => o.holders.length > 0).length;
  const objectsFull = held >= infusedMax;

  const addRow = async (inf: ArtificerInfusion) => {
    setAddingId(inf.id);
    try {
      await onAdd(inf);
    } finally {
      setAddingId(null);
    }
  };

  const release = async (obj: ArtificerInfusedObject) => {
    try {
      await api.post(`/api/characters/${charId}/infusions/release`, { itemId: obj.itemId });
      await load();
    } catch (err: unknown) {
      onError(
        (err as { response?: { data?: { error?: string } } })?.response?.data?.error ??
          t('traits.impregnations.erreur'),
      );
    }
  };

  const placedOf = (inf: ArtificerInfusion): ArtificerInfusedObject[] =>
    objects.filter((o) => o.infusionId === inf.id);

  const actionOf = (inf: ArtificerInfusion, knownCount: number): ReactNode => {
    const placed = placedOf(inf)[0];
    return (
      <>
        {/* Marque « ajouté » : seulement sans objet à poser — sinon une action
            (poser, retirer) dit déjà que l’imprégnation est connue, et le nom
            garde sa place sur mobile. */}
        {knownCount > 0 && !inf.target && <AddedTag />}
        {placed && (
          <button
            type="button"
            onClick={() => void release(placed)}
            className="text-xs px-3 min-h-[44px] rounded-lg shrink-0 bg-parchment-200 text-ink-700 hover:bg-parchment-300 transition-colors"
            title={t('traits.impregnations.retirer.name', { item: objectName(placed) })}
            aria-label={t('traits.impregnations.retirer.name', { item: objectName(placed) })}
          >
            {t('traits.impregnations.retirer')}
          </button>
        )}
        {inf.target && knownCount > 0 && !placed && (
          <button
            type="button"
            onClick={() => setImbuing(inf)}
            disabled={objectsFull}
            className={`text-xs px-3 min-h-[44px] rounded-lg shrink-0 transition-colors ${
              objectsFull
                ? 'bg-parchment-200 text-ink-400 cursor-not-allowed'
                : 'bg-gold-500 text-white hover:bg-gold-600'
            }`}
            title={
              objectsFull
                ? t('traits.impregnations.plafond.objets')
                : t('traits.impregnations.poser.name', { name: defName(inf) })
            }
            aria-label={
              objectsFull
                ? t('traits.impregnations.plafond.objets')
                : t('traits.impregnations.poser.name', { name: defName(inf) })
            }
          >
            {t('traits.impregnations.poser')}
          </button>
        )}
        {(inf.repeatable || knownCount === 0) && (
          <PickButton
            locked={(inf.prereqLevel ?? 0) > level}
            lockTitle={t('traits.impregnations.raison.niveau', { level: inf.prereqLevel })}
            lockedAriaLabel={t('traits.impregnations.raison.full', {
              name: defName(inf),
              raison: t('traits.impregnations.raison.niveau', { level: inf.prereqLevel }),
            })}
            atCap={knownIds.length >= knownMax}
            capTitle={t('traits.impregnations.plafond')}
            busy={addingId === inf.id}
            onAdd={() => void addRow(inf)}
            addTitle={t('traits.impregnations.ajouter')}
            addAriaLabel={t('traits.impregnations.ajouter.name', { name: defName(inf) })}
          />
        )}
      </>
    );
  };

  return (
    <PicksSection
      title={t('traits.impregnations.titre')}
      counters={
        <>
          <span data-tuto="impregnations-compteur">
            {t('traits.impregnations.compteur', { known: knownIds.length, max: knownMax })}
          </span>
          <span data-tuto="impregnations-objets">
            {t('traits.impregnations.objets', { count: held, max: infusedMax })}
          </span>
        </>
      }
      notice={knownIds.length >= knownMax ? t('traits.impregnations.plafond.court') : undefined}
    >
      {loadFailed && (
        <div className="p-3">
          <ErrorMsg
            message={t('traits.impregnations.erreur.chargement')}
            onRetry={() => void load()}
          />
        </div>
      )}
      {[...ARTIFICER_INFUSIONS]
        .sort((a, b) => a.name.localeCompare(b.name, 'fr'))
        .map((inf) => {
          const knownCount = knownIds.filter((id) => id === inf.id).length;
          const levelLocked = (inf.prereqLevel ?? 0) > level;
          const reason = t('traits.impregnations.raison.niveau', { level: inf.prereqLevel });
          return (
            <PicksRow
              key={inf.id}
              name={defName(inf)}
              expanded={expandedId === inf.id}
              onToggle={() => setExpandedId(expandedId === inf.id ? null : inf.id)}
              badges={
                <>
                  {levelLocked && <LockBadge title={reason}>{reason}</LockBadge>}
                  {inf.repeatable && knownCount > 1 && (
                    <span className="text-[10px] text-ink-500 shrink-0 tabular-nums">
                      ×{knownCount}
                    </span>
                  )}
                </>
              }
              action={actionOf(inf, knownCount)}
              subline={
                placedOf(inf)[0] && <PlacedTag object={placedOf(inf)[0]} ownCharacterId={charId} />
              }
              detail={renderFeatureTemplate(defDesc(inf), character)}
            />
          );
        })}
      {imbuing && (
        <ImbueModal
          charId={charId}
          infusion={imbuing}
          onClose={() => setImbuing(null)}
          onError={onError}
          onDone={() => {
            setImbuing(null);
            void load();
          }}
        />
      )}
    </PicksSection>
  );
}

/** L'objet imprégné en place : son nom, qui le porte (et s'il est porté). */
function PlacedTag({
  object,
  ownCharacterId,
}: {
  object: ArtificerInfusedObject;
  ownCharacterId: number;
}) {
  const { t } = useTranslation();
  const holder = object.holders[0];
  const who = !holder
    ? t('traits.impregnations.orphelin')
    : [
        holder.characterId === ownCharacterId
          ? t('traits.impregnations.porteur.toi')
          : holder.characterName,
        holder.equipped ? t('traits.impregnations.equipe') : null,
      ]
        .filter(Boolean)
        .join(' · ');
  return (
    <span className="text-xs text-ink-600 shrink-0 inline-flex items-center gap-1 min-w-0">
      <Glyph name="spark" />
      <span className="truncate">{objectName(object)}</span>
      <span className="text-ink-400 shrink-0">· {who}</span>
    </span>
  );
}

function ImbueModal({
  charId,
  infusion,
  onClose,
  onError,
  onDone,
}: {
  charId: number;
  infusion: ArtificerInfusion;
  onClose: () => void;
  onError: (msg: string) => void;
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const [entries, setEntries] = useState<InventoryEntry[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [busyId, setBusyId] = useState<number | null>(null);

  // Un échec de lecture n'affiche PAS « aucun objet ne convient » : la modale
  // propose de recharger la liste.
  useEffect(() => {
    let alive = true;
    api
      .get(`/api/characters/${charId}/inventory`)
      .then((res) => {
        if (alive) {
          setEntries(res.data?.entries ?? []);
          setLoadFailed(false);
        }
      })
      .catch(() => {
        if (alive) setLoadFailed(true);
      });
    return () => {
      alive = false;
    };
  }, [charId, attempt]);

  // Lignes de la bonne famille : les objets éligibles d'abord, puis ceux
  // refusés avec leur raison (objet magique, déjà imprégné…).
  const rows = (entries ?? [])
    .map((entry) => ({ entry, problem: infusionTargetProblem(infusion, entry.item) }))
    .filter(
      ({ entry, problem }) =>
        problem === null ||
        FAMILY_PROBLEMS.has(problem) ||
        (problem === 'not-focus' && entry.item.category === 'gear'),
    );
  const byName = (a: { entry: InventoryEntry }, b: { entry: InventoryEntry }) =>
    a.entry.item.name.localeCompare(b.entry.item.name, 'fr');
  const eligible = rows.filter((r) => r.problem === null).sort(byName);
  const visible = [...eligible, ...rows.filter((r) => r.problem !== null).sort(byName)];

  const choose = async (entry: InventoryEntry) => {
    setBusyId(entry.id);
    try {
      await api.post(`/api/characters/${charId}/infusions/imbue`, {
        inventoryId: entry.id,
        infusionId: infusion.id,
      });
      onDone();
    } catch (err: unknown) {
      onError(
        (err as { response?: { data?: { error?: string } } })?.response?.data?.error ??
          t('traits.impregnations.erreur'),
      );
      setBusyId(null);
    }
  };

  return (
    <Modal open onClose={onClose} title={t('traits.impregnations.choisir.titre')}>
      <div className="space-y-3">
        <p className="text-xs text-ink-500">
          {t('traits.impregnations.choisir.aide', { name: defName(infusion) })}
        </p>
        {entries === null ? (
          <p className="text-sm text-ink-400 animate-pulse">{t('traits.chargement')}</p>
        ) : loadFailed ? (
          <ErrorMsg
            message={t('traits.impregnations.choisir.erreur')}
            onRetry={() => setAttempt((n) => n + 1)}
          />
        ) : visible.length === 0 ? (
          <EmptyState
            icon={<Glyph name="search" />}
            title={t('traits.impregnations.choisir.aucun')}
            hint={t('traits.impregnations.choisir.aide', { name: defName(infusion) })}
          />
        ) : (
          <ul className="divide-y divide-parchment-100 rounded-lg border border-parchment-200 overflow-hidden max-h-[50vh] overflow-y-auto">
            {visible.map(({ entry, problem }) => {
              const reason = problem ? t(`traits.impregnations.raison.${problem}`) : null;
              return (
                <li key={entry.id} className="bg-parchment-50/60">
                  <button
                    type="button"
                    onClick={() => void choose(entry)}
                    disabled={problem !== null || busyId !== null}
                    className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 text-left min-h-[44px] ${
                      problem === null
                        ? 'hover:bg-parchment-100 disabled:opacity-50'
                        : 'cursor-not-allowed'
                    }`}
                    title={
                      reason ?? t('traits.impregnations.poser.name', { name: entry.item.name })
                    }
                    aria-label={
                      reason ?? t('traits.impregnations.poser.name', { name: entry.item.name })
                    }
                  >
                    <span className="text-sm font-medium text-ink-800 min-w-0">
                      {entry.item.name}
                      {entry.quantity > 1 && (
                        <span className="text-ink-400 font-normal"> ×{entry.quantity}</span>
                      )}
                    </span>
                    <span
                      className={`text-xs shrink-0 ${
                        problem === null ? 'text-gold-700 font-semibold' : 'text-ink-400'
                      }`}
                    >
                      {problem === null
                        ? busyId === entry.id
                          ? '…'
                          : entry.equipped
                            ? `${t('traits.impregnations.choisir.poser')} · ${t('traits.impregnations.equipe')}`
                            : t('traits.impregnations.choisir.poser')
                        : reason}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Modal>
  );
}
