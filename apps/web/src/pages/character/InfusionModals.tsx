/**
 * Modales des imprégnations d'artificier — « Imprégner un objet » (choix d'une
 * ligne de l'inventaire) et « Nommer l'objet créé ». Déplacement pur depuis
 * InfusionsSection.tsx (ratchet R1 : le fichier dépassait 700 lignes avec
 * « Oublier »).
 */
import { type InventoryEntry } from '@table-sync/shared';
import {
  type ArtificerInfusion,
  type ArtificerInfusionProblem,
  infusionTargetProblem,
} from '@table-sync/shared/artificerInfusions';
import { type FormEvent, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import api from '../../api';
import { Glyph } from '../../components/Glyph';
import { EmptyState, ErrorMsg, Modal } from '../../components/ui';
import { defName } from '../CharacterFeaturesTab-lib';

/** Raisons qui grisent une ligne de la bonne famille (objet magique, déjà
 *  imprégné, sans la propriété lancer) — les autres familles ne se listent pas. */
const FAMILY_PROBLEMS = new Set<ArtificerInfusionProblem>([
  'magical',
  'already-infused',
  'not-thrown',
]);

/**
 * Une imprégnation sans cible d'inventaire crée son objet : le joueur le
 * nomme — le nom reste sur l'imprégnation tant qu'elle est posée, pour savoir
 * quel objet elle a créé.
 */
export function CreatedObjectModal({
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
  const [object, setObject] = useState('');
  const [busy, setBusy] = useState(false);
  const name = object.trim();

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (name === '' || busy) return;
    setBusy(true);
    try {
      await api.post(`/api/characters/${charId}/infusions/imbue`, {
        infusionId: infusion.id,
        object: name,
      });
      onDone();
    } catch (err: unknown) {
      onError(
        (err as { response?: { data?: { error?: string } } })?.response?.data?.error ??
          t('traits.impregnations.erreur'),
      );
      setBusy(false);
    }
  };

  return (
    <Modal open onClose={onClose} title={defName(infusion)}>
      <form onSubmit={(e) => void submit(e)} className="space-y-3">
        <p className="text-xs text-ink-500">{t('traits.impregnations.creer.aide')}</p>
        <div>
          <label htmlFor="infused-object-name" className="label">
            {t('traits.impregnations.creer.objet')}
          </label>
          <input
            id="infused-object-name"
            value={object}
            onChange={(e) => setObject(e.target.value)}
            maxLength={80}
            placeholder={t('traits.impregnations.creer.placeholder')}
            className="input"
          />
        </div>
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={onClose} className="btn-ghost text-ink-700">
            {t('traits.annuler')}
          </button>
          <button type="submit" disabled={name === '' || busy} className="btn-primary min-h-[44px]">
            {t('traits.impregnations.choisir.poser')}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function ImbueModal({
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
  // propose de recharger la liste. Chaque tentative repart de l'état de
  // chargement — un nouvel essai ne reste pas sur l'erreur du précédent.
  useEffect(() => {
    let alive = true;
    setLoadFailed(false);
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
        {loadFailed ? (
          <ErrorMsg
            message={t('traits.impregnations.choisir.erreur')}
            onRetry={() => setAttempt((n) => n + 1)}
          />
        ) : entries === null ? (
          <p className="text-sm text-ink-400 animate-pulse">{t('traits.chargement')}</p>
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
                    // Une ligne refusée garde son objet dans le nom accessible :
                    // la raison seule (« déjà imprégné ») ne disait pas DE QUEL objet.
                    aria-label={
                      reason
                        ? undefined
                        : t('traits.impregnations.poser.name', { name: entry.item.name })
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
