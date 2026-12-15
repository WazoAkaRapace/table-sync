/**
 * La couverture de l'écran de table — le splash de démarrage, réversible.
 *
 * Le splash « encre vivante » (index.html, `#ts-splash`) est AUTONOME :
 * styles inline, zéro dépendance au bundle, peint avant son téléchargement.
 * L'écran de table (/party/:id/combat/table) s'en sert comme état de repos.
 * Pas de combat en cours → le splash, tourné vers la table ; un combat
 * démarre → la chorégraphie se joue À L'ENDROIT et découvre le combat déjà
 * rangé dessous ; il se termine → la couverture se repose (chorégraphie
 * normale). UNE seule gravure : le nœud du boot est gardé, ou cloné puis
 * rejoué — jamais une seconde copie du sceau.
 *
 *   - `stashSplash()` (main.tsx) : copie le splash avant son retrait — la
 *     couverture reste disponible toute la vie de l'onglet.
 *   - `holdSplash()` : sur l'écran de table, main.tsx ne retire RIEN : la page
 *     réclame le nœud à son montage (`claimSplash()`). Filet : si elle ne
 *     vient pas (session expirée → /login), la gravure se retire comme au boot.
 *   - Les règles CSS de la couverture vivent dans index.css (« Écran de
 *     table — la couverture ») : elles ne servent qu'au bundle.
 *
 * GOTCHA : la sortie n'est PAS un simple fondu. Les entrées one-shot du splash
 * (tampon, anneau, encre du wordmark, double règle, halo) sont rejouées en
 * `animation-direction: reverse` ; on les COUPE puis on les repart à zéro —
 * un simple changement de délai ne relance pas une animation finie partout.
 * Les couches vivantes (comète, runes, poussières) gardent leurs animations
 * telles quelles et s'apaisent par opacité : recalculer le délai d'une
 * animation finie la REJOUE (leçon du rail d'initiative).
 *
 * LA COUVERTURE RESPIRE : au repos, la gravure n'est pas figée — les six
 * poussières de la gravure sont menues, à peine visibles du fond de la table ;
 * la couverture en sème un champ (`breathe`), qui monte derrière le sceau
 * tant qu'elle repose. Les règles en vivent dans index.css.
 */

/** Plancher d'affichage du splash, compté depuis le DÉBUT de navigation. */
export const SPLASH_MIN_MS = 1_750;
/** Fin de la chorégraphie d'entrée (le halo se pose à 2,0 s). */
const ENTRANCE_MS = 2_050;
/** Sortie inversée, filet compris (index.css : `cover-lift` se pose à 1,15 s). */
const REVERSE_MS = 1_150;
const ROOT_ID = 'ts-splash';
const COVER_CLASS = 'ts-splash--cover';
const REVERSE_CLASS = 'ts-splash--reverse';
const OUT_CLASS = 'ts-splash--out';
const NOTE_CLASS = 'ts-cover-note';
/** Les entrées rejouées à l'envers (le rideau et l'éclat restent tels quels). */
const REVERSED = '.ts-word, .rline, .ts-ring, .ts-ring2, .ts-glow, .ts-seal';
/** La couverture respire : une poussière d'or pour cette surface de cadre. */
const IDLE_AREA = 38_000;
const IDLE_MIN = 10;
const IDLE_MAX = 30;

const rand = (min: number, max: number): number => min + Math.random() * (max - min);

/** La gravure, telle que le boot l'a servie — source de chaque couverture. */
let template: HTMLElement | null = null;
/** Le nœud de couverture courant, quand il est dans le DOM. */
let live: HTMLElement | null = null;
/** L'écran de table a pris la main : main.tsx ne retire plus le splash. */
let claimed = false;
/** Instant (performance.now()) où la couverture peut s'inverser sans coupure. */
let readyAt = 0;
/** Les traits d'encre de la couverture (vide = rien). */
let note: string[] = [];
let holdTimer: number | null = null;
/** Génération des inversions : poser la couverture annule celle en attente. */
let generation = 0;

/** Le chemin est-il celui de l'écran de table ? */
export function isTableScreenPath(pathname: string): boolean {
  return /^\/party\/\d+\/combat\/table\/?$/.test(pathname);
}

function reducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** Combien de poussières respirent dans un cadre de cette surface (en px). */
export function idleMoteCount(width: number, height: number): number {
  return Math.min(IDLE_MAX, Math.max(IDLE_MIN, Math.round((width * height) / IDLE_AREA)));
}

/**
 * La couverture RESPIRE : au repos, la gravure n'est pas figée. Un champ de
 * poussières d'or monte lentement à travers le parchemin, derrière le sceau —
 * chacune son allure, son balancement, son scintillement (les règles vivent
 * dans index.css). Autant que la place en demande, une constellation nouvelle
 * à chaque repos. Les six poussières de la gravure restent intactes :
 * celles-ci portent `tmote--idle` et ne vivent que sur la couverture. Sous
 * prefers-reduced-motion, rien : la page est gravée, immobile.
 */
function breathe(el: HTMLElement): void {
  const field = el.querySelector<HTMLElement>('.ts-motes');
  if (!field || reducedMotion()) return;
  const count = idleMoteCount(window.innerWidth, window.innerHeight);
  const motes = document.createDocumentFragment();
  for (let i = 0; i < count; i += 1) {
    // Une sur cinq est PROCHE : plus large, plus douce, plus vive — le champ a de la profondeur.
    const near = Math.random() < 0.2;
    const mote = document.createElement('i');
    mote.className = near ? 'tmote tmote--idle tmote--near' : 'tmote tmote--idle';
    mote.style.top = `${rand(0, 100).toFixed(1)}%`;
    mote.style.left = `${rand(1, 99).toFixed(1)}%`;
    mote.style.width = mote.style.height = `${(near ? rand(9, 14) : rand(3.5, 7)).toFixed(1)}px`;
    const set = (name: string, value: string): void => mote.style.setProperty(name, value);
    set('--ts-mo', (near ? rand(0.14, 0.26) : rand(0.45, 0.85)).toFixed(2));
    set('--ts-d', `${(near ? rand(14, 24) : rand(18, 32)).toFixed(1)}s`);
    set('--ts-dl', `${rand(1.8, 9).toFixed(1)}s`);
    set('--ts-dy', `${(-(near ? rand(220, 420) : rand(120, 240))).toFixed(0)}px`);
    set('--ts-sw', `${rand(8, 18).toFixed(0)}px`);
    set('--ts-s', `${rand(4.5, 8).toFixed(1)}s`);
    set('--ts-sp', `${(-rand(0, 8)).toFixed(1)}s`);
    set('--ts-t', `${rand(2.8, 6).toFixed(1)}s`);
    set('--ts-tp', `${(-rand(0, 6)).toFixed(1)}s`);
    set('--ts-ts', near ? '0.8' : '0.5');
    motes.appendChild(mote);
  }
  field.appendChild(motes);
}

function stopHold(): void {
  if (holdTimer === null) return;
  window.clearInterval(holdTimer);
  holdTimer = null;
}

/** La ligne d'écran lecteur du boot (« Chargement… ») n'a pas de sens au repos. */
function quiet(el: HTMLElement): void {
  el.querySelector('.ts-sr')?.remove();
}

function applyNote(): void {
  const el = live;
  if (!el?.isConnected) return;
  const stage = el.querySelector<HTMLElement>('.ts-stage');
  if (!stage) return;
  // La gravure est muette pour les lecteurs d'écran (aria-hidden sur la
  // scène) ; le trait d'encre, lui, doit s'entendre : sur la couverture, le
  // voile quitte la scène (le sceau garde le sien) et la note se pose en
  // zone de statut — elle change quand le réseau tombe ou revient.
  stage.removeAttribute('aria-hidden');
  stage.querySelector('.ts-mark')?.setAttribute('aria-hidden', 'true');
  let p = stage.querySelector<HTMLElement>(`.${NOTE_CLASS}`);
  if (!p) {
    p = document.createElement('p');
    p.className = NOTE_CLASS;
    p.setAttribute('role', 'status');
    stage.appendChild(p);
  }
  p.replaceChildren(
    ...note.map((line) => {
      const span = document.createElement('span');
      span.textContent = line;
      return span;
    }),
  );
}

/**
 * Garde une copie du splash avant son retrait (main.tsx) — la couverture de
 * l'écran de table reste disponible toute la vie de l'onglet, même une fois
 * le nœud du boot parti. À appeler AVANT le premier retrait.
 */
export function stashSplash(): void {
  const el = document.getElementById(ROOT_ID);
  if (el) template = el.cloneNode(true) as HTMLElement;
}

/**
 * Sur l'écran de table, le splash N'EST PAS retiré : c'est l'état de repos
 * de la page, et elle réclame le nœud à son montage. Filet : si personne ne
 * le réclame (session expirée → /login), la gravure se retire comme au boot —
 * l'écran de connexion ne doit pas rester couvert.
 */
export function holdSplash(): void {
  holdTimer = window.setInterval(() => {
    if (claimed || isTableScreenPath(window.location.pathname)) return;
    stopHold();
    dismissSplash();
  }, 250);
}

/**
 * Retire le splash de démarrage (fondu + flou vers l'app rendue dessous).
 * Le plancher se compte depuis le DÉBUT de la navigation : la gravure a
 * droit à son temps. L'écran de table, lui, l'a réclamé : on s'incline.
 */
export function dismissSplash(): void {
  const el = document.getElementById(ROOT_ID);
  if (!el) return;
  const wait = Math.max(0, SPLASH_MIN_MS - performance.now());
  window.setTimeout(() => {
    if (claimed || !el.isConnected) return;
    el.classList.add(OUT_CLASS);
    // Filet : sous transitionend manqué (onglet en arrière-plan), le nœud
    // part quand même — le splash est pointer-events:none, jamais bloquant.
    window.setTimeout(() => el.remove(), 650);
  }, wait);
}

/**
 * L'écran de table prend la main sur le splash. Le nœud du boot sert tel
 * quel — sa chorégraphie se poursuit sans à-coup ; en rafraîchissement de
 * session (`html.ts-calm` le masque en amont), la classe de couverture le
 * rend et la gravure rejoue.
 */
export function claimSplash(): void {
  claimed = true;
  stopHold();
  const el = document.getElementById(ROOT_ID);
  if (el && !el.classList.contains(OUT_CLASS)) {
    live = el;
    el.classList.add(COVER_CLASS);
    quiet(el);
    breathe(el);
    readyAt = reducedMotion() ? 0 : SPLASH_MIN_MS;
    applyNote();
    return;
  }
  el?.remove();
  presentCover();
}

/** Pose la couverture (chorégraphie d'entrée, puis repos). Idempotent.
 *  Annule toute inversion en attente (un combat terminé avant d'avoir
 *  commencé n'a pas à lever la couverture). */
export function presentCover(): void {
  generation += 1;
  if (live?.isConnected && !live.classList.contains(REVERSE_CLASS)) {
    applyNote();
    return;
  }
  live?.remove();
  const el = template ? (template.cloneNode(true) as HTMLElement) : null;
  if (!el) return;
  el.classList.add(COVER_CLASS);
  quiet(el);
  breathe(el);
  live = el;
  document.body.appendChild(el);
  readyAt = reducedMotion() ? 0 : performance.now() + ENTRANCE_MS;
  applyNote();
}

/**
 * La couverture se lève : la gravure se joue à l'envers et le combat déjà
 * rangé dessous apparaît. Attend que l'entrée soit posée (un combat qui
 * démarre pendant la chorégraphie ne la coupe pas). Retour : nœud retiré.
 */
export async function reverseCover(): Promise<void> {
  const el = live;
  if (!el?.isConnected) return;
  const mine = generation;
  const wait = Math.max(0, readyAt - performance.now());
  await new Promise<void>((resolve) => window.setTimeout(resolve, wait));
  if (mine !== generation) return; // la couverture a été reposée entre-temps
  if (live !== el || !el.isConnected) return; // retourné entre-temps
  const node: HTMLElement = el;
  if (reducedMotion()) {
    node.remove();
    live = null;
    return;
  }
  node.classList.remove(COVER_CLASS);
  node.classList.add(REVERSE_CLASS);
  // Les entrées one-shot repartent de leur état FINAL, à l'envers (voir le
  // GOTCHA d'en-tête) : on les coupe, on force un recalcul de style, on les
  // relâche sur les règles de la classe inversée.
  const targets = node.querySelectorAll<HTMLElement | SVGElement>(REVERSED);
  targets.forEach((target) => {
    target.style.animation = 'none';
  });
  void document.body.offsetWidth;
  targets.forEach((target) => {
    target.style.animation = '';
  });
  await new Promise<void>((resolve) => {
    let done = false;
    const finish = (): void => {
      if (done) return;
      done = true;
      window.clearTimeout(timer);
      node.remove();
      if (live === node) live = null;
      resolve();
    };
    // Filet : sans animationend (onglet en arrière-plan), le nœud part quand même.
    const timer = window.setTimeout(finish, REVERSE_MS + 300);
    node.addEventListener('animationend', (e) => {
      if (e.target === node && e.animationName === 'cover-lift') finish();
    });
  });
}

/**
 * La couverture se retire comme au boot : elle ne doit couvrir aucune autre
 * page. La page qui quitte l'écran de table l'appelle à son démontage ; une
 * frontière d'erreur aussi (RouteBoundary, ErrorBoundary) — une carte de
 * secours (« Réessayer ») ne reste jamais sous la gravure, que l'écran de
 * table l'ait réclamée (il a planté à son rendu) ou seulement retenue (son
 * module n'est jamais arrivé : le nœud du boot est alors toujours là).
 */
export function releaseSplash(): void {
  generation += 1;
  claimed = false;
  stopHold();
  const el = live?.isConnected ? live : document.getElementById(ROOT_ID);
  live = null;
  if (!el?.isConnected) return;
  el.classList.remove(COVER_CLASS, REVERSE_CLASS);
  el.classList.add(OUT_CLASS);
  window.setTimeout(() => el.remove(), 650);
}

/** Les traits d'encre de la couverture — une ligne chacun (le réseau coupé). Vide = rien. */
export function setCoverNote(notes: string[]): void {
  note = notes;
  applyNote();
}
