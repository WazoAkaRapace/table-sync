/*
 * Les webhooks de table — la section de l'onglet Réglages de la Table du MD :
 * le registre des destinations que le combat prévient (lumières, son,
 * scènes). L'encre seule tant que tout va bien ; la couleur, les verbes et
 * leur remède entrent avec l'état qui demande le MD. Ici : la tête du
 * registre, ses états (chargement, erreur, serveur sans destination
 * autorisée, registre vierge) et la CRUD — les lignes (`WebhookLine`), la
 * feuille de réglage et la clef secrète montrée une seule fois lui remontent
 * leurs verbes. Le contrat des envois et les recettes de récepteur vivent
 * dans docs/webhooks.md, lié en pied de registre.
 */
import { WEBHOOK_MAX_PER_PARTY, type WebhookView } from '@table-sync/shared';
import { useCallback, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Glyph } from '../../components/Glyph';
import {
  EmptyState,
  ErrorMsg,
  SkeletonRegion,
  SkeletonRow,
  type Toast,
  ToastStack,
} from '../../components/ui';
import { reasonLabel } from '../webhooks/DeliveryLog';
import { SecretReveal } from '../webhooks/SecretReveal';
import { WebhookLine } from '../webhooks/WebhookLine';
import { WebhooksDocLink } from '../webhooks/WebhooksDocLink';
import { WebhookEditor, type WebhookEditorValues } from '../webhooks/WebhookEditor';
import { usePartyWebhooks } from '../webhooks/usePartyWebhooks';
import {
  apiError,
  createWebhook,
  deleteWebhook,
  rotateWebhookSecret,
  testWebhook,
  updateWebhook,
} from '../webhooks/webhookApi';

export function WebhooksSection({ partyId }: { partyId: string }) {
  const pid = Number(partyId);
  const { t } = useTranslation();
  const { data, loading, error, forbidden, reload } = usePartyWebhooks(partyId);

  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<WebhookView | null>(null);
  const [editorError, setEditorError] = useState('');
  const [saving, setSaving] = useState(false);
  const [secret, setSecret] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [logRefreshKey, setLogRefreshKey] = useState(0);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextToast = useRef(0);

  const dismiss = useCallback((id: number) => {
    setToasts((prev) => prev.filter((x) => x.id !== id));
  }, []);
  const toast = useCallback(
    (kind: Toast['kind'], message: string) => {
      const id = ++nextToast.current;
      setToasts((prev) => [...prev, { id, kind, message }]);
      setTimeout(() => dismiss(id), 3500);
    },
    [dismiss],
  );

  /** Un verbe d'une ligne : il grise SES boutons le temps de tourner, un échec se dit en toast. */
  const run = useCallback(
    async (hookId: number, fn: () => Promise<void>) => {
      setBusyId(hookId);
      try {
        await fn();
      } catch (err: unknown) {
        toast('error', apiError(err, t('webhooks.toe.impossible')));
      } finally {
        setBusyId(null);
      }
    },
    [t, toast],
  );

  function onTest(hook: WebhookView) {
    void run(hook.id, async () => {
      const result = await testWebhook(pid, hook.id);
      setLogRefreshKey((k) => k + 1);
      if (result.ok) {
        toast(
          'success',
          t('webhooks.toe.test.ok', { status: result.status, ms: result.latencyMs }),
        );
      } else {
        toast(
          'error',
          t('webhooks.toe.test.ko', {
            raison: reasonLabel(t, result.error, result.status),
          }),
        );
      }
      await reload(true);
    });
  }

  function onToggle(hook: WebhookView) {
    void run(hook.id, async () => {
      await updateWebhook(pid, hook.id, { enabled: !hook.enabled });
      toast('success', hook.enabled ? t('webhooks.toe.pause') : t('webhooks.toe.repris'));
      await reload(true);
    });
  }

  function onRotate(hook: WebhookView) {
    void run(hook.id, async () => {
      const res = await rotateWebhookSecret(pid, hook.id);
      setSecret(res.secret);
      await reload(true);
    });
  }

  function onDelete(hook: WebhookView) {
    void run(hook.id, async () => {
      await deleteWebhook(pid, hook.id);
      toast('success', t('webhooks.toe.supprime'));
      await reload(true);
    });
  }

  function onEdit(hook: WebhookView) {
    setEditing(hook);
    setEditorError('');
    setEditorOpen(true);
  }

  async function onSubmit(values: WebhookEditorValues) {
    setSaving(true);
    setEditorError('');
    try {
      if (editing) {
        await updateWebhook(pid, editing.id, values);
        toast('success', t('webhooks.toe.modifie'));
      } else {
        const res = await createWebhook(pid, values);
        setSecret(res.secret);
        toast('success', t('webhooks.toe.cree'));
      }
      setEditorOpen(false);
      await reload(true);
    } catch (err: unknown) {
      // Le refus reste DANS la feuille (destination non autorisée, URL mal formée).
      setEditorError(apiError(err, t('webhooks.toe.impossible')));
    } finally {
      setSaving(false);
    }
  }

  const hooks = data?.hooks ?? [];
  const active = hooks.filter((h) => h.enabled).length;
  const serverEnabled = data?.enabled ?? false;
  const canAdd = serverEnabled && hooks.length < WEBHOOK_MAX_PER_PARTY;

  return (
    <section className="card space-y-3 p-4" aria-labelledby="gm-webhooks-title">
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
        <div className="min-w-0">
          <h3 id="gm-webhooks-title" className="section-title">
            {t('webhooks.section.titre')}
          </h3>
          {/* La méta ne parle que quand il y a à compter : registre vierge, c'est
              l'état vide en dessous qui le dit — jamais deux fois. */}
          {!loading && hooks.length > 0 && (
            <p className="text-xs text-ink-400">
              {t('webhooks.meta', { count: active, max: WEBHOOK_MAX_PER_PARTY })}
            </p>
          )}
        </div>
        {canAdd && (
          <button
            type="button"
            className="btn-ghost text-sm"
            onClick={() => {
              setEditing(null);
              setEditorError('');
              setEditorOpen(true);
            }}
          >
            {t('webhooks.ajouter')}
          </button>
        )}
      </div>

      {loading ? (
        <SkeletonRegion label={t('webhooks.chargement')} className="divide-y divide-parchment-200">
          <SkeletonRow size="sm" />
          <SkeletonRow size="sm" />
        </SkeletonRegion>
      ) : forbidden ? (
        <p className="text-sm text-ink-500">{t('webhooks.reserve.md')}</p>
      ) : error ? (
        <ErrorMsg message={error} onRetry={() => void reload()} />
      ) : (
        <>
          {!serverEnabled && (
            <p className="text-sm" role="status">
              <span className="font-medium text-ink-800">{t('webhooks.desactive.serveur')}</span>{' '}
              <span className="text-xs text-ink-500">{t('webhooks.desactive.serveur.hint')}</span>
            </p>
          )}
          {hooks.length === 0 ? (
            serverEnabled && (
              <EmptyState
                icon={<Glyph name="signal" />}
                title={t('webhooks.vide.titre')}
                hint={t('webhooks.vide.hint')}
              />
            )
          ) : (
            <ol className="list-none">
              {hooks.map((hook) => (
                <WebhookLine
                  key={hook.id}
                  partyId={pid}
                  hook={hook}
                  serverEnabled={serverEnabled}
                  busy={busyId === hook.id}
                  logRefreshKey={logRefreshKey}
                  onTest={() => onTest(hook)}
                  onEdit={() => onEdit(hook)}
                  onToggle={() => onToggle(hook)}
                  onRotate={() => onRotate(hook)}
                  onDelete={() => onDelete(hook)}
                />
              ))}
            </ol>
          )}
        </>
      )}

      <p className="border-t border-parchment-200 pt-1">
        <WebhooksDocLink label="webhooks.doc.lien" />
      </p>

      {secret !== null && <SecretReveal secret={secret} onClose={() => setSecret(null)} />}
      <WebhookEditor
        open={editorOpen}
        editing={editing}
        saving={saving}
        error={editorError}
        onSubmit={(values) => void onSubmit(values)}
        onClose={() => setEditorOpen(false)}
      />
      <ToastStack toasts={toasts} onDismiss={dismiss} />
    </section>
  );
}
