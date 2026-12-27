import { useState, type Dispatch, type SetStateAction } from 'react';
import type { GmaEntitiesResponse, GmaEntity, GmaEntitySessionRef, Npc } from '@table-sync/shared';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { ConfirmButton, Modal } from '../components/ui';
import { Glyph } from '../components/Glyph';
import { toRoman } from '../utils';
import { STATUS_DOT_CLASS, gmaDateLabel, normalizeName } from './npc-parts';

// ---------- GM Assistant: shared bits ----------

/** « Vu en séance — I · III » — the chronicle's own ordinals, doors into it. */
export function GmaSessionOrdinals({
  sessions,
  partyId,
  className = '',
}: {
  sessions: GmaEntitySessionRef[];
  partyId: string;
  className?: string;
}) {
  const { t } = useTranslation();
  if (sessions.length === 0) return null;
  return (
    <p className={`text-xs text-ink-500 flex items-center flex-wrap gap-1 ${className}`}>
      <span>
        {t('pnj.gma.vu.en.seance')} <span aria-hidden="true">—</span>
      </span>
      {sessions.map((s, i) => (
        <span key={s.id} className="flex items-center gap-1">
          {i > 0 && <span aria-hidden="true">·</span>}
          <Link
            to={`/party/${partyId}/chronique?seance=${s.id}`}
            className="font-display text-gold-700 hover:underline"
            title={s.title}
          >
            {toRoman(s.ordinal)}
          </Link>
        </span>
      ))}
    </p>
  );
}

// ---------- GM Assistant: entity actions (bottom card from the rail's ＋) ----------

export function GmaEntitySheetModal({
  entity,
  suggestion,
  partyId,
  busy,
  onImport,
  onLinkSuggestion,
  onPickOther,
  onDiscard,
  onClose,
}: {
  entity: GmaEntity;
  /** Registry NPC carrying the same name — the one-tap link target. */
  suggestion: Npc | null;
  partyId: string;
  busy: boolean;
  onImport: () => void;
  onLinkSuggestion: (npc: Npc) => void;
  onPickOther: () => void;
  onDiscard: () => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();

  return (
    <Modal open={true} onClose={busy ? () => {} : onClose} title={entity.name}>
      <div className="space-y-4">
        {entity.description ? (
          <p className="text-sm text-ink-700 whitespace-pre-line">{entity.description}</p>
        ) : (
          <p className="text-sm text-ink-400 italic">{t('pnj.gma.sans.description')}</p>
        )}
        <GmaSessionOrdinals sessions={entity.sessions} partyId={partyId} className="text-ink-400" />
        <div className="flex flex-col gap-2 pt-1">
          {suggestion ? (
            <>
              <button
                type="button"
                onClick={() => onLinkSuggestion(suggestion)}
                disabled={busy}
                className="btn-primary w-full"
              >
                {t('pnj.gma.lier.a', { name: suggestion.name })}
              </button>
              <button
                type="button"
                onClick={onImport}
                disabled={busy}
                className="btn-secondary w-full"
              >
                {busy ? t('pnj.gma.en.cours') : t('pnj.gma.ajouter.au.registre')}
              </button>
              <button
                type="button"
                onClick={onPickOther}
                disabled={busy}
                className="text-xs px-2 py-2 min-h-11 rounded-lg text-ink-500 hover:bg-parchment-100 disabled:opacity-50"
              >
                {t('pnj.gma.autre.pnj')}
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={onImport}
                disabled={busy}
                className="btn-primary w-full"
              >
                {busy ? t('pnj.gma.en.cours') : t('pnj.gma.ajouter.au.registre')}
              </button>
              <button
                type="button"
                onClick={onPickOther}
                disabled={busy}
                className="btn-secondary w-full"
              >
                {t('pnj.gma.lier.a.un.pnj.existant')}
              </button>
            </>
          )}
        </div>
        {/* Écarter — a light, reversible gesture: encre, two-step, not blood */}
        <div className="pt-2 border-t border-parchment-200">
          {busy ? (
            <button type="button" disabled className="btn-ghost w-full min-h-11 text-ink-400">
              {t('pnj.gma.en.cours')}
            </button>
          ) : (
            <ConfirmButton
              onConfirm={onDiscard}
              className="btn-ghost w-full min-h-11 text-ink-500 hover:bg-parchment-100"
              confirmChildren={t('pnj.gma.ecarter.confirm')}
            >
              {t('pnj.gma.ecarter')}
            </ConfirmButton>
          )}
        </div>
      </div>
    </Modal>
  );
}

// ---------- GM Assistant: discarded entities (restore) ----------

export function GmaDiscardedModal({
  entities,
  busyEntityId,
  onRestore,
  onClose,
}: {
  entities: GmaEntity[];
  busyEntityId: string | null;
  onRestore: (entity: GmaEntity) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();

  return (
    <Modal open={true} onClose={onClose} title={t('pnj.gma.ecartes.titre')}>
      <div className="space-y-3">
        <p className="text-sm text-ink-500">{t('pnj.gma.ecartes.hint')}</p>
        <ul className="divide-y divide-parchment-200 -mx-1 px-1">
          {entities.map((e) => (
            <li key={e.id} className="flex items-center justify-between gap-3 py-2">
              <div className="min-w-0">
                <p className="text-sm font-medium text-ink-800 truncate">{e.name}</p>
                {e.description && (
                  <p className="mt-0.5 text-xs text-ink-400 line-clamp-1 whitespace-pre-line">
                    {e.description}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => onRestore(e)}
                disabled={busyEntityId === e.id}
                className="shrink-0 min-h-11 px-3 rounded-lg border border-parchment-300 bg-parchment-50 text-ink-800 text-sm font-medium hover:bg-parchment-100 disabled:opacity-50"
              >
                {busyEntityId === e.id ? t('pnj.gma.en.cours') : t('pnj.gma.restaurer')}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </Modal>
  );
}

// ---------- GM Assistant: link confirm (append proposal) ----------

export function GmaLinkConfirmModal({
  entity,
  npc,
  mayAppend,
  reconcileWith,
  busy,
  onLink,
  onClose,
}: {
  entity: GmaEntity;
  npc: Npc;
  /** Entity has a description AND the actor may edit this NPC's content. */
  mayAppend: boolean;
  /** Other GMA entities already carried by this NPC — the link réconcilies. */
  reconcileWith: GmaEntity[];
  busy: boolean;
  onLink: (append: boolean) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const otherNames = reconcileWith.map((e) => `« ${e.name} »`).join(', ');

  return (
    <Modal
      open={true}
      onClose={busy ? () => {} : onClose}
      title={t('pnj.gma.lier.titre', { entity: entity.name, name: npc.name })}
    >
      <div className="space-y-3">
        <p className="text-sm text-ink-600">
          {t('pnj.gma.lier.corps', { entity: entity.name, name: npc.name })}
        </p>
        {reconcileWith.length > 0 && (
          <p className="text-xs text-ink-600 rounded-lg border border-gold-300 bg-gold-100/60 p-2.5">
            {t('pnj.gma.lier.reconciliation', { name: npc.name, names: otherNames })}
          </p>
        )}
        {mayAppend ? (
          <>
            <div className="rounded-lg border border-parchment-200 p-2.5 space-y-2 bg-parchment-50">
              <div>
                <p className="text-xs font-semibold text-ink-500">
                  {t('pnj.gma.description.actuelle')}
                </p>
                <p className="mt-0.5 text-xs text-ink-600 line-clamp-3 whitespace-pre-line">
                  {npc.description || t('pnj.gma.description.vide')}
                </p>
              </div>
              <div>
                <p className="text-xs font-semibold text-gold-700">
                  {t('pnj.gma.description.gma')}
                </p>
                <p className="mt-0.5 text-xs text-ink-600 line-clamp-3 whitespace-pre-line">
                  {entity.description}
                </p>
              </div>
            </div>
            <div className="flex flex-col gap-2">
              <button
                type="button"
                onClick={() => onLink(true)}
                disabled={busy}
                className="btn-primary w-full"
              >
                {busy ? t('pnj.gma.en.cours') : t('pnj.gma.lier.et.ajouter')}
              </button>
              <button
                type="button"
                onClick={() => onLink(false)}
                disabled={busy}
                className="btn-secondary w-full"
              >
                {t('pnj.gma.lier.seulement')}
              </button>
            </div>
          </>
        ) : (
          <button
            type="button"
            onClick={() => onLink(false)}
            disabled={busy}
            className="btn-primary w-full"
          >
            {busy ? t('pnj.gma.en.cours') : t('pnj.gma.lier.seulement')}
          </button>
        )}
      </div>
    </Modal>
  );
}

// ---------- GM Assistant: NPC picker ----------

export function GmaNpcPickerModal({
  entity,
  npcs,
  linkedBy,
  onPick,
  onClose,
}: {
  entity: GmaEntity;
  npcs: Npc[];
  /** npcId → entities already carried by it — picking one of those
      réconcilies (adds a sighting) rather than being refused. */
  linkedBy: Map<number, GmaEntity[]>;
  onPick: (npc: Npc) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [filter, setFilter] = useState('');
  const needle = normalizeName(filter);
  const visible = needle ? npcs.filter((n) => normalizeName(n.name).includes(needle)) : npcs;

  return (
    <Modal open={true} onClose={onClose} title={t('pnj.gma.choisir.le.pnj')}>
      <div className="space-y-3">
        <p className="text-sm text-ink-600">
          {t('pnj.gma.choisir.corps', { entity: entity.name })}
        </p>
        {npcs.length > 0 && (
          <input
            type="text"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder={t('pnj.rechercher.un.pnj')}
            aria-label={t('pnj.rechercher.un.pnj')}
            className="input w-full"
          />
        )}
        {npcs.length === 0 ? (
          <p className="text-sm text-ink-400">{t('pnj.gma.choisir.vide')}</p>
        ) : visible.length === 0 ? (
          <p className="text-sm text-ink-400">{t('pnj.aucun.resultat')}</p>
        ) : (
          <ul className="max-h-72 overflow-y-auto divide-y divide-parchment-200 -mx-1 px-1">
            {visible.map((n) => {
              const carriedBy = linkedBy.get(n.id) ?? [];
              return (
                <li key={n.id}>
                  <button
                    type="button"
                    onClick={() => onPick(n)}
                    title={
                      carriedBy.length > 0
                        ? t('pnj.gma.choisir.deja.lie', {
                            names: carriedBy.map((e) => `« ${e.name} »`).join(', '),
                          })
                        : undefined
                    }
                    className="w-full min-h-11 flex items-center justify-between gap-2 px-1 py-2 text-left hover:bg-parchment-100 rounded-lg"
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <span
                        className={`inline-block w-2.5 h-2.5 rounded-full shrink-0 ${STATUS_DOT_CLASS[n.status]}`}
                        title={t(`pnj.status.${n.status}`)}
                        aria-hidden="true"
                      />
                      <span className="min-w-0">
                        <span className="block text-sm font-medium text-ink-800 truncate">
                          {n.name}
                        </span>
                        {carriedBy.length > 0 && (
                          <span className="block text-xs text-ink-400 truncate">
                            {t('pnj.gma.choisir.deja.lie', {
                              names: carriedBy.map((e) => `« ${e.name} »`).join(', '),
                            })}
                          </span>
                        )}
                      </span>
                    </span>
                    <span className="text-xs text-ink-400 shrink-0" aria-hidden="true">
                      {n.isShared ? <Glyph name="link" /> : <Glyph name="lock" />}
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

// ---------- GM Assistant: origin sheet (badge tap) ----------

export function GmaOriginModal({
  entity,
  campaignTitle,
  npc,
  siblings,
  busy,
  mayEdit,
  mayUnlink,
  onPull,
  onUnlink,
  onSwitchSibling,
  onClose,
}: {
  entity: GmaEntity;
  campaignTitle: string;
  npc: Npc;
  /** Other GMA entities réconciliées on this NPC — tap to inspect one. */
  siblings: GmaEntity[];
  busy: boolean;
  mayEdit: boolean;
  mayUnlink: boolean;
  onPull: (append: boolean) => void;
  onUnlink: () => void;
  onSwitchSibling: (sibling: GmaEntity) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const link = entity.linkedNpc!;
  const linkedAt = gmaDateLabel(link.linkedAt);
  const lastPullAt = gmaDateLabel(link.lastPullAt);

  return (
    <Modal open={true} onClose={onClose} title={t('pnj.gma.origine.titre')}>
      <div className="space-y-4">
        <p className="text-sm text-ink-600">
          {t('pnj.gma.origine.corps', {
            name: npc.name,
            entity: entity.name,
            campaign: campaignTitle,
          })}
        </p>
        <p className="text-xs text-ink-400">
          {linkedAt && t('pnj.gma.origine.lie.le', { name: link.linkedByName, date: linkedAt })}
          {linkedAt && lastPullAt && ' · '}
          {lastPullAt && t('pnj.gma.origine.derniere.reprise', { date: lastPullAt })}
        </p>

        {siblings.length > 0 && (
          <div>
            <p className="label">{t('pnj.gma.origine.aussi.liees')}</p>
            <ul className="mt-1 divide-y divide-parchment-200">
              {siblings.map((s) => (
                <li key={s.id}>
                  <button
                    type="button"
                    onClick={() => onSwitchSibling(s)}
                    className="w-full min-h-11 flex items-center gap-3 py-2 text-left group"
                  >
                    <span className="w-8 shrink-0 text-center" aria-hidden="true">
                      <Glyph name="scroll" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium text-ink-800 truncate group-hover:text-blood-500">
                        {s.name}
                      </span>
                    </span>
                    <span className="text-ink-300 group-hover:text-blood-500" aria-hidden="true">
                      →
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        {entity.sessions.length > 0 && (
          <div>
            <p className="label">{t('pnj.gma.vu.en.seance')}</p>
            <ul className="mt-1 divide-y divide-parchment-200">
              {entity.sessions.map((s) => (
                <li key={s.id}>
                  <Link
                    to={`/party/${npc.partyId}/chronique?seance=${s.id}`}
                    onClick={onClose}
                    className="min-h-11 flex items-center gap-3 py-2 group"
                  >
                    <span className="w-8 text-right font-display text-gold-700" aria-hidden="true">
                      {toRoman(s.ordinal)}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium text-ink-800 truncate group-hover:text-blood-500">
                        {s.title}
                      </span>
                    </span>
                    <span className="text-ink-300 group-hover:text-blood-500" aria-hidden="true">
                      →
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* GMA-side description changed since the last pull */}
        {link.descriptionUpdated && (
          <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
            {t('pnj.gma.description.mise.a.jour')}
          </p>
        )}

        {entity.description && mayEdit && (
          <div className="space-y-2">
            {link.descriptionUpdated || link.textPulled ? (
              <>
                <p className="text-xs text-ink-400">{t('pnj.gma.reprendre.avertissement')}</p>
                {busy ? (
                  <button type="button" disabled className="btn-secondary w-full">
                    {t('pnj.gma.en.cours')}
                  </button>
                ) : (
                  <ConfirmButton
                    onConfirm={() => onPull(false)}
                    className="btn-secondary w-full"
                    confirmChildren={t('pnj.gma.reprendre.confirm')}
                  >
                    {t('pnj.gma.reprendre.la.description')}
                  </ConfirmButton>
                )}
              </>
            ) : (
              // Linked without ever taking the text — the offer is additive
              <button
                type="button"
                onClick={() => onPull(true)}
                disabled={busy}
                className="btn-secondary w-full"
              >
                {busy ? t('pnj.gma.en.cours') : t('pnj.gma.ajouter.la.description')}
              </button>
            )}
          </div>
        )}

        {mayUnlink &&
          (busy ? (
            <button type="button" disabled className="btn-ghost w-full min-h-11 text-red-700">
              {t('pnj.gma.en.cours')}
            </button>
          ) : (
            <ConfirmButton
              onConfirm={onUnlink}
              className="btn-ghost w-full min-h-11 text-red-700 hover:bg-red-50"
              confirmChildren={t('pnj.gma.delier.confirm')}
            >
              {t('pnj.gma.delier')}
            </ConfirmButton>
          ))}
      </div>
    </Modal>
  );
}

// ---------- GM Assistant: rail (« PNJ repérés ») ----------

export function GmaRail({
  railEntities,
  discardedEntities,
  railOpen,
  setRailOpen,
  gmaRes,
  partyId,
  setSheetEntity,
  setShowDiscarded,
}: {
  railEntities: GmaEntity[];
  discardedEntities: GmaEntity[];
  railOpen: boolean;
  setRailOpen: Dispatch<SetStateAction<boolean>>;
  gmaRes: GmaEntitiesResponse | null;
  partyId: string;
  setSheetEntity: Dispatch<SetStateAction<GmaEntity | null>>;
  setShowDiscarded: Dispatch<SetStateAction<boolean>>;
}) {
  const { t } = useTranslation();
  return (
    <section className="card p-3" data-tuto="pnj-gma">
      <button
        type="button"
        onClick={() => setRailOpen((v) => !v)}
        aria-expanded={railOpen}
        className="w-full min-h-11 flex items-center justify-between gap-2 text-left"
      >
        <span className="flex items-center gap-2 min-w-0">
          <span aria-hidden="true">
            <Glyph name="scroll" />
          </span>
          <span className="text-sm font-semibold text-ink-800 truncate">
            {t('pnj.gma.rail.titre')}
          </span>
          {railEntities.length > 0 && (
            <span className="shrink-0 px-2 py-0.5 rounded-full bg-parchment-100 text-ink-600 text-xs font-medium tabular-nums">
              {t('pnj.gma.rail.compte', { count: railEntities.length })}
            </span>
          )}
          {discardedEntities.length > 0 && (
            <span className="shrink-0 px-2 py-0.5 rounded-full bg-parchment-100 text-ink-400 text-xs font-medium tabular-nums">
              {t('pnj.gma.ecartes.compte', { count: discardedEntities.length })}
            </span>
          )}
          {gmaRes?.stale && (
            <span className="shrink-0 px-2 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-700 text-xs font-medium">
              {t('chronique.possiblement.obsolete')}
            </span>
          )}
        </span>
        <span
          className={`text-ink-400 chevron ${railOpen ? 'is-open' : 'is-closed'}`}
          aria-hidden="true"
        >
          ▼
        </span>
      </button>
      <div className={`expand-grid ${railOpen ? '' : 'is-collapsed'}`}>
        <div className="expand-inner">
          <p className="pt-1 pb-2 text-xs text-ink-400">
            {t('pnj.gma.rail.sous.titre', { campaign: gmaRes?.campaignTitle ?? '' })}
          </p>
          <div>
            {railEntities.map((entity) => (
              <div
                key={entity.id}
                className="py-2.5 border-t border-parchment-200 flex items-center gap-3"
              >
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-ink-900 truncate">{entity.name}</p>
                  {entity.description && (
                    <p className="mt-0.5 text-xs text-ink-500 line-clamp-2 whitespace-pre-line">
                      {entity.description}
                    </p>
                  )}
                  <GmaSessionOrdinals
                    sessions={entity.sessions}
                    partyId={partyId!}
                    className="mt-1 text-ink-400"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setSheetEntity(entity)}
                  className="shrink-0 inline-flex items-center justify-center h-11 w-11 rounded-lg border border-parchment-300 bg-parchment-50 text-ink-800 text-xl font-medium hover:bg-parchment-100"
                  aria-label={t('pnj.gma.actions.aria', { name: entity.name })}
                  title={t('pnj.gma.actions.aria', { name: entity.name })}
                >
                  <span aria-hidden="true">＋</span>
                </button>
              </div>
            ))}
            {railEntities.length === 0 && discardedEntities.length > 0 && (
              <p className="py-2.5 border-t border-parchment-200 text-xs text-ink-400">
                {t('pnj.gma.tout.ecarte')}
              </p>
            )}
            {discardedEntities.length > 0 && (
              <button
                type="button"
                onClick={() => setShowDiscarded(true)}
                className="mt-1 w-full min-h-11 text-left text-xs px-2 -mx-2 rounded-lg text-ink-500 hover:bg-parchment-100"
              >
                {t('pnj.gma.ecartes.voir', { count: discardedEntities.length })}
              </button>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
