/*
 * Le journal des envois d'un webhook — les dernières livraisons, la plus
 * récente en tête, et ce qu'il en faut dire : statut HTTP et latence, ou la
 * RAISON d'un échec en clair (délai, hôte injoignable, redirection non
 * suivie, destination révoquée). Se charge à l'ouverture ; la page passe une
 * clé de rafraîchissement après un « Tester ».
 */
import type { WebhookDeliveryView, WebhookError } from '@table-sync/shared';
import type { TFunction } from 'i18next';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ErrorMsg } from '../../components/ui';
import { formatMessageTime } from '../../utils';
import { apiError, fetchDeliveries } from './webhookApi';
import { outcomeOf } from './webhookFormat';

/** La raison d'un échec, en clair — le journal et le toast de « Tester » la partagent. */
export function reasonLabel(
  t: TFunction,
  error: WebhookError | null,
  status: number | null,
): string {
  switch (error) {
    case 'timeout':
      return t('webhooks.erreur.timeout');
    case 'network':
      return t('webhooks.erreur.network');
    case 'redirect':
      return status !== null
        ? `${t('webhooks.erreur.redirect')} (${status})`
        : t('webhooks.erreur.redirect');
    case 'http':
      return t('webhooks.erreur.http', { status: status ?? '?' });
    case 'revoked':
      return t('webhooks.erreur.revoked');
    default:
      // Un échec sans raison connue : la base a refusé le règlement de ses envois.
      return t('webhooks.erreur.inconnue');
  }
}

/** Ce qu'il faut dire d'une livraison — jamais le corps envoyé. */
export function OutcomeText({ delivery }: { delivery: WebhookDeliveryView }) {
  const { t } = useTranslation();
  const outcome = outcomeOf(delivery);
  switch (outcome.kind) {
    case 'pending':
      return <>{t('webhooks.journal.statut.pending')}</>;
    case 'expired':
      return <>{t('webhooks.journal.statut.expired')}</>;
    case 'ok': {
      const ms = outcome.latencyMs === null ? '' : ` · ${outcome.latencyMs} ms`;
      const attempts =
        delivery.attempts > 1
          ? ` · ${t('webhooks.journal.tentatives', { count: delivery.attempts })}`
          : '';
      return (
        <>
          {outcome.status}
          {ms}
          {attempts}
        </>
      );
    }
    case 'error':
      return (
        <>
          {reasonLabel(t, outcome.error, outcome.status)}
          {delivery.attempts > 1
            ? ` · ${t('webhooks.journal.tentatives', { count: delivery.attempts })}`
            : ''}
        </>
      );
  }
}

/** Au plus ce nombre de lignes montrées — le journal serveur est borné à 30. */
const SHOWN = 12;

export function DeliveryLog({
  partyId,
  hookId,
  refreshKey,
}: {
  partyId: number;
  hookId: number;
  /** Change après un « Tester » : le journal se relit. */
  refreshKey: number;
}) {
  const { t } = useTranslation();
  const [rows, setRows] = useState<WebhookDeliveryView[] | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    setRows(null);
    setError('');
    fetchDeliveries(partyId, hookId)
      .then((list) => {
        if (alive) setRows(list);
      })
      .catch((err: unknown) => {
        if (alive) setError(apiError(err, t('webhooks.journal.erreur')));
      });
    return () => {
      alive = false;
    };
  }, [partyId, hookId, refreshKey, t]);

  if (error) return <ErrorMsg message={error} />;
  if (rows === null) {
    return (
      <p className="mt-3 text-xs text-ink-400" role="status">
        {t('webhooks.journal.chargement')}
      </p>
    );
  }
  if (rows.length === 0) {
    return <p className="mt-3 text-xs text-ink-400">{t('webhooks.journal.vide')}</p>;
  }
  return (
    <table className="mt-3 w-full text-left text-xs">
      <thead>
        <tr className="text-ink-400">
          <th scope="col" className="py-1 pr-2 font-medium">
            {t('webhooks.journal.colonne.quand')}
          </th>
          <th scope="col" className="py-1 pr-2 font-medium">
            {t('webhooks.journal.colonne.evenement')}
          </th>
          <th scope="col" className="py-1 font-medium">
            {t('webhooks.journal.colonne.resultat')}
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.slice(0, SHOWN).map((delivery) => (
          <tr key={delivery.id} className="border-t border-parchment-200 align-top">
            <td className="py-1.5 pr-2 whitespace-nowrap text-ink-500">
              {formatMessageTime(delivery.createdAt)}
            </td>
            <td className="py-1.5 pr-2 text-ink-800">{t(`webhooks.events.${delivery.event}`)}</td>
            <td
              className={`py-1.5 ${
                delivery.status === 'sent'
                  ? 'text-green-700'
                  : delivery.status === 'pending'
                    ? 'text-ink-400'
                    : 'text-red-700'
              }`}
            >
              <OutcomeText delivery={delivery} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
