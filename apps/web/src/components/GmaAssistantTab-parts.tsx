// déplacement pur depuis GmaAssistantTab.tsx (ratchet R1)
import type { GmaInitResult, GmaSyncCharactersResult } from '@table-sync/shared';
import { GMA_PC_FIELD_LABELS_FR } from '@table-sync/shared';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import api from '../api';
import { Chip, ConfirmButton, Modal } from './ui';

export function errMessage(err: any, t: (key: string) => string): string {
  return err?.response?.data?.message || err?.response?.data?.error || t('gma.erreur');
}

export function ScopeChip({ scope }: { scope: 'read' | 'full_access' | null }) {
  const { t } = useTranslation();
  if (scope === 'full_access')
    return (
      <Chip tone="blue" soft>
        {t('gma.acces.complet')}
      </Chip>
    );
  if (scope === 'read')
    return (
      <Chip tone="red" soft>
        {t('gma.lecture.seule')}
      </Chip>
    );
  return (
    <Chip tone="amber" soft>
      {t('gma.portee.inconnue')}
    </Chip>
  );
}

/** « joué par » preview line for the init + resync creation rows. */
/** Inline preview of a possibly long, multi-line value (description carries the identity). */
function inlineClip(value: string, max = 72): string {
  const flat = value.replaceAll('\n', ' · ');
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

function CandidateRow({
  name,
  playedBy,
  description,
  checked,
  onToggle,
}: {
  name: string;
  playedBy: string;
  description: string;
  checked: boolean;
  onToggle: () => void;
}) {
  const { t } = useTranslation();
  const inputId = `gma-char-${name}-${playedBy}`;
  return (
    <li className="flex items-start gap-2.5 border-b border-parchment-200 py-2 last:border-b-0">
      <input
        id={inputId}
        type="checkbox"
        className="mt-1 h-4 w-4 accent-blood-600"
        checked={checked}
        onChange={onToggle}
      />
      <label htmlFor={inputId} className="min-w-0 flex-1 text-sm">
        <span className="font-medium text-ink-800">{name}</span>
        <span className="mt-0.5 block text-xs text-ink-400">
          {t('gma.joue.par', { playedBy: playedBy })} · {inlineClip(description, 96)}
        </span>
      </label>
    </li>
  );
}

/** The one-time creation FROM the group — the only heavy write we ever do. */
export function InitModal({
  partyId,
  partyName,
  characters,
  onClose,
  onDone,
}: {
  partyId: string;
  partyName: string;
  characters: Array<{ id: number; name: string; ownerName: string | null }>;
  onClose: () => void;
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const [checked, setChecked] = useState<Set<number>>(new Set(characters.map((c) => c.id)));
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<GmaInitResult | null>(null);

  const selected = characters.filter((c) => checked.has(c.id));

  async function create() {
    setBusy(true);
    setError('');
    try {
      const res = await api.post(`/api/parties/${partyId}/gma/init`, {
        characterIds: selected.map((c) => c.id),
      });
      setResult(res.data);
    } catch (err: any) {
      setError(errMessage(err, t));
    } finally {
      setBusy(false);
    }
  }

  if (result) {
    return (
      <Modal open onClose={onDone} title={t('gma.campagne.creee')}>
        <p className="text-sm text-ink-700">
          {t('gma.campagne.existe', {
            title: result.campaign.title,
            personnages: t('party.compteurs.personnage', { count: result.created.length }),
          })}
        </p>
        {result.failed.length > 0 && (
          <p className="mt-2 rounded-md bg-red-50 px-3 py-2 text-xs text-red-700">
            {t('gma.echecs.a.completer')}{' '}
            {result.failed.map((f) => `${f.name} — ${f.reason}`).join(' · ')}
          </p>
        )}
        <p className="mt-2 text-xs text-ink-400">
          {t('gma.la.chronique.est.disponible.pour.toute')}
        </p>
        <button type="button" className="btn-primary mt-4 w-full" onClick={onDone}>
          {t('gma.termine')}
        </button>
      </Modal>
    );
  }

  return (
    <Modal
      open
      onClose={() => !busy && onClose()}
      title={
        confirming ? t('gma.confirmer.la.creation') : t('gma.creer.la.campagne.depuis.ce.groupe')
      }
    >
      {confirming ? (
        <div className="space-y-3">
          <p className="text-sm text-ink-700">{t('gma.chez.gm.assistant.il.sera.cree')}</p>
          <ul className="space-y-1 rounded-md bg-parchment-100 px-3 py-2 text-sm text-ink-800">
            <li className="font-medium">{t('gma.campagne.ligne', { partyName: partyName })}</li>
            {selected.map((c) => (
              <li key={c.id}>
                {t('gma.perso.ligne', { name: c.name, owner: c.ownerName ?? '—' })}
              </li>
            ))}
          </ul>
          {error && <p className="text-sm text-red-700">{error}</p>}
          <div className="flex gap-2">
            <button
              type="button"
              className="btn-secondary flex-1"
              onClick={() => setConfirming(false)}
              disabled={busy}
            >
              {t('gma.retour')}
            </button>
            <button type="button" className="btn-primary flex-1" onClick={create} disabled={busy}>
              {busy ? t('gma.creation') : t('gma.creer')}
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          <p className="text-sm text-ink-500">
            {t('gma.une.campagne.sera.creee', { partyName: partyName })}
          </p>
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-ink-500">
              {t('gma.personnages.selectionnes', { count: selected.length })}
            </span>
            <button
              type="button"
              className="btn-ghost text-xs px-2 py-1"
              onClick={() =>
                setChecked(
                  selected.length === characters.length
                    ? new Set()
                    : new Set(characters.map((c) => c.id)),
                )
              }
            >
              {selected.length === characters.length
                ? t('gma.tout.decocher')
                : t('gma.tout.selectionner')}
            </button>
          </div>
          <ul className="max-h-72 overflow-y-auto">
            {characters.map((c) => (
              <CandidateRow
                key={c.id}
                name={c.name}
                playedBy={c.ownerName ?? '—'}
                description=""
                checked={checked.has(c.id)}
                onToggle={() =>
                  setChecked((prev) => {
                    const next = new Set(prev);
                    if (next.has(c.id)) next.delete(c.id);
                    else next.add(c.id);
                    return next;
                  })
                }
              />
            ))}
          </ul>
          <button
            type="button"
            className="btn-primary w-full"
            onClick={() => setConfirming(true)}
            disabled={busy}
          >
            {t('gma.continuer')}
          </button>
        </div>
      )}
    </Modal>
  );
}

export function SyncDiffBody({
  diff,
  createIds,
  setCreateIds,
  onDeleteOrphan,
}: {
  diff: GmaSyncCharactersResult;
  createIds: Set<number>;
  setCreateIds: (ids: Set<number>) => void;
  onDeleteOrphan: (gmaPcId: string) => void;
}) {
  const { t } = useTranslation();
  const quiet =
    diff.toCreate.length === 0 &&
    diff.toUpdate.length === 0 &&
    diff.orphans.length === 0 &&
    diff.gmaOnly.length === 0;
  return (
    <div className="space-y-4 text-sm">
      {quiet && (
        <p className="rounded-md bg-parchment-100 px-3 py-2 text-ink-600">
          {t('gma.personnages.a.jour', {
            personnages: t('party.compteurs.personnage', { count: diff.upToDate }),
          })}
        </p>
      )}
      {diff.toCreate.length > 0 && (
        <section>
          <h4 className="text-xs font-semibold uppercase tracking-wide text-ink-400">
            {t('gma.a.creer')}
          </h4>
          <ul>
            {diff.toCreate.map((c) => (
              <CandidateRow
                key={c.characterId}
                name={c.name}
                playedBy={c.playedBy}
                description={c.description}
                checked={createIds.has(c.characterId)}
                onToggle={() =>
                  setCreateIds(
                    new Set(
                      createIds.has(c.characterId)
                        ? [...createIds].filter((id) => id !== c.characterId)
                        : [...createIds, c.characterId],
                    ),
                  )
                }
              />
            ))}
          </ul>
        </section>
      )}
      {diff.toUpdate.length > 0 && (
        <section>
          <h4 className="text-xs font-semibold uppercase tracking-wide text-ink-400">
            {t('gma.a.mettre.a.jour')}
          </h4>
          <ul className="space-y-1.5">
            {diff.toUpdate.map((u) => (
              <li
                key={u.characterId}
                className="border-b border-parchment-200 py-1.5 last:border-b-0"
              >
                <p className="font-medium text-ink-800">{u.name}</p>
                <ul className="mt-0.5 space-y-0.5">
                  {u.changes.map((ch) => (
                    <li key={ch.field} className="text-xs text-ink-500">
                      {GMA_PC_FIELD_LABELS_FR[ch.field] ?? ch.field} : {inlineClip(ch.from)} →{' '}
                      <span className="font-medium text-ink-800">{inlineClip(ch.to)}</span>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </section>
      )}
      {diff.orphans.length > 0 && (
        <section>
          <h4 className="text-xs font-semibold uppercase tracking-wide text-red-700">
            {t('gma.fiches.supprimees.ici')}
          </h4>
          <ul className="space-y-1.5">
            {diff.orphans.map((o) => (
              <li
                key={o.gmaPcId}
                className="flex items-center justify-between gap-3 border-b border-parchment-200 py-1.5 last:border-b-0"
              >
                <span className="min-w-0 flex-1 truncate text-ink-700">
                  {o.nameAtSync}
                  <span className="block text-[11px] text-ink-400">
                    {t('gma.encore.present.chez.gm.assistant')}
                  </span>
                </span>
                <ConfirmButton
                  onConfirm={() => onDeleteOrphan(o.gmaPcId)}
                  confirmChildren={t('gma.supprimer.chez.gm.assistant')}
                  className="btn-ghost shrink-0 text-xs px-2.5 py-1 text-red-700"
                >
                  {t('gma.supprimer')}
                </ConfirmButton>
              </li>
            ))}
          </ul>
        </section>
      )}
      {diff.gmaOnly.length > 0 && (
        <section>
          <h4 className="text-xs font-semibold uppercase tracking-wide text-ink-400">
            {t('gma.geres.sur.gm.assistant')}
          </h4>
          <p className="mt-1 text-xs text-ink-400">
            {diff.gmaOnly.map((g) => g.name ?? t('gma.sans.nom')).join(' · ')} —{' '}
            {t('gma.ne.deviennent.pas.des.fiches')}
          </p>
        </section>
      )}
      {!quiet && diff.upToDate > 0 && (
        <p className="text-xs text-ink-400">
          + {t('party.compteurs.personnage', { count: diff.upToDate })} {t('gma.a.jour')}
        </p>
      )}
    </div>
  );
}
