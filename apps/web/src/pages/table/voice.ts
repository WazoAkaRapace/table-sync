/**
 * LA VOIX DE L'ÉCRAN — les instruments, et la salle où ils jouent.
 *
 * Tout est synthétisé à la volée (Web Audio) : aucun fichier à livrer, donc
 * rien à licencier dans un dépôt public MIT. Le CHOIX de ce qui joue reste à
 * l'écran (`turnSound.ts`) ; ici ne vivent que les timbres.
 *
 * LE COR — deux dents de scie désaccordées sous un passe-bas dont la lumière
 * s'ouvre au coup puis se referme, une octave grave dessous : l'appel d'un
 * cuivre, pas un bip. LA TIMBALE — un sinusoïde qui dégringole et un souffle
 * de cuir : le poids. LE BOURDON — le cor grave, tenu : ce qui porte. L'ÉCLAT
 * — une cloche : ce qui brille en dernier. Et LA SALLE — une réverbération de
 * pierre, engendrée : un souffle blanc qui s'éteint en refroidissant. C'est
 * elle qui fait le lointain — le verdict n'est plus un signal, il est prononcé
 * quelque part.
 *
 * Les instruments s'écrivent sur N'IMPORTE QUEL contexte — l'AudioContext de
 * la table, un OfflineAudioContext pour mesurer : le son mesuré est le son
 * joué.
 */

/** Ce qu'un contexte accorde aux instruments : la scène sèche et la salle. */
export interface Voice {
  dry: AudioNode;
  hall: AudioNode;
}

/** La forme d'un coup de cor. */
export interface HornShape {
  /** La lumière du timbre, de 0 à 1 : le cor à nu, ou bouché. */
  bright?: number;
  /** La note ENFLE jusqu'à son terme au lieu de s'asseoir. */
  swell?: boolean;
  /** La note FILE : elle s'aiguise en s'en allant, sans résoudre. */
  flee?: boolean;
  /** Sa part dans la salle, de 0 à 1 — à sec, la salle ne répond pas. */
  room?: number;
}

/** Le niveau général — la tablette vit à côté de la table, pas sur l'estrade.
 *  Mesuré sur le rendu hors ligne : les deux bouts de la gamme tiennent à
 *  −15 LUFS, les issues simples autour de −20, la plus calme à −23 ; la crête
 *  la plus haute reste à −5 dB. */
const LEVEL = 0.6;
/** L'équilibre des instruments, volume 1. */
const HORN_LEVEL = 0.16;
const DRUM_LEVEL = 0.5;
const BELL_LEVEL = 0.14;
const DRONE_LEVEL = 0.2;
/** La part de chaque instrument dans la salle. */
const HORN_ROOM = 0.4;
const DRUM_ROOM = 0.16;
const BELL_ROOM = 0.6;
const DRONE_ROOM = 0.3;

const rand = (min: number, max: number): number => min + Math.random() * (max - min);

/**
 * LA SALLE : une réverbération de pierre, en stéréo — deux souffles blancs
 * indépendants (la largeur), qui s'éteignent en refroidissant : chacun passe
 * dans un passe-bas qui se referme. Seize millisecondes de silence d'abord :
 * le temps que le son aille jusqu'aux murs.
 */
function stone(c: BaseAudioContext): AudioBuffer {
  const seconds = 2.8;
  const rate = c.sampleRate;
  const length = Math.round(rate * seconds);
  const away = Math.round(rate * 0.016);
  const buffer = c.createBuffer(2, length, rate);
  for (let ch = 0; ch < 2; ch += 1) {
    const data = buffer.getChannelData(ch);
    let soft = 0;
    for (let i = away; i < length; i += 1) {
      const t = (i - away) / (length - away);
      const gate = 0.55 * (1 - t) ** 1.6 + 0.012;
      soft += (rand(-1, 1) - soft) * gate;
      data[i] = soft * (1 - t) ** 2.6;
    }
  }
  return buffer;
}

/** Un souffle blanc — le cuir de la timbale. */
function breath(c: BaseAudioContext): AudioBuffer {
  const length = Math.round(c.sampleRate * 0.14);
  const buffer = c.createBuffer(1, length, c.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i += 1) data[i] = rand(-1, 1);
  return buffer;
}

/**
 * Monte la voix sur un contexte et la branche sur `out` : les instruments
 * arrivent à nu sur la scène et, pour une part d'eux-mêmes, dans la salle ;
 * tout passe par un garde-fou — rien ne sature, même l'accord du triomphe.
 */
export function buildVoice(c: BaseAudioContext, out: AudioNode): Voice {
  const guard = c.createDynamicsCompressor();
  guard.threshold.value = -3;
  guard.knee.value = 3;
  guard.ratio.value = 20;
  guard.attack.value = 0.003;
  guard.release.value = 0.2;
  guard.connect(out);
  const mix = c.createGain();
  mix.gain.value = LEVEL;
  mix.connect(guard);
  const dry = c.createGain();
  dry.connect(mix);
  const hall = c.createConvolver();
  hall.buffer = stone(c);
  hall.connect(mix);
  return { dry, hall };
}

/** Où l'on branche un instrument : à nu sur la scène, et une part de lui dans la salle. */
function place(c: BaseAudioContext, v: Voice, node: AudioNode, room: number): void {
  node.connect(v.dry);
  const send = c.createGain();
  send.gain.value = room;
  node.connect(send);
  send.connect(v.hall);
}

/** LE COR. `hold` : le temps qu'il tient ; les notes longues s'éteignent plus lentement. */
export function horn(
  c: BaseAudioContext,
  v: Voice,
  freq: number,
  at: number,
  hold: number,
  volume: number,
  shape: HornShape = {},
): void {
  const bright = shape.bright ?? 1;
  const release = hold > 0.7 ? 0.7 : 0.16;
  const end = at + hold;
  const stop = end + release * 1.8;
  const peak = volume * HORN_LEVEL;
  const env = c.createGain();
  const g = env.gain;
  g.setValueAtTime(0.0001, at);
  if (shape.swell) {
    // La note enfle : à mi-hauteur d'abord, pleine à son terme.
    g.linearRampToValueAtTime(peak * 0.5, at + 0.14);
    g.linearRampToValueAtTime(peak, end);
  } else {
    // Le coup : pleine en 45 ms, puis elle s'asseoit et tient.
    g.linearRampToValueAtTime(peak, at + 0.045);
    g.setTargetAtTime(peak * 0.74, at + 0.045, 0.16);
  }
  g.setTargetAtTime(0, end, release / 4);

  // La lumière du timbre : fermée au repos, ouverte au coup, elle se referme.
  const light = c.createBiquadFilter();
  light.type = 'lowpass';
  light.Q.value = 0.9;
  const open = Math.min(4200, Math.max(900, freq * 5.5)) * bright;
  const rest = Math.max(480, freq * 2.4) * bright;
  light.frequency.setValueAtTime(rest, at);
  light.frequency.linearRampToValueAtTime(open, at + 0.09);
  light.frequency.setTargetAtTime(rest, at + 0.09, 0.28);
  light.connect(env);

  for (const cents of [-7, 7]) {
    const o = c.createOscillator();
    o.type = 'sawtooth';
    o.detune.value = cents;
    // Le coup de cuivre : la note part d'un soupir dessous et rejoint sa hauteur.
    o.frequency.setValueAtTime(freq * 0.976, at);
    o.frequency.exponentialRampToValueAtTime(freq, at + 0.09);
    if (shape.flee) {
      // Elle file : aiguise en s'en allant, sans résoudre.
      o.frequency.setValueAtTime(freq, at + hold * 0.4);
      o.frequency.linearRampToValueAtTime(freq * 1.035, end + release * 0.6);
    }
    o.connect(light);
    o.start(at);
    o.stop(stop);
  }
  // L'octave grave dessous : le poids du cuivre.
  const under = c.createOscillator();
  under.type = 'sine';
  under.frequency.value = freq / 2;
  const underGain = c.createGain();
  underGain.gain.value = 0.5;
  under.connect(underGain);
  underGain.connect(env);
  under.start(at);
  under.stop(stop);

  place(c, v, env, HORN_ROOM * (shape.room ?? 1));
}

/** LA TIMBALE : le poids. `weight` dessous 1 l'alourdit — la chute d'une défaite. */
export function drum(c: BaseAudioContext, v: Voice, at: number, volume: number, weight = 1): void {
  const peak = volume * DRUM_LEVEL;
  const mix = c.createGain();
  const skin = c.createOscillator();
  skin.type = 'sine';
  skin.frequency.setValueAtTime(160 * weight, at);
  skin.frequency.exponentialRampToValueAtTime(52 * weight, at + 0.26);
  const body = c.createGain();
  body.gain.setValueAtTime(0.0001, at);
  body.gain.linearRampToValueAtTime(peak, at + 0.008);
  body.gain.exponentialRampToValueAtTime(0.0001, at + 1.25);
  skin.connect(body);
  body.connect(mix);
  skin.start(at);
  skin.stop(at + 1.3);
  // Le cuir : un souffle bref, sous un passe-bas.
  const leather = c.createBufferSource();
  leather.buffer = breath(c);
  const veil = c.createBiquadFilter();
  veil.type = 'lowpass';
  veil.frequency.value = 900;
  const rustle = c.createGain();
  rustle.gain.setValueAtTime(peak * 0.5, at);
  rustle.gain.exponentialRampToValueAtTime(0.0001, at + 0.13);
  leather.connect(veil);
  veil.connect(rustle);
  rustle.connect(mix);
  leather.start(at);
  place(c, v, mix, DRUM_ROOM);
}

/** L'ÉCLAT : une cloche — la fondamentale, son octave, sa douzième, qui s'éteignent chacune
 *  plus vite. */
export function bell(
  c: BaseAudioContext,
  v: Voice,
  freq: number,
  at: number,
  hold: number,
  volume: number,
): void {
  const mix = c.createGain();
  const partials: readonly (readonly [number, number, number])[] = [
    [1, 1, 1],
    [2, 0.4, 0.55],
    [3.01, 0.15, 0.35],
  ];
  for (const [ratio, share, life] of partials) {
    const o = c.createOscillator();
    o.type = 'sine';
    o.frequency.value = freq * ratio;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.linearRampToValueAtTime(volume * BELL_LEVEL * share, at + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, at + hold * life);
    o.connect(g);
    g.connect(mix);
    o.start(at);
    o.stop(at + hold * life + 0.05);
  }
  place(c, v, mix, BELL_ROOM);
}

/** LE BOURDON : les cors graves, tenus — ils se lèvent lentement et portent le verdict. */
export function drone(
  c: BaseAudioContext,
  v: Voice,
  freqs: readonly number[],
  at: number,
  hold: number,
  volume: number,
): void {
  const peak = volume * DRONE_LEVEL;
  const env = c.createGain();
  env.gain.setValueAtTime(0.0001, at);
  env.gain.linearRampToValueAtTime(peak, at + 0.35);
  env.gain.setValueAtTime(peak, at + hold);
  env.gain.setTargetAtTime(0, at + hold, 0.3);
  const veil = c.createBiquadFilter();
  veil.type = 'lowpass';
  veil.frequency.value = 520;
  veil.Q.value = 0.7;
  veil.connect(env);
  const stop = at + hold + 1.8;
  // Chaque note pèse pareil, seule ou en accord.
  const share = 1 / Math.sqrt(freqs.length);
  for (const f of freqs) {
    for (const cents of [-6, 6]) {
      const o = c.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = f;
      o.detune.value = cents;
      const g = c.createGain();
      g.gain.value = share;
      o.connect(g);
      g.connect(veil);
      o.start(at);
      o.stop(stop);
    }
  }
  place(c, v, env, DRONE_ROOM);
}

/** Un motif à écrire : les instruments, comptés depuis l'instant où le verdict se prononce. */
export interface Baton {
  horn(freq: number, at: number, hold: number, volume: number, shape?: HornShape): void;
  drum(at: number, volume: number, weight?: number): void;
  bell(freq: number, at: number, hold: number, volume: number): void;
  drone(freqs: readonly number[], at: number, hold: number, volume: number): void;
}

/** La baguette d'un motif : ce qu'elle écrit sonne à `t0 + at`. */
export function baton(c: BaseAudioContext, v: Voice, t0: number): Baton {
  return {
    horn: (freq, at, hold, volume, shape) => horn(c, v, freq, t0 + at, hold, volume, shape),
    drum: (at, volume, weight) => drum(c, v, t0 + at, volume, weight),
    bell: (freq, at, hold, volume) => bell(c, v, freq, t0 + at, hold, volume),
    drone: (freqs, at, hold, volume) => drone(c, v, freqs, t0 + at, hold, volume),
  };
}
