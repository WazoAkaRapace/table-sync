/*
 * La carte d'un webhook — ce que le MD lit d'un œil : nom, destination,
 * événements écoutés, santé (actif · N échecs de suite · en pause), le
 * dernier envoi et sa raison d'échec en clair. Les verbes restent sobres ;
 * « Supprimer » et « Regénérer la clef » demandent un second clic. Rendu
 * seul : chaque verbe remonte à la page, qui possède la CRUD.
 */
import type { WebhookView } from '@table-sync/shared';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Chip, ConfirmButton } from '../../components/ui';
import { formatMessageTime } from '../../utils';
import { DeliveryLog, reasonLabel } from './DeliveryLog';
import { healthOf, lastOutcomeOf, shortUrl } from './webhookFormat';

/** Au-delà, la liste des événements se replie derrière « +N ». */
const EVENTS_SHOWN = 4;

export function WebhookCard({
  partyId,
  hook,
  serverEnabled,
  busy,
  logRefreshKey,
  onTest,
  onEdit,
  onToggle,
  onRotate,
  onDelete,
}: {
  partyId: number;
  hook: WebhookView;
  serverEnabled: boolean;
  /** Une action tourne sur CETTE carte : ses verbes se grisent. */
  busy: boolean;
  /** Change après un « Tester » : le journal ouvert se relit. */
  logRefreshKey: number;
  onTest: () => void;
  onEdit: () => void;
  onToggle: () => void;
  onRotate: () => void;
  onDelete: () => void;
}) {
  const { t } = useTranslation();
  const [logOpen, setLogOpen] = useState(false);
  const health = healthOf(hook);
  const last = lastOutcomeOf(hook);
  const disabled = busy || !serverEnabled;

  const healthChip =
    health === 'paused' ? (
      <Chip tone="orange" soft>
        {t('webhooks.card.pause')}
      </Chip>
    ) : health === 'failing' ? (
      <Chip tone="red">{t('webhooks.card.echecs', { count: hook.consecutiveFailures })}</Chip>
    ) : (
      <Chip tone="green" soft>
        {t('webhooks.card.actif')}
      </Chip>
    );

  const lastLine = !last
    ? t('webhooks.card.jamais')
    : last.ok
      ? `${t('webhooks.card.dernier.succes')} · ${formatMessageTime(last.at)}`
      : `${t('webhooks.card.dernier.echec')} · ${formatMessageTime(last.at)} — ${reasonLabel(t, hook.lastError ?? 'network', hook.lastStatus)}`;

  return (
    <li className="card p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <h2 className="font-display text-lg font-semibold leading-tight text-ink-900">
            {hook.name}
          </h2>
          <p className="mt-0.5 truncate font-mono text-xs text-ink-500" title={hook.url}>
            {shortUrl(hook.url)}
          </p>
        </div>
        {healthChip}
      </div>

      <ul className="mt-3 flex flex-wrap gap-1.5" aria-label={t('webhooks.card.evenements')}>
        {hook.events.slice(0, EVENTS_SHOWN).map((key) => (
          <li key={key}>
            <Chip tone="blue" soft title={t(`webhooks.events.${key}.desc`)}>
              {t(`webhooks.events.${key}`)}
            </Chip>
          </li>
        ))}
        {hook.events.length > EVENTS_SHOWN && (
          <li>
            <Chip tone="blue" soft>
              {t('webhooks.card.plus', { count: hook.events.length - EVENTS_SHOWN })}
            </Chip>
          </li>
        )}
      </ul>

      <p className="mt-3 text-xs text-ink-500">{lastLine}</p>

      <div
        className="mt-4 flex flex-wrap items-center gap-2"
        role="group"
        aria-label={t('webhooks.card.actions')}
      >
        <button
          type="button"
          className="btn-secondary text-sm"
          onClick={onTest}
          disabled={disabled}
        >
          {t('webhooks.card.tester')}
        </button>
        <button type="button" className="btn-ghost text-sm" onClick={onEdit} disabled={disabled}>
          {t('webhooks.card.modifier')}
        </button>
        <button
          type="button"
          className="btn-ghost text-sm"
          onClick={onToggle}
          disabled={disabled}
          aria-pressed={!hook.enabled}
        >
          {hook.enabled ? t('webhooks.card.pause.action') : t('webhooks.card.reprendre')}
        </button>
        <ConfirmButton
          onConfirm={onRotate}
          className="btn-ghost text-sm disabled:opacity-50"
          confirmChildren={t('webhooks.clef.confirmer')}
          ariaLabel={t('webhooks.card.clef')}
        >
          {t('webhooks.card.clef')}
        </ConfirmButton>
        <ConfirmButton
          onConfirm={onDelete}
          className="btn-ghost text-sm text-blood-600 disabled:opacity-50"
          confirmChildren={t('webhooks.card.supprimer.confirmer')}
          ariaLabel={t('webhooks.card.supprimer')}
        >
          {t('webhooks.card.supprimer')}
        </ConfirmButton>
        <button
          type="button"
          className="btn-ghost ml-auto text-sm"
          aria-expanded={logOpen}
          onClick={() => setLogOpen((v) => !v)}
        >
          {logOpen ? t('webhooks.card.journal.fermer') : t('webhooks.card.journal')}
        </button>
      </div>
      {logOpen && <DeliveryLog partyId={partyId} hookId={hook.id} refreshKey={logRefreshKey} />}
    </li>
  );
}
