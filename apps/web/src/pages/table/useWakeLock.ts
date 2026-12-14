import { useEffect } from 'react';

/**
 * Garde l'écran allumé tant que la page est au premier plan (Screen Wake
 * Lock) — l'écran de table passe la soirée posé face aux joueurs, personne
 * ne le touche. Le verrou lâche tout seul quand l'onglet passe derrière
 * (sieste, changement d'app) : on le redemande au retour au premier plan.
 *
 * Sans un mot. Un navigateur peut le refuser (mode économie d'énergie,
 * contexte non sûr) ou ne pas le connaître : l'écran n'en dit rien — ni sur
 * la couverture, ni dans le bandeau. Le réglage de veille de la tablette
 * fait foi, ce n'est pas l'affaire de la table.
 */
export function useWakeLock(enabled: boolean): void {
  useEffect(() => {
    if (!enabled) return;
    const wakeLock = navigator.wakeLock;
    if (!wakeLock) return;
    let sentinel: WakeLockSentinel | null = null;
    let disposed = false;

    const acquire = async () => {
      if (disposed || document.visibilityState !== 'visible') return;
      if (sentinel && !sentinel.released) return;
      try {
        const lock = await wakeLock.request('screen');
        if (disposed) {
          void lock.release();
          return;
        }
        sentinel = lock;
        // L'OS ou le navigateur lâche le verrou (onglet derrière, économie
        // d'énergie) : plus rien ne tient l'écran — on le redemandera.
        lock.addEventListener('release', () => {
          if (sentinel === lock) sentinel = null;
        });
      } catch {
        // Refus : une limite du navigateur, pas une panne de l'écran — on
        // garde le silence (une nouvelle demande partira au retour au premier plan).
        sentinel = null;
      }
    };

    void acquire();
    document.addEventListener('visibilitychange', acquire);
    return () => {
      disposed = true;
      document.removeEventListener('visibilitychange', acquire);
      void sentinel?.release();
      sentinel = null;
    };
  }, [enabled]);
}
