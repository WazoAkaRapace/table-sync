/*
 * La clef secrète, une seule fois — à la création et à la rotation. La feuille
 * ne se referme que par « J'ai conservé la clef » : le MD ne la perd pas d'un
 * clic à côté. Elle signe chaque envoi (docs/webhooks.md) — la recette pour la
 * vérifier côté récepteur est un lien, ici, au moment où il en a besoin.
 */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Modal } from '../../components/ui';
import { copyText } from '../../utils';
import { WebhooksDocLink } from './WebhooksDocLink';

export function SecretReveal({ secret, onClose }: { secret: string; onClose: () => void }) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState<boolean | null>(null);

  async function copy() {
    setCopied(await copyText(secret));
  }

  return (
    <Modal open lockClose onClose={onClose} title={t('webhooks.clef.titre')}>
      <div className="space-y-4">
        <p className="text-sm leading-snug text-ink-700">{t('webhooks.clef.avertissement')}</p>
        <code
          className="input block select-all break-all font-mono text-sm"
          aria-label={t('webhooks.clef.titre')}
        >
          {secret}
        </code>
        <p className="text-xs leading-relaxed text-ink-500">
          {t('webhooks.clef.recette')}{' '}
          <WebhooksDocLink label="webhooks.doc.lien.court" className="min-h-0" />
        </p>
        <div className="flex gap-2">
          <button type="button" className="btn-primary flex-1" onClick={() => void copy()}>
            {copied ? t('webhooks.clef.copiee') : t('webhooks.clef.copier')}
          </button>
          <button type="button" className="btn-secondary flex-1" onClick={onClose}>
            {t('webhooks.clef.fermer')}
          </button>
        </div>
      </div>
    </Modal>
  );
}
