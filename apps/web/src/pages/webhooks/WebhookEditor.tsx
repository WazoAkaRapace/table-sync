/*
 * La feuille de réglage d'un webhook — création comme édition : nom, URL de
 * destination, événements à envoyer (rangés par moment du combat). Rendu
 * seul : la CRUD reste à la section. La feuille défile d'un bloc (jamais de
 * défilement propre à la liste : un moment ne se coupe pas sur un pli
 * intérieur) et sa barre d'action est ÉPINGLÉE au bord du panneau — « Enregistrer »
 * se trouve en une seconde. Les refus du serveur (destination non autorisée,
 * URL mal formée) s'affichent DANS cette barre, au-dessus des verbes — le MD
 * corrige sans rouvrir, et voit le refus là où il vient de taper.
 */
import {
  WEBHOOK_NAME_MAX_LENGTH,
  WEBHOOK_URL_MAX_LENGTH,
  type CombatWebhookEvent,
  type WebhookView,
} from '@table-sync/shared';
import { useEffect, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Modal } from '../../components/ui';
import { EVENT_MOMENTS } from './webhookFormat';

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
    // Une saisie corrigée efface le refus du formulaire : sinon il masquait
    // celui du serveur dans la barre.
    setClientError('');
    onSubmit({ name: name.trim(), url: url.trim(), events: chosen });
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editing ? t('webhooks.editeur.modifier') : t('webhooks.editeur.creer')}
    >
      <form onSubmit={submit} className="space-y-4">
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
          {/* Par moment du combat, dans l'ordre où ça arrive — pas par clé. Pas de
              défilement propre : la feuille défile d'un bloc, un moment ne se
              coupe pas sur un pli intérieur. */}
          <ul className="mt-1 space-y-3">
            {EVENT_MOMENTS.map((moment) => (
              <li key={moment.key}>
                <p className="text-xs font-semibold uppercase tracking-wide text-ink-400">
                  {t(`webhooks.editeur.moment.${moment.key}`)}
                </p>
                <ul className="mt-1 space-y-1">
                  {moment.events.map((key) => (
                    <li key={key}>
                      <label className="flex min-h-11 cursor-pointer select-none items-center gap-2">
                        <input
                          type="checkbox"
                          className="h-4 w-4 shrink-0 accent-blood-600"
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
              </li>
            ))}
          </ul>
        </fieldset>
        {/* La barre épinglée (l'idiome de MonsterFormBar) : « Enregistrer » ne
            passe jamais sous le pli d'une feuille qui défile d'un bloc, et le
            refus — du formulaire comme du serveur — se lit au-dessus des
            verbes, là où le regard du MD revient du tap. `bottom` et `-mb`
            recouvrent le remplissage bas du panneau : en vol comme au bout du
            défilement, la barre pose son bord sur le bord du panneau, sans
            saut, et le contenu défilant ne luit jamais dessous. */}
        <div className="sticky bottom-[calc(-1.25rem_-_env(safe-area-inset-bottom))] z-10 -mx-5 -mb-[calc(1.25rem_+_env(safe-area-inset-bottom))] space-y-1 border-t border-parchment-200 bg-sheet px-5 pb-[calc(1.25rem_+_env(safe-area-inset-bottom))] pt-3">
          {(clientError || error) && (
            <p role="alert" className="text-sm text-red-700">
              {clientError || error}
            </p>
          )}
          {/* L'ordre des feuilles d'ajout du traqueur : Annuler, l'action primaire à droite. */}
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className="btn-ghost text-ink-700">
              {t('webhooks.editeur.annuler')}
            </button>
            <button
              type="submit"
              className="btn-primary flex-1 disabled:opacity-50"
              disabled={saving}
            >
              {t('webhooks.editeur.enregistrer')}
            </button>
          </div>
        </div>
      </form>
    </Modal>
  );
}
