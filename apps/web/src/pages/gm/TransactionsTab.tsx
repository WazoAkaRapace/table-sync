// Extrait de GmDashboardPage.tsx — gate modularity R1 : le monolithe ne
// regrandit jamais. Onglet « Journal » du pupitre du MD.

import { useTranslation } from 'react-i18next';
import { EmptyState } from '../../components/ui';
import { Glyph } from '../../components/Glyph';
import { appLocale } from '../../i18n';
import { parseSqliteDate } from '../../utils';
import { type Transaction } from '../GmDashboardPage-lib';

export function TransactionsTab({ transactions }: { transactions: Transaction[] }) {
  const { t } = useTranslation();
  if (transactions.length === 0) {
    return (
      <EmptyState
        icon={<Glyph name="list" />}
        title={t('md.aucune.transaction')}
        hint={t('md.les.modifications.d.inventaire')}
      />
    );
  }
  const reasonLabels: Record<string, string> = {
    add: t('md.journal.ajout'),
    adjust: t('md.journal.ajustement'),
    remove: t('md.journal.retrait'),
    'transfer-in': t('md.journal.transfert.recu'),
    'transfer-out': t('md.journal.transfert.donne'),
    'consume-food': t('md.journal.repas.consomme'),
    'consume-water': t('md.journal.eau.bue'),
    item: t('md.journal.objet'),
  };
  return (
    <div className="card divide-y divide-parchment-100">
      {transactions.map((tx) => (
        <div key={tx.id} className="p-3 flex items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <span className="flex items-baseline gap-2">
              <span className="min-w-0 truncate font-medium">{tx.itemName}</span>
              <span className="shrink-0 text-sm text-ink-400">× {Math.abs(tx.deltaQty)}</span>
            </span>
            <div className="truncate text-xs text-ink-400">
              {reasonLabels[tx.reason] || tx.reason}
              {tx.actorName ? ` · ${t('md.par', { name: tx.actorName })}` : ''}
              {' · '}
              {parseSqliteDate(tx.at).toLocaleString(appLocale(), {
                dateStyle: 'short',
                timeStyle: 'short',
              })}
            </div>
          </div>
          <span
            className={`shrink-0 text-sm font-mono font-semibold ${
              tx.deltaQty > 0 ? 'text-green-700' : 'text-red-700'
            }`}
          >
            {tx.deltaQty > 0 ? '+' : ''}
            {tx.deltaQty}
          </span>
        </div>
      ))}
    </div>
  );
}
