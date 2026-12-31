/*
 * La ligne d'une destination au registre des webhooks — ce que le MD lit au
 * repos d'un œil : nom, destination, état, dernier envoi. Une ligne saine se
 * lit en encre et garde ses verbes derrière elle (un clic, Entrée) ; une
 * ligne qui demande le MD — jamais éprouvée, en échec, révoquée — s'ouvre
 * toute seule, sa raison en clair et son remède en tête de ses verbes. Les
 * verbes restent sobres ; « Supprimer » et « Regénérer la clef » demandent un
 * second clic. Rendu seul : chaque verbe remonte à la section, qui possède la
 * CRUD.
 */
import type { WebhookView } from '@table-sync/shared';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Chip, ConfirmButton } from '../../components/ui';
import { formatMessageTime } from '../../utils';
import { DeliveryLog, reasonLabel } from './DeliveryLog';
import {
  byMoment,
  failingLoudly,
  lastOutcomeOf,
  lineStateOf,
  shortUrl,
  wantsAttention,
  type LineState,
} from './webhookFormat';

/** Le disque d'état, DESSINÉ : plein quand la destination a parlé, creux quand elle attend. */
function stateDisc(state: LineState): string {
  switch (state) {
    case 'healthy':
      return 'bg-ink-400';
    case 'failing':
    case 'revoked':
      return 'bg-red-700';
    case 'untested':
      return 'border-2 border-ink-300';
    case 'paused':
      return 'border-2 border-orange-700';
  }
}

/** Ce que la ligne dit de son état : l'encre seule quand tout va bien, la pastille quand ça appelle. */
function StateText({ hook, state }: { hook: WebhookView; state: LineState }) {
  const { t } = useTranslation();
  switch (state) {
    case 'healthy': {
      const at = lastOutcomeOf(hook)?.at;
      return (
        <span className="text-xs text-ink-400">
          {t('webhooks.card.dernier.succes')}
          {at ? ` · ${formatMessageTime(at)}` : ''}
        </span>
      );
    }
    case 'untested':
      return <span className="text-xs font-medium text-ink-600">{t('webhooks.ligne.jamais')}</span>;
    case 'paused':
      return (
        <Chip tone="orange" soft>
          {t('webhooks.card.pause')}
        </Chip>
      );
    case 'revoked':
      return <Chip tone="red">{t('webhooks.ligne.revocation')}</Chip>;
    case 'failing':
      // Moins de trois échecs de suite : la ligne dit la RAISON (« HTTP 500 »,
      // « délai dépassé ») — le quand et le quoi se lisent dans son corps ouvert.
      // À trois et plus, la pastille compte : c'est le motif qui appelle.
      return failingLoudly(hook) ? (
        <Chip tone="red">{t('webhooks.card.echecs', { count: hook.consecutiveFailures })}</Chip>
      ) : (
        <span className="text-xs font-medium text-red-800">
          {reasonLabel(t, hook.lastError, hook.lastStatus)}
        </span>
      );
  }
}

/** Pourquoi la ligne demande le MD — et rien quand elle ne demande rien. */
function ReasonLine({ hook, state }: { hook: WebhookView; state: LineState }) {
  const { t } = useTranslation();
  const last = lastOutcomeOf(hook);
  if (state === 'untested') {
    return <p className="text-sm text-ink-500">{t('webhooks.ligne.jamais.hint')}</p>;
  }
  if ((state === 'failing' || state === 'revoked') && last && !last.ok) {
    return (
      <p className="text-sm text-ink-700">
        <span className="font-medium">{t('webhooks.card.dernier.echec')}</span>
        {' · '}
        {formatMessageTime(last.at)}
        {' — '}
        {reasonLabel(t, hook.lastError, hook.lastStatus)}
      </p>
    );
  }
  return null;
}

export function WebhookLine({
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
  /** Une action tourne sur CETTE ligne : ses verbes se grisent. */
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
  const state = lineStateOf(hook);
  // Null = la ligne suit son état (ouverte quand elle demande le MD) ; le clic
  // du MD tranche une fois pour toutes, jusqu'au prochain montage.
  const [toggled, setToggled] = useState<boolean | null>(null);
  const open = toggled ?? wantsAttention(state);
  const [logOpen, setLogOpen] = useState(false);
  // Une ligne sur laquelle le MD agit reste ouverte : le verdict de son geste
  // (« Tester » revenu sain, une pause) se lit sur place, journal compris — il
  // ne referme pas la ligne sous sa main.
  useEffect(() => {
    if (busy) setToggled(true);
  }, [busy]);
  const disabled = busy || !serverEnabled;
  // Le remède passe en tête, en parchemin : « Modifier » d'une destination
  // révoquée (la tester ne ferait que répéter le refus), « Tester » sinon.
  const testClass = state === 'revoked' ? 'btn-ghost' : 'btn-secondary';

  return (
    <li className="border-t border-parchment-200 first:border-t-0">
      <button
        type="button"
        className="group flex min-h-11 w-full flex-wrap items-center gap-x-3 gap-y-1 py-3 text-left"
        aria-expanded={open}
        onClick={() => setToggled(!open)}
      >
        <span
          className={`h-2.5 w-2.5 shrink-0 rounded-full ${stateDisc(state)}`}
          aria-hidden="true"
        />
        <span className="min-w-0 flex-1 basis-40">
          {/* Le nom est au MD : il se lit dans la police de texte — la police
              d'affichage y mettrait ses petites capitales et le ferait crier. */}
          <span className="block truncate text-base font-semibold leading-snug text-ink-900">
            {hook.name}
          </span>
          <span className="block truncate font-mono text-xs text-ink-500" title={hook.url}>
            {shortUrl(hook.url)}
          </span>
        </span>
        {/* Au téléphone, l'état passe sous le nom (ordre 3, toute la largeur) et
            le chevron reste en tête de ligne ; dès sm, tout tient sur une ligne. */}
        <span
          className={`ml-auto shrink-0 text-xs text-ink-400 transition-transform group-hover:text-ink-700 motion-reduce:transition-none sm:order-4 ${open ? 'rotate-90' : ''}`}
          aria-hidden="true"
        >
          ▸
        </span>
        <span className="shrink-0 max-sm:order-3 max-sm:basis-full max-sm:pl-5 sm:order-3">
          <StateText hook={hook} state={state} />
        </span>
      </button>

      {open && (
        <div className="space-y-3 pb-4 pl-5">
          <ReasonLine hook={hook} state={state} />
          <ul className="flex flex-wrap gap-1.5" aria-label={t('webhooks.card.evenements')}>
            {byMoment(hook.events).map((key) => (
              <li key={key}>
                <Chip tone="blue" soft title={t(`webhooks.events.${key}.desc`)}>
                  {t(`webhooks.events.${key}`)}
                </Chip>
              </li>
            ))}
          </ul>
          <div
            className="flex flex-wrap items-center gap-2"
            role="group"
            aria-label={t('webhooks.card.actions')}
          >
            {state === 'revoked' && (
              <button
                type="button"
                className="btn-secondary text-sm"
                onClick={onEdit}
                disabled={disabled}
              >
                {t('webhooks.card.modifier')}
              </button>
            )}
            <button
              type="button"
              className={`${testClass} text-sm`}
              onClick={onTest}
              disabled={disabled}
            >
              {t('webhooks.card.tester')}
            </button>
            {state !== 'revoked' && (
              <button
                type="button"
                className="btn-ghost text-sm"
                onClick={onEdit}
                disabled={disabled}
              >
                {t('webhooks.card.modifier')}
              </button>
            )}
            <button
              type="button"
              className="btn-ghost text-sm"
              onClick={onToggle}
              disabled={disabled}
              aria-pressed={!hook.enabled}
            >
              {hook.enabled ? t('webhooks.card.pause.action') : t('webhooks.card.reprendre')}
            </button>
            <span className="flex items-center gap-2">
              <ConfirmButton
                onConfirm={onRotate}
                className="btn-ghost text-sm disabled:opacity-50"
                confirmChildren={t('webhooks.clef.confirmer')}
                ariaLabel={t('webhooks.card.clef')}
                disabled={disabled}
              >
                {t('webhooks.card.clef')}
              </ConfirmButton>
              <span className="text-xs text-ink-400">
                {t('webhooks.ligne.clef')} <code>····{hook.secretHint}</code>
              </span>
            </span>
            <ConfirmButton
              onConfirm={onDelete}
              className="btn-ghost text-sm disabled:opacity-50"
              armedClassName="text-red-700! font-semibold"
              confirmChildren={t('webhooks.card.supprimer.confirmer')}
              ariaLabel={t('webhooks.card.supprimer')}
              disabled={disabled}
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
        </div>
      )}
    </li>
  );
}
