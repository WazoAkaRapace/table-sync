import type { GmaEntity, Npc } from '@table-sync/shared';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Modal } from '../components/ui';
import { Glyph } from '../components/Glyph';
import { STATUS_DOT_CLASS, STATUS_TEXT_CLASS, mergeGmaSessions } from './npc-parts';
import { GmaSessionOrdinals } from './npc-gma';

// ---------- NPC card ----------

export function NpcCard({
  npc,
  gma,
  partyId,
  canEdit,
  canDelete,
  onEdit,
  onDelete,
  onGma,
  onDetail,
}: {
  npc: Npc;
  /** GM Assistant entities réconciliées on this NPC — drives the gold badge
      + « Vu en séance » (sessions merged across every sighting). */
  gma: GmaEntity[];
  partyId: string;
  canEdit: boolean;
  /** Supprimer reste au créateur/MD — l'édition de groupe ne l'accorde pas */
  canDelete: boolean;
  onEdit: () => void;
  onDelete: () => void;
  onGma: () => void;
  onDetail: () => void;
}) {
  const { t } = useTranslation();
  const [showSecret, setShowSecret] = useState(false);
  const hasSecret = npc.secret !== null && npc.secret.trim() !== '';
  const groupEditable = npc.isShared && npc.allowMemberEdit;

  // « Lire la suite » only when the clamped description actually truncates
  // (measured — a short card never grows a dead control). ResizeObserver: the
  // same card is ~330px on mobile, ~365px in the desktop grid.
  const descRef = useRef<HTMLParagraphElement | null>(null);
  const [descClamped, setDescClamped] = useState(false);
  useEffect(() => {
    const el = descRef.current;
    if (!el) return;
    const check = () => setDescClamped(el.scrollHeight > el.clientHeight + 1);
    check();
    const ro = new ResizeObserver(check);
    ro.observe(el);
    return () => ro.disconnect();
    // Note de dépendances (ex-suppression Biome) : npc.description est volontaire — le texte peut changer dans le MÊME nœud clampé sans que sa boîte ne bouge (RO muet), la dépendance force la re-mesure
  }, [npc.description]);

  return (
    // min-w-0 : l'article est un item de grille — sans lui, sa largeur
    // min-content (le titre en nowrap) fait déborder la grille ET la page
    <article className="card p-4 min-w-0 flex flex-col gap-2 hover:shadow-md transition-shadow">
      <div className="flex items-start justify-between gap-2">
        {canEdit ? (
          <button
            type="button"
            onClick={onEdit}
            className="min-w-0 flex-1 text-left min-h-11 self-stretch flex items-center"
            aria-label={t('pnj.modifier.npc.name', { npc_name: npc.name })}
          >
            <h3 className="section-title leading-tight truncate">{npc.name}</h3>
          </button>
        ) : (
          // Non-editors get a plain heading — no dead focusable control
          <h3 className="section-title leading-tight truncate min-w-0 flex-1">{npc.name}</h3>
        )}
        <span
          className="shrink-0 text-base"
          title={
            npc.isShared
              ? t('pnj.partage.avec.le.groupe')
              : t('pnj.prive.visible.par.le.createur.et.le.md')
          }
          role="img"
          aria-label={npc.isShared ? t('pnj.partage') : t('pnj.prive')}
        >
          {npc.isShared ? <Glyph name="link" /> : <Glyph name="lock" />}
        </span>
        {groupEditable && (
          <span
            className="shrink-0 text-base"
            title={t('pnj.modifiable.par.le.groupe')}
            role="img"
            aria-label={t('pnj.modifiable.par.le.groupe')}
          >
            <Glyph name="draw" />
          </span>
        )}
      </div>

      {/* Role + status + disposition row */}
      <div className="flex flex-wrap items-center gap-2 text-xs">
        {npc.role && (
          <span className="px-2 py-0.5 rounded-full bg-parchment-100 text-ink-600 font-medium">
            {npc.role}
          </span>
        )}
        <span className="flex items-center gap-1">
          <span
            className={`inline-block w-2.5 h-2.5 rounded-full ${STATUS_DOT_CLASS[npc.status]}`}
            title={t(`pnj.status.${npc.status}`)}
            aria-hidden="true"
          />
          <span className={`font-medium ${STATUS_TEXT_CLASS[npc.status]}`}>
            {t(`pnj.status.${npc.status}`)}
          </span>
        </span>
        <span className="text-ink-500">· {t(`pnj.disposition.${npc.disposition}`)}</span>
      </div>

      {/* Location */}
      {npc.location && (
        <p className="text-sm text-ink-600 flex items-center gap-1">
          <span aria-hidden="true">
            <Glyph name="pin" />
          </span>
          <span className="truncate">{npc.location}</span>
        </p>
      )}

      {/* Description — clamped on the card; the detail bottom card carries all */}
      {npc.description && (
        <p ref={descRef} className="text-sm text-ink-700 whitespace-pre-line line-clamp-4">
          {npc.description}
        </p>
      )}
      {descClamped && (
        <button
          type="button"
          onClick={onDetail}
          className="self-start -ml-2 px-2 py-1.5 rounded-lg text-xs font-medium text-ink-500 hover:bg-parchment-100"
          aria-label={t('pnj.voir.la.fiche.de.name', { npc_name: npc.name })}
        >
          {t('pnj.description.voir.plus')}
        </button>
      )}

      {/* GM Assistant origin — glyph-only door (keeps the header clean),
          followed by « Vu en séance » when the entity has appearances */}
      {gma.length > 0 && (
        <div className="flex items-center flex-wrap gap-1.5">
          <button
            type="button"
            onClick={onGma}
            className="inline-flex items-center justify-center h-11 w-11 rounded-md border border-gold-300 bg-gold-100 text-gold-700 hover:bg-gold-300/40"
            title={t('pnj.gma.badge.title')}
            aria-label={t('pnj.gma.badge.aria', { name: npc.name })}
          >
            <span aria-hidden="true">
              <Glyph name="scroll" />
            </span>
          </button>
          <GmaSessionOrdinals sessions={mergeGmaSessions(gma)} partyId={partyId} />
        </div>
      )}

      {/* Secret (only visible if the API returned it — GM only) */}
      {hasSecret && (
        <div className="mt-1 border-t border-parchment-200 pt-2">
          <button
            type="button"
            onClick={() => setShowSecret((s) => !s)}
            className="text-xs font-medium text-purple-700 hover:underline flex items-center gap-1"
            aria-expanded={showSecret}
          >
            <span aria-hidden="true">
              <Glyph name="hide" />
            </span>
            {t('pnj.secret')}
            <span className={`text-ink-400 chevron ${showSecret ? 'is-open' : 'is-closed'}`}>
              ▼
            </span>
          </button>
          <div className={`expand-grid ${showSecret ? '' : 'is-collapsed'}`}>
            <div className="expand-inner">
              <p className="mt-1 text-sm text-purple-900 bg-purple-50 rounded-lg p-2 whitespace-pre-line">
                {npc.secret}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Footer: creator + actions */}
      <div className="mt-auto pt-2 flex items-center justify-between gap-2 border-t border-parchment-100">
        <span className="text-xs text-ink-400 truncate">
          {t('pnj.par.name', { name: npc.createdByName })}
        </span>
        {canEdit && (
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={onEdit}
              className="text-xs px-2 min-h-11 inline-flex items-center rounded-lg text-ink-600 hover:bg-parchment-100"
              aria-label={t('pnj.modifier.npc.name', { npc_name: npc.name })}
            >
              <Glyph name="edit" /> {t('pnj.modifier')}
            </button>
            {canDelete && (
              <button
                type="button"
                onClick={onDelete}
                className="text-xs inline-flex items-center justify-center min-w-11 min-h-11 rounded-lg text-red-700 hover:bg-red-50"
                aria-label={t('pnj.supprimer.npc.name', { npc_name: npc.name })}
              >
                <Glyph name="trash" />
              </button>
            )}
          </div>
        )}
      </div>
    </article>
  );
}

// ---------- NPC detail (bottom card from « Lire la suite ») ----------

export function NpcDetailModal({
  npc,
  gma,
  partyId,
  onClose,
}: {
  npc: Npc;
  /** GM Assistant entities réconciliées on this NPC (may be empty). */
  gma: GmaEntity[];
  partyId: string;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const hasSecret = npc.secret !== null && npc.secret.trim() !== '';

  return (
    <Modal open={true} onClose={onClose} title={npc.name}>
      <div className="space-y-3">
        {/* Same meta grammar as the card */}
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {npc.role && (
            <span className="px-2 py-0.5 rounded-full bg-parchment-100 text-ink-600 font-medium">
              {npc.role}
            </span>
          )}
          <span className="flex items-center gap-1">
            <span
              className={`inline-block w-2.5 h-2.5 rounded-full ${STATUS_DOT_CLASS[npc.status]}`}
              title={t(`pnj.status.${npc.status}`)}
              aria-hidden="true"
            />
            <span className={`font-medium ${STATUS_TEXT_CLASS[npc.status]}`}>
              {t(`pnj.status.${npc.status}`)}
            </span>
          </span>
          <span className="text-ink-500">· {t(`pnj.disposition.${npc.disposition}`)}</span>
        </div>

        {npc.location && (
          <p className="text-sm text-ink-600 flex items-center gap-1">
            <span aria-hidden="true">
              <Glyph name="pin" />
            </span>
            <span>{npc.location}</span>
          </p>
        )}

        {gma.length > 0 && (
          <GmaSessionOrdinals sessions={mergeGmaSessions(gma)} partyId={partyId} />
        )}

        {npc.description && (
          <p className="text-sm text-ink-700 whitespace-pre-line">{npc.description}</p>
        )}

        {/* Secret — present only when the API served it (GM alone) */}
        {hasSecret && (
          <p className="text-sm text-purple-900 bg-purple-50 rounded-lg p-2.5 whitespace-pre-line">
            {npc.secret}
          </p>
        )}

        <p className="text-xs text-ink-400 border-t border-parchment-100 pt-2">
          {t('pnj.par.name', { name: npc.createdByName })}
        </p>
      </div>
    </Modal>
  );
}
