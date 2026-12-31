/*
 * L'état « webhooks du groupe » d'une page — le régime des pages-outil du MD
 * à état local (carnet, groupe) : un `load` silencieux sur les événements de
 * synchronisation, un rattrapage à la reconnexion. Le 403 du serveur dit
 * « réservé au MD » — la page le rend calmement.
 */
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useResyncOnReconnect, useSyncEvent } from '../../sync';
import { apiError, fetchWebhooks, type PartyWebhooks } from './webhookApi';

export interface PartyWebhooksState {
  data: PartyWebhooks | null;
  loading: boolean;
  error: string;
  forbidden: boolean;
  reload: (silent?: boolean) => Promise<void>;
}

export function usePartyWebhooks(partyId: string | undefined): PartyWebhooksState {
  const { t } = useTranslation();
  const [data, setData] = useState<PartyWebhooks | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [forbidden, setForbidden] = useState(false);

  const load = useCallback(
    async (silent = false) => {
      if (!partyId) return;
      if (!silent) setLoading(true);
      try {
        setData(await fetchWebhooks(Number(partyId)));
        setError('');
        setForbidden(false);
      } catch (err: unknown) {
        if ((err as { response?: { status?: number } })?.response?.status === 403) {
          setForbidden(true);
        } else {
          setError(apiError(err, t('webhooks.erreur.chargement')));
        }
      } finally {
        setLoading(false);
      }
    },
    [partyId, t],
  );

  useEffect(() => {
    void load();
  }, [load]);

  const currentPartyId = Number(partyId);
  // Page à état local : le trou de reconnexion ne rejoue rien — on relit.
  useResyncOnReconnect(() => void load(true));

  // Multi-écrans du MD : une écriture sur un autre écran se lit ici. Les
  // joueurs reçoivent l'événement mais n'ont ni porte ni écouteur.
  useSyncEvent(
    (event) => {
      if (event.type === 'party:change' && event.partyId === currentPartyId) {
        if (event.action === 'webhooks') void load(true);
      }
    },
    [currentPartyId, load],
  );

  return { data, loading, error, forbidden, reload: load };
}
