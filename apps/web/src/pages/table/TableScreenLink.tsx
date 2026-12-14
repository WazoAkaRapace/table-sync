/**
 * La porte de l'écran de table, sur la page Combat du MD. Navigation DANS
 * l'app (même onglet) : la couverture se repose sur la gravure du boot,
 * reclonée à la volée — et un retour de navigateur rend le traqueur.
 */

import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';

export default function TableScreenLink({ partyId }: { partyId: number }) {
  const { t } = useTranslation();
  return (
    <Link
      to={`/party/${partyId}/combat/table`}
      className="btn-ghost min-h-11 text-ink-500"
      title={t('table.ecran.de.table.title')}
    >
      {t('table.ecran.de.table')}
    </Link>
  );
}
