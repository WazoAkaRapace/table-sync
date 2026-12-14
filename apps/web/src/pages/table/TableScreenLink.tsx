/**
 * La porte de l'écran de table, sur la page Combat du MD. S'ouuvre dans un
 * NOUVEL onglet : le traqueur du portable reste en main, l'écran de table se
 * pose sur la tablette — une seule adresse à garder ouverte toute la soirée.
 */

import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';

export default function TableScreenLink({ partyId }: { partyId: number }) {
  const { t } = useTranslation();
  return (
    <Link
      to={`/party/${partyId}/combat/table`}
      target="_blank"
      rel="noopener noreferrer"
      className="btn-ghost min-h-11 text-ink-500"
      title={t('table.ecran.de.table.title')}
    >
      {t('table.ecran.de.table')}
    </Link>
  );
}
