/**
 * Le carillon du tour d'un joueur — écran de table.
 *
 * Un signal sonore pour la table : « aux joueurs de jouer ». Deux notes
 * synthétisées à la volée (Web Audio) — aucun fichier audio à livrer, donc
 * rien à licencier dans un dépôt public MIT. Le CHOIX du son (joueur vs
 * monstre) est fait par l'écran, qui connaît le type du combattant courant ;
 * ce module ne fabrique que le son, quand on lui demande.
 *
 * Politique autoplay : un contexte naît au premier appel (ou au premier geste
 * via primeAudioOnGesture). Sur une tablette laissée sans interaction, le
 * navigateur peut garder le contexte suspendu — pire cas, silence jusqu'au
 * premier tap, jamais un plantage.
 */

let ctx: AudioContext | null = null;

function context(): AudioContext | null {
  if (ctx) return ctx;
  try {
    const w = window as typeof globalThis & {
      webkitAudioContext?: typeof AudioContext;
    };
    const Ctor = w.AudioContext ?? w.webkitAudioContext;
    if (!Ctor) return null;
    ctx = new Ctor();
    return ctx;
  } catch {
    return null;
  }
}

/** Une note : attaque courte, déclin exponentiel — un « bip » doux, pas un beep. */
function ring(c: AudioContext, freq: number, at: number, dur: number, volume: number): void {
  const osc = c.createOscillator();
  const gain = c.createGain();
  osc.type = 'sine';
  osc.frequency.value = freq;
  gain.gain.setValueAtTime(0, at);
  gain.gain.linearRampToValueAtTime(volume, at + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  osc.connect(gain);
  gain.connect(c.destination);
  osc.start(at);
  osc.stop(at + dur + 0.05);
}

/**
 * Le carillon : un appel montant (do5 → sol5, quinte juste). Deux notes,
 * jamais fort — la tablette vit à côté de la table, pas sur l'estrade.
 */
export function playPlayerTurnChime(): void {
  try {
    const c = context();
    if (!c) return;
    if (c.state === 'suspended') void c.resume().catch(() => undefined);
    const t0 = c.currentTime + 0.03;
    ring(c, 523.25, t0, 0.38, 0.18); // do5
    ring(c, 783.99, t0 + 0.15, 0.45, 0.16); // sol5
  } catch {
    /* Le son ne casse jamais l'écran de table. */
  }
}

/**
 * Déverrouille l'audio au premier geste de la session (pointerdown/keydown) :
 * sur une tablette laissée sans interaction, Chrome garde sinon le contexte
 * suspendu tant qu'il n'a pas vu d'activation utilisateur. Once-only : le
 * premier geste suffit, ensuite rien à faire.
 */
export function primeAudioOnGesture(): void {
  const unlock = (): void => {
    void context()
      ?.resume()
      .catch(() => undefined);
  };
  document.addEventListener('pointerdown', unlock, { once: true });
  document.addEventListener('keydown', unlock, { once: true });
}
