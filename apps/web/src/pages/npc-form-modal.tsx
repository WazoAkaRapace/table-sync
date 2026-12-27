import type {
  CreateNpcPayload,
  Npc,
  NpcDisposition,
  NpcStatus,
  PatchNpcPayload,
} from '@table-sync/shared';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import api from '../api';
import { Modal } from '../components/ui';
import { Glyph } from '../components/Glyph';
import { DISPOSITION_OPTIONS, STATUS_OPTIONS } from './npc-parts';

// ---------- Create / Edit modal ----------

interface NpcFormModalProps {
  open: boolean;
  onClose: () => void;
  partyId: string;
  npc: Npc | null;
  /** Le secret est le champ du MD — jamais montré ni envoyé par un joueur. */
  isGM: boolean;
  /** Créateur (ou MD, ou création) : seul habilité à toucher les drapeaux de partage. */
  canManageSharing: boolean;
  onSaved: () => void | Promise<void>;
  onError: (msg: string) => void;
}

export function NpcFormModal({
  open,
  onClose,
  partyId,
  npc,
  isGM,
  canManageSharing,
  onSaved,
  onError,
}: NpcFormModalProps) {
  const { t } = useTranslation();
  const isEdit = npc !== null;

  const [name, setName] = useState('');
  const [role, setRole] = useState('');
  const [location, setLocation] = useState('');
  const [faction, setFaction] = useState('');
  const [disposition, setDisposition] = useState<NpcDisposition>('neutral');
  const [status, setStatus] = useState<NpcStatus>('alive');
  const [description, setDescription] = useState('');
  const [secret, setSecret] = useState('');
  const [isShared, setIsShared] = useState(true);
  const [allowMemberEdit, setAllowMemberEdit] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Reset / pre-fill whenever the modal opens (or target npc changes)
  useEffect(() => {
    if (!open) return;
    if (npc) {
      setName(npc.name);
      setRole(npc.role ?? '');
      setLocation(npc.location ?? '');
      setFaction(npc.faction ?? '');
      setDisposition(npc.disposition);
      setStatus(npc.status);
      setDescription(npc.description ?? '');
      setSecret(npc.secret ?? '');
      setIsShared(npc.isShared);
      setAllowMemberEdit(npc.isShared && npc.allowMemberEdit);
    } else {
      setName('');
      setRole('');
      setLocation('');
      setFaction('');
      setDisposition('neutral');
      setStatus('alive');
      setDescription('');
      setSecret('');
      setIsShared(true);
      setAllowMemberEdit(false);
    }
    setSubmitting(false);
  }, [open, npc]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) return;
    setSubmitting(true);
    try {
      if (isEdit && npc) {
        const payload: PatchNpcPayload = {
          name: trimmedName,
          role: role.trim() || null,
          location: location.trim() || null,
          faction: faction.trim() || null,
          disposition,
          status,
          description: description.trim() || null,
        };
        // Un éditeur « groupe » ne porte que le contenu — jamais les drapeaux
        if (canManageSharing) {
          payload.isShared = isShared;
          payload.allowMemberEdit = isShared && allowMemberEdit;
        }
        if (isGM) payload.secret = secret.trim() || null;
        await api.patch(`/api/npcs/${npc.id}`, payload);
      } else {
        const payload: CreateNpcPayload = {
          name: trimmedName,
          role: role.trim() || undefined,
          location: location.trim() || undefined,
          faction: faction.trim() || undefined,
          disposition,
          status,
          description: description.trim() || undefined,
          isShared,
          allowMemberEdit: isShared && allowMemberEdit,
        };
        if (isGM) payload.secret = secret.trim() || undefined;
        await api.post(`/api/parties/${partyId}/npcs`, payload);
      }
      await onSaved();
    } catch (err: any) {
      onError(err.response?.data?.error || t('pnj.erreur.lors.de.l.enregistrement'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={isEdit ? t('pnj.modifier.le.pnj') : t('pnj.nouveau.pnj')}
    >
      <form onSubmit={submit} className="space-y-3">
        <div>
          <label className="label" htmlFor="npc-name">
            {t('pnj.nom')}
          </label>
          <input
            id="npc-name"
            className="input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            autoFocus
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label" htmlFor="npc-role">
              {t('pnj.role')}
            </label>
            <input
              id="npc-role"
              className="input"
              value={role}
              onChange={(e) => setRole(e.target.value)}
              placeholder={t('pnj.ex.aubergiste.marchand')}
            />
          </div>
          <div>
            <label className="label" htmlFor="npc-faction">
              {t('pnj.faction')}
            </label>
            <input
              id="npc-faction"
              className="input"
              value={faction}
              onChange={(e) => setFaction(e.target.value)}
              placeholder={t('pnj.ex.ordre.du.gantelet')}
            />
          </div>
        </div>

        <div>
          <label className="label" htmlFor="npc-location">
            {t('pnj.lieu')}
          </label>
          <input
            id="npc-location"
            className="input"
            value={location}
            onChange={(e) => setLocation(e.target.value)}
            placeholder={t('pnj.ex.port.de.nyanzaru')}
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label" htmlFor="npc-disposition">
              {t('pnj.disposition')}
            </label>
            <select
              id="npc-disposition"
              className="input"
              value={disposition}
              onChange={(e) => setDisposition(e.target.value as NpcDisposition)}
            >
              {DISPOSITION_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {t(o.labelKey)}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="npc-status">
              {t('pnj.statut')}
            </label>
            <select
              id="npc-status"
              className="input"
              value={status}
              onChange={(e) => setStatus(e.target.value as NpcStatus)}
            >
              {STATUS_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {t(o.labelKey)}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <label className="label" htmlFor="npc-description">
            {t('pnj.description')}
          </label>
          <textarea
            id="npc-description"
            className="input"
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={t('pnj.apparence.placeholder')}
          />
        </div>

        {isGM && (
          <div>
            <label className="label" htmlFor="npc-secret">
              {t('pnj.secret')}
            </label>
            <textarea
              id="npc-secret"
              className="input"
              rows={2}
              value={secret}
              onChange={(e) => setSecret(e.target.value)}
              placeholder={t('pnj.informes.cachees.visibles.par.le.createur')}
            />
            <span className="text-xs text-ink-400 mt-1 block">
              {t('pnj.le.secret.n.est.jamais.partage')}
            </span>
          </div>
        )}

        {canManageSharing ? (
          <>
            <label className="flex items-center gap-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={isShared}
                onChange={(e) => setIsShared(e.target.checked)}
                className="w-4 h-4 accent-blood-600"
              />
              <span className="text-sm font-medium text-ink-700">
                {t('pnj.partage.avec.le.groupe')}
              </span>
              <span className="text-xs text-ink-400">
                {t('pnj.sinon.visible.par.le.createur.et')}
              </span>
            </label>
            <label
              className={`flex items-center gap-2 select-none pl-6 ${
                isShared ? 'cursor-pointer' : 'opacity-50 cursor-not-allowed'
              }`}
            >
              <input
                type="checkbox"
                checked={isShared && allowMemberEdit}
                onChange={(e) => setAllowMemberEdit(e.target.checked)}
                disabled={!isShared}
                className="w-4 h-4 accent-blood-600"
              />
              <span className="text-sm font-medium text-ink-700">
                {t('pnj.autoriser.le.groupe.a.modifier')}
              </span>
              <span className="text-xs text-ink-400">
                {t('pnj.membres.ne.peuvent.pas.supprimer')}
              </span>
            </label>
          </>
        ) : (
          // Éditeur « groupe » : contenu seulement — la pastille encre des
          // états discrets (idiome « Caché »), le sang est réservé
          <span className="inline-flex items-center gap-1.5 self-start text-xs font-medium text-ink-600 bg-ink-100 rounded-full px-2.5 py-1">
            <span aria-hidden="true">
              <Glyph name="draw" />
            </span>
            {t('pnj.vous.pouvez.modifier.ce.pnj.partage')}
          </span>
        )}

        <button type="submit" disabled={submitting} className="btn-primary w-full">
          {submitting ? t('pnj.enregistrement') : isEdit ? t('common.save') : t('pnj.creer.le.pnj')}
        </button>
      </form>
    </Modal>
  );
}
