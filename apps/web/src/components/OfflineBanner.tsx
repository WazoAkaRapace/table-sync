import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Glyph } from './Glyph';

/**
 * Le navigateur a-t-il du réseau ? (navigator.onLine + événements
 * online/offline.) Ce que le socket ne voit pas : complément du statut de
 * synchronisation pour le bandeau ci-dessous et l'écran de table.
 */
export function useIsOnline(): boolean {
  const [online, setOnline] = useState(() => navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);
  return online;
}

/**
 * Bandeau « hors ligne » : navigator.onLine + événements online/offline.
 * Complète le point vert du SyncIndicator (qui ne voit que le socket WS) :
 * sur une tablette au réseau coupé, le joueur SAIT pourquoi rien ne répond.
 * Discret tant que tout va bien — rien n'est rendu.
 */
export function OfflineBanner() {
  const { t } = useTranslation();
  const offline = !useIsOnline();
  if (!offline) return null;
  return (
    <div
      className="fixed inset-x-0 top-0 z-[70] bg-night-900/95 text-night-100 text-center text-sm py-1.5 px-4"
      role="status"
      aria-live="polite"
    >
      <Glyph name="spark" /> {t('app.hors.ligne')}
    </div>
  );
}
