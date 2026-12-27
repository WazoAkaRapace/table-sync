import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Glyph } from './Glyph';
import { EmptyState, LoadingSpinner } from './ui';

export interface PartyRecipient {
  id: number;
  name: string;
  ownerName: string;
}

/** L'état d'attente des modales de transfert (pièces, objet, conteneur) :
 *  groupe en chargement → spinner, groupe sans destinataire → EmptyState,
 *  sinon null (la modale rend son formulaire). Les libellés sont ceux du
 *  dialecte transfert, portés ICI — un seul dialecte d'attente. */
export function TransferGate({
  loadingParty,
  others,
}: {
  loadingParty: boolean;
  others: PartyRecipient[];
}): ReactNode {
  const { t } = useTranslation();
  if (loadingParty) return <LoadingSpinner label={t('transfert.chargement.du.groupe')} />;
  if (others.length === 0) {
    return (
      <EmptyState
        icon={<Glyph name="user" />}
        title={t('transfert.aucun.autre.personnage')}
        hint={t('transfert.aucun.destinataire.dans.ce.groupe')}
      />
    );
  }
  return null;
}

/** Le champ « Destinataire » partagé des trois corps de transfert — le select
 *  exact (cibles du groupe, nom + propriétaire). Seul l'id d'accessibilité
 *  change d'une modale à l'autre. */
export function RecipientField({
  selectId,
  others,
  value,
  onChange,
}: {
  /** id du select — unique par modale (accessibilité). */
  selectId: string;
  others: PartyRecipient[];
  value: number | null;
  onChange: (id: number | null) => void;
}) {
  const { t } = useTranslation();
  return (
    <div>
      <label className="label" htmlFor={selectId}>
        {t('transfert.destinataire')}
      </label>
      <select
        id={selectId}
        className="input"
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))}
        required
      >
        <option value="">— {t('transfert.choisir')} —</option>
        {others.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name} ({c.ownerName})
          </option>
        ))}
      </select>
    </div>
  );
}
