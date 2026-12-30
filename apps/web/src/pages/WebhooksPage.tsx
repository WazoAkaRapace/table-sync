/*
 * LES WEBHOOKS DE TABLE — la page de réglage du MD
 * THESIS: un instrument calme du pupitre — la liste de destinations, chacune
 * avec sa santé et son journal ; le MD règle, teste, met en pause, et la
 * table pilote dehors de l'app ses lumières et son son.
 * OWN-WORLD: tête réglée sous la double règle (le registre des pages-outil),
 * cartes à filets internes, encre partout — le sang n'entre que sur
 * « Supprimer » armé ; la clef secrète se montre UNE fois, sur sa feuille.
 * STORY: la porte vit au groupe (section III) ; un joueur qui force l'URL
 * lit « réservé au MD » ; serveur sans destination autorisée : la page le
 * dit sans porter de blâme, et les verbes se grisent.
 * FORM: registre simple, mobile d'abord, desktop ≤ 3 colonnes de large.
 */
import { WEBHOOK_MAX_PER_PARTY, type WebhookView } from '@table-sync/shared';
import { useCallback, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router-dom';
import {
  EmptyState,
  ErrorMsg,
  RegisterHead,
  SkeletonCard,
  SkeletonRegion,
  type Toast,
  ToastStack,
} from '../components/ui';
import { Glyph } from '../components/Glyph';
import { reasonLabel } from './webhooks/DeliveryLog';
import { SecretReveal } from './webhooks/SecretReveal';
import { WebhookCard } from './webhooks/WebhookCard';
import { WebhookEditor, type WebhookEditorValues } from './webhooks/WebhookEditor';
import { usePartyWebhooks } from './webhooks/usePartyWebhooks';
import {
  apiError,
  createWebhook,
  deleteWebhook,
  rotateWebhookSecret,
  testWebhook,
  updateWebhook,
} from './webhooks/webhookApi';

export default function WebhooksPage() {
  const { t } = useTranslation();
  const { partyId } = useParams<{ partyId: string }>();
  const pid = Number(partyId);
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

  /** Un verbe d'une carte : il grise SES boutons le temps de tourner, un échec se dit en toast. */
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
            raison: reasonLabel(t, result.error ?? 'network', result.status),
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

  if (loading)
    return (
      <SkeletonRegion label={t('webhooks.chargement')} className="grid gap-3">
        {[0, 1].map((n) => (
          <SkeletonCard key={n} />
        ))}
      </SkeletonRegion>
    );

  if (forbidden) {
    return (
      <div className="mx-auto w-full max-w-xl space-y-4 pt-10 text-center">
        <h1 className="font-display text-2xl font-bold">{t('webhooks.reserve.md')}</h1>
        <p className="text-sm text-ink-400">{t('webhooks.reserve.texte')}</p>
        <div>
          <Link to={`/party/${partyId}`} className="btn-secondary inline-block">
            {t('webhooks.retour.groupe')}
          </Link>
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="mx-auto w-full max-w-xl space-y-3">
        <ErrorMsg message={error || t('webhooks.erreur.chargement')} />
        <div className="text-center">
          <button type="button" className="btn-secondary" onClick={() => void reload()}>
            {t('webhooks.reessayer')}
          </button>
        </div>
      </div>
    );
  }

  const active = data.hooks.filter((h) => h.enabled).length;
  const canAdd = data.enabled && data.hooks.length < WEBHOOK_MAX_PER_PARTY;

  return (
    <div className="mx-auto w-full max-w-3xl">
      <RegisterHead
        title={t('webhooks.titre')}
        announce
        meta={
          data.hooks.length === 0
            ? t('webhooks.meta.vide')
            : t('webhooks.meta', { count: active, max: WEBHOOK_MAX_PER_PARTY })
        }
      />

      <p className="pt-4 text-sm leading-relaxed text-ink-600">{t('webhooks.intro')}</p>

      {!data.enabled && (
        <div className="card mt-4 p-4 text-sm" role="status">
          <p className="font-medium text-ink-800">{t('webhooks.desactive.serveur')}</p>
          <p className="mt-1 text-xs leading-relaxed text-ink-500">
            {t('webhooks.desactive.serveur.hint')}
          </p>
        </div>
      )}

      {canAdd && (
        <div className="mt-4">
          <button
            type="button"
            className="btn-primary"
            onClick={() => {
              setEditing(null);
              setEditorError('');
              setEditorOpen(true);
            }}
          >
            {t('webhooks.ajouter')}
          </button>
        </div>
      )}

      {data.hooks.length === 0 ? (
        data.enabled && (
          <div className="card mt-3">
            <EmptyState
              icon={<Glyph name="signal" />}
              title={t('webhooks.vide.titre')}
              hint={t('webhooks.vide.hint')}
            />
          </div>
        )
      ) : (
        <ul className="mt-4 list-none space-y-3">
          {data.hooks.map((hook) => (
            <WebhookCard
              key={hook.id}
              partyId={pid}
              hook={hook}
              serverEnabled={data.enabled}
              busy={busyId === hook.id}
              logRefreshKey={logRefreshKey}
              onTest={() => onTest(hook)}
              onEdit={() => onEdit(hook)}
              onToggle={() => onToggle(hook)}
              onRotate={() => onRotate(hook)}
              onDelete={() => onDelete(hook)}
            />
          ))}
        </ul>
      )}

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
    </div>
  );
}
