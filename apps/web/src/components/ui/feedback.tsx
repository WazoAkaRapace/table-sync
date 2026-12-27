import type React from 'react';
import { useTranslation } from 'react-i18next';

// ---------- Simple states & toasts ----------

export function LoadingSpinner({ label }: { label?: string }) {
  const { t } = useTranslation();
  return (
    <div className="flex items-center justify-center py-12">
      <div className="text-ink-400 animate-pulse">{label ?? t('common.loading')}</div>
    </div>
  );
}

export function ErrorMsg({ message, onRetry }: { message: string; onRetry?: () => void }) {
  const { t } = useTranslation();
  return (
    <div
      className="bg-red-50 border border-red-200 text-red-700 rounded-xl p-4 text-sm flex items-center justify-between gap-3"
      role="alert"
    >
      <span>{message}</span>
      {/* Sur liaison capricieuse, une bannière passive force la navigation pour
          rejouer la requête — le bouton la rejoue sur place. */}
      {onRetry && (
        <button
          type="button"
          className="btn-secondary shrink-0 text-sm"
          onClick={onRetry}
          aria-label={t('common.retry')}
        >
          ↻
        </button>
      )}
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  hint,
}: {
  icon: React.ReactNode;
  title: string;
  hint?: string;
}) {
  return (
    <div className="text-center py-12 px-4">
      <div className="text-4xl mb-2" aria-hidden="true">
        {icon}
      </div>
      <p className="text-ink-700 font-medium">{title}</p>
      {hint && <p className="text-ink-400 text-sm mt-1">{hint}</p>}
    </div>
  );
}

// ---------- Toast system ----------

export interface Toast {
  id: number;
  message: string;
  kind: 'success' | 'error' | 'warn';
}

export function ToastStack({
  toasts,
  onDismiss,
}: {
  toasts: Toast[];
  onDismiss: (id: number) => void;
}) {
  return (
    <div
      className="fixed bottom-[calc(8rem+env(safe-area-inset-bottom))] lg:bottom-4 left-1/2 -translate-x-1/2 z-50 flex flex-col gap-2 items-center pointer-events-none"
      aria-live="polite"
      aria-atomic="true"
    >
      {toasts.map((t) => (
        <div
          key={t.id}
          className={`toast-enter pointer-events-auto px-4 py-2.5 rounded-xl shadow-lg text-sm font-medium max-w-sm ${
            t.kind === 'success'
              ? 'bg-green-600 text-white'
              : t.kind === 'warn'
                ? 'bg-orange-500 text-white'
                : 'bg-red-600 text-white'
          }`}
          onClick={() => onDismiss(t.id)}
        >
          {t.message}
        </div>
      ))}
    </div>
  );
}
