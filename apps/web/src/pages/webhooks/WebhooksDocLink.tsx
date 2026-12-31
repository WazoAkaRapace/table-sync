/*
 * Le lien vers la doc des webhooks — le pied du registre et la feuille de la
 * clef secrète le posent au moment où le MD en a besoin. Dans le dialecte des
 * portes encre : la flèche passe au sang au survol, jamais au repos.
 */
import { useTranslation } from 'react-i18next';
import { WEBHOOKS_DOC_URL } from '../../links';

export function WebhooksDocLink({
  label,
  className = '',
}: {
  /** La clé i18n du libellé — le pied du registre dit la phrase entière, la clef secrète un raccourci. */
  label: 'webhooks.doc.lien' | 'webhooks.doc.lien.court';
  className?: string;
}) {
  const { t } = useTranslation();
  return (
    <a
      href={WEBHOOKS_DOC_URL}
      target="_blank"
      rel="noopener noreferrer"
      className={`inline-flex min-h-11 items-center gap-1 text-xs text-ink-600 underline decoration-parchment-400 underline-offset-4 transition-colors hover:text-blood-600 hover:decoration-blood-300 motion-reduce:transition-none ${className}`}
    >
      {t(label)}
      <span aria-hidden="true">↗</span>
      <span className="sr-only">{t('webhooks.doc.nouvel.onglet')}</span>
    </a>
  );
}
