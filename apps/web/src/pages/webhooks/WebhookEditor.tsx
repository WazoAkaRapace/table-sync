/*
 * La feuille de réglage d'un webhook — création comme édition : nom, URL de
 * destination, événements à envoyer. Rendu seul : la CRUD reste à la page.
 * Les refus du serveur (destination non autorisée, URL mal formée) s'affichent
 * DANS la feuille, au-dessus du bouton — le MD corrige sans rouvrir.
 */
import {
  COMBAT_WEBHOOK_EVENTS,
  WEBHOOK_NAME_MAX_LENGTH,
  WEBHOOK_URL_MAX_LENGTH,
  type CombatWebhookEvent,
  type WebhookView,
} from '@table-sync/shared';
import { useEffect, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { ErrorMsg, Modal } from '../../components/ui';

export interface WebhookEditorValues {
  name: string;
  url: string;
  events: CombatWebhookEvent[];
}

/** Ce qu'un nouveau webhook écoute par défaut : la scène s'ouvre, les tours passent, la scène se ferme. */
const DEFAULT_EVENTS: CombatWebhookEvent[] = [
  'combat.started',
  'combat.turn.started',
  'combat.ended',
];

export function WebhookEditor({
  open,
  editing,
  saving,
  error,
  onSubmit,
  onClose,
}: {
  open: boolean;
  /** null = création. */
  editing: WebhookView | null;
  saving: boolean;
  /** Refus du serveur de la dernière soumission — affiché tel quel. */
  error: string;
  onSubmit: (values: WebhookEditorValues) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [chosen, setChosen] = useState<CombatWebhookEvent[]>([]);
  const [clientError, setClientError] = useState('');

  // Chaque ouverture repart de la valeur du webhook (ou de la sélection par défaut).
  useEffect(() => {
    if (!open) return;
    setName(editing?.name ?? '');
    setUrl(editing?.url ?? '');
    setChosen(editing ? [...editing.events] : [...DEFAULT_EVENTS]);
    setClientError('');
  }, [open, editing]);

  function toggle(key: CombatWebhookEvent) {
    setChosen((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]));
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    if (chosen.length === 0) {
      setClientError(t('webhooks.editeur.selection.requise'));
      return;
    }
    onSubmit({ name: name.trim(), url: url.trim(), events: chosen });
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editing ? t('webhooks.editeur.modifier') : t('webhooks.editeur.creer')}
    >
      <form onSubmit={submit} className="space-y-4">
        {(clientError || error) && <ErrorMsg message={clientError || error} />}
        <div>
          <label className="label" htmlFor="webhook-editor-name">
            {t('webhooks.editeur.nom')}
          </label>
          <input
            id="webhook-editor-name"
            className="input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={WEBHOOK_NAME_MAX_LENGTH}
            placeholder={t('webhooks.editeur.nom.placeholder')}
            required
          />
        </div>
        <div>
          <label className="label" htmlFor="webhook-editor-url">
            {t('webhooks.editeur.url')}
          </label>
          <input
            id="webhook-editor-url"
            className="input font-mono text-sm"
            type="url"
            inputMode="url"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            maxLength={WEBHOOK_URL_MAX_LENGTH}
            placeholder={t('webhooks.editeur.url.placeholder')}
            required
          />
          <p className="mt-1 text-xs text-ink-400">{t('webhooks.editeur.url.hint')}</p>
        </div>
        <fieldset>
          <legend className="label">{t('webhooks.editeur.evenements')}</legend>
          <ul className="mt-1 max-h-56 space-y-2 overflow-y-auto">
            {COMBAT_WEBHOOK_EVENTS.map((key) => (
              <li key={key}>
                <label className="flex cursor-pointer select-none items-start gap-2">
                  <input
                    type="checkbox"
                    className="mt-0.5 h-4 w-4 accent-blood-600"
                    checked={chosen.includes(key)}
                    onChange={() => toggle(key)}
                  />
                  <span className="min-w-0">
                    <span className="block text-sm font-medium text-ink-800">
                      {t(`webhooks.events.${key}`)}
                    </span>
                    <span className="block text-xs leading-snug text-ink-400">
                      {t(`webhooks.events.${key}.desc`)}
                    </span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
        </fieldset>
        <div className="flex gap-2 pt-1">
          <button
            type="submit"
            className="btn-primary flex-1 disabled:opacity-50"
            disabled={saving}
          >
            {t('webhooks.editeur.enregistrer')}
          </button>
          <button type="button" onClick={onClose} className="btn-ghost text-ink-700">
            {t('webhooks.editeur.annuler')}
          </button>
        </div>
      </form>
    </Modal>
  );
}
