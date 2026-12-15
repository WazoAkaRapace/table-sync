/**
 * L'écran de table — le combat tourné vers les joueurs.
 *
 * Un écran qu'on pose une fois sur la table (tablette, paysage, connectée en
 * tant que MD) et que plus personne ne touche : chaque combat suit, tout seul.
 * Deux états, une même gravure entre eux :
 *   - REPOS : le splash de démarrage de l'app (cover.ts) couvre l'écran ;
 *   - COMBAT : trois colonnes — les héros | l'ordre du tour | les adversaires
 *     — sous un bandeau nuit (nom de la rencontre, Tour N), et le nom de qui
 *     joue EN GRAND en tête du combat — qui vient ensuite se lit sous lui —,
 *     quand la scène a la place pour lui.
 * Un combat démarre → la couverture se joue à l'envers et le combat déjà
 * rangé dessous apparaît ; il se termine → LE VERDICT : le combat se fige,
 * son issue s'écrit à la table (pages/table/verdict/), puis la couverture se
 * repose.
 *
 * Page NUE : l'app montée autour (App.tsx) ne rend ici NI en-tête NI veilleurs
 * globaux — un bandeau de message ou une popup de journal s'afficherait
 * devant les joueurs. Rien à naviguer, rien à taper.
 *
 * Le MD y lit SA rencontre comme la table : le détail arrive en vue « table »
 * (monstres rédigés, personnages entiers) — un nom masqué ne quitte jamais
 * le serveur. L'écran reste allumé tant qu'il est visible (veilleur global
 * de App.tsx, préférence de compte « Garder l'écran allumé »), se
 * resynchronise tout seul (sonde, reconnexion, retour au premier plan).
 */

import type { PartyDetail } from '@table-sync/shared';
import { useQuery } from '@tanstack/react-query';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router-dom';
import api from '../../api';
import { useAuth } from '../../auth';
import { combatOutcomeLabel } from '../../combatDisplay';
import { useIsOnline } from '../../components/OfflineBanner';
import { claimSplash, presentCover, releaseSplash, reverseCover, setCoverNote } from '../../cover';
import { useSync } from '../../sync';
import { useSceneGlide } from './motion';
import TableSpine from './TableSpine';
import { AdversaryCard, HeroCard, RowMark, useCombatantName, useSlotName } from './TableParts';
import { buildTableBoard, tableCamps, tableDensity } from './tableModel';
import { playPlayerTurnChime, primeAudioOnGesture } from './turnSound';
import { useTableFight } from './useTableFight';
import TableVerdict from './verdict/TableVerdict';
import { SPINE_CSS } from './verdict/grammar';

type Phase = 'loading' | 'cover' | 'fight' | 'verdict' | 'forbidden' | 'error';

/** Portrait ou écran étroit : les colonnes s'empilent et la page défile — la
 * scène n'a plus de cadre à mesurer (le même seuil que index.css). */
const STACKED = '(max-width: 900px), (orientation: portrait)';
/** L'air que la scène garde autour d'elle quand elle accueille le nom de qui
 * joue : 16 px au-dessus de lui, 16 px sous le combat. Le nom en tête est ce
 * que la table lit en premier — il reste tant que la scène peut l'accueillir. */
const TURN_AIR = 32;
/** L'air autour d'une rangée à garder en vue (le repère d'une carte à cheval
 * sur son bord supérieur dépasse d'un demi-repère). */
const ROW_AIR = 10;

/** Le message d'erreur de l'API (français, déjà formulé par le serveur), sinon rien. */
function apiErrorMessage(err: unknown): string {
  const response = (err as { response?: { data?: { error?: unknown } } } | null)?.response;
  return typeof response?.data?.error === 'string' ? response.data.error : '';
}

/** La hauteur DONT une liste a besoin — celle de son contenu, lue sur la
 * MISE EN PAGE : jamais `scrollHeight` ni les rects (une rangée en
 * glissement gonfle les deux), jamais sa boîte (une colonne trop courte est
 * rabattue, son contenu défile). `offsetTop` se lit depuis le bord intérieur
 * de l'offsetParent : la colonne du tour (positionnée) en est un pour ses
 * créneaux — son filet de tête se rend —, une liste de camp non. */
function neededHeight(list: HTMLElement): number {
  let bottom = 0;
  for (const row of list.querySelectorAll<HTMLElement>(':scope > li'))
    bottom = Math.max(bottom, row.offsetTop + row.offsetHeight);
  return bottom + (anchorsRows(list) ? list.clientTop : -list.offsetTop);
}

/** La liste est-elle le repère de ses rangées (leur offsetParent) ? La
 * colonne du tour, positionnée, l'est ; une liste de camp non — ses rangées
 * se lisent alors par différence avec son propre bord. */
function anchorsRows(list: HTMLElement): boolean {
  return list.querySelector('li')?.offsetParent === list;
}

/** La hauteur dont le COMBAT a besoin, avant tout rabattement : celle de sa
 * plus haute colonne, tête comprise, jusqu'au bas du cadre (zone sûre comprise). */
function boardHeight(cols: HTMLElement): number {
  let bottom = 0;
  for (const col of Array.from(cols.querySelectorAll<HTMLElement>('.table-col'))) {
    const list = col.querySelector<HTMLElement>('.table-list, .table-spine');
    if (list) bottom = Math.max(bottom, list.offsetTop + neededHeight(list));
  }
  return bottom - cols.offsetTop + parseFloat(getComputedStyle(cols).paddingBottom);
}

/** La place d'une rangée dans sa liste, telle que défilée (0 : en tête). */
const topOf = (list: HTMLElement, row: HTMLElement): number =>
  row.offsetTop - list.scrollTop + (anchorsRows(list) ? list.clientTop : -list.offsetTop);

/** Garde en vue, dans une colonne qui défile, le combattant courant — et son
 * suivant quand la colonne les tient d'un même regard (il prépare son tour) ;
 * sinon le courant seul, centré. Rien ne se passe dans une colonne qui tient
 * entière : le combat est déjà tout là. */
function keepTurnInView(list: HTMLElement, smooth: boolean): void {
  if (neededHeight(list) <= list.clientHeight + 1) return;
  const rows = Array.from(list.querySelectorAll<HTMLElement>(':scope > li[data-turn]'));
  const current = rows.find((row) => row.dataset.turn === 'now');
  if (!current) return;
  const span = (of: HTMLElement[]): { top: number; bottom: number } => ({
    top: Math.min(...of.map((row) => topOf(list, row))) - ROW_AIR,
    bottom: Math.max(...of.map((row) => topOf(list, row) + row.offsetHeight)) + ROW_AIR,
  });
  let { top, bottom } = span(rows);
  if (bottom - top > list.clientHeight) ({ top, bottom } = span([current]));
  const delta = top - (list.clientHeight - (bottom - top)) / 2;
  list.scrollTo({ top: list.scrollTop + delta, behavior: smooth ? 'smooth' : 'auto' });
}

export default function TableCombatScreen() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { partyId: rawPartyId } = useParams();
  const partyId = Number(rawPartyId);
  const { status } = useSync();
  const nameOf = useCombatantName();
  // Le résumé du bandeau, lui, dit l'effectif d'un groupe (« ×2 » à l'écrit).
  const spoken = useSlotName();
  // Hors réseau vu par le navigateur, ou socket tombé : l'écran peut ne
  // plus être à jour — il le dit (bande de nuit, ou trait d'encre de la couverture).
  const offline = !useIsOnline() || status === 'disconnected';

  // Le droit d'ouvrir l'écran : MD du groupe, et rien d'autre.
  const access = useQuery({
    queryKey: ['table-access', partyId],
    queryFn: async () => (await api.get(`/api/parties/${partyId}`)).data as PartyDetail,
    staleTime: 60_000,
    retry: false,
  });
  const isGm =
    !!access.data && access.data.members.some((m) => m.userId === user?.id && m.role === 'gm');

  const fight = useTableFight(partyId, access.isSuccess && isGm);
  const { encounter, summary, verdict, dismissVerdict } = fight;
  // Un combat en direct reprend l'écran, même en plein verdict : celui-ci se
  // referme vite et lui cède la place.
  const cut = verdict !== null && encounter !== null;

  // La couverture ne se lève que sur un combat RANGÉ dessous : la liste
  // décide de QUI est affiché, le détail (vue table) doit être en main.
  // L'écran ne montre jamais un bandeau sur un plateau vide — en attendant,
  // la couverture reste posée. Le verdict, lui, parle sur le combat FIGÉ tel
  // que l'écran l'a montré : il ne passe jamais par la couverture.
  const phase: Phase = access.isPending
    ? 'loading'
    : access.isError
      ? 'error'
      : !isGm
        ? 'forbidden'
        : verdict
          ? 'verdict'
          : encounter
            ? 'fight'
            : 'cover';

  // La clôture du verdict : la page fond (le retrait du splash de boot),
  // puis il rend le combat — à la couverture, ou au combat qui l'a repris.
  // Une correction de l'issue pendant ce fondu ramène la page : le verdict se
  // re-prononce.
  const [closing, setClosing] = useState(false);
  const startClosing = useCallback(() => setClosing(true), []);
  const againVerdict = useCallback(() => setClosing(false), []);
  const closeVerdict = useCallback(() => {
    setClosing(false);
    dismissVerdict();
  }, [dismissVerdict]);

  // ---------- La couverture ----------
  // Prise en main au montage : le splash du boot reste, tel quel. Chaque
  // phase le pose ou le lève ; quitter l'écran le rend au retrait du boot.
  useEffect(() => {
    claimSplash();
    return () => releaseSplash();
  }, []);
  useEffect(() => {
    if (phase === 'cover' || phase === 'loading') presentCover();
    else if (phase === 'fight') void reverseCover();
    else releaseSplash();
  }, [phase]);
  // L'unique trait d'encre de la couverture : ce que le MD doit savoir en
  // posant l'écran — le réseau coupé. Rien d'autre.
  useEffect(() => {
    const shown = phase === 'cover' || phase === 'loading';
    setCoverNote(shown && offline ? [t('table.hors.ligne')] : []);
  }, [phase, offline, t]);

  // ---------- Le combat ----------
  // Le plateau : le combat en direct — ou FIGÉ, tel que l'écran l'a montré en
  // dernier, sous son verdict. Rien n'y bouge plus : ni relève, ni repère.
  const shown = (phase === 'verdict' && verdict?.frozen) || encounter;
  const frozen = verdict !== null;
  const board = useMemo(() => (shown ? buildTableBoard(shown) : null), [shown]);
  // Paliers de densité : un combat court se lit PLUS GRAND (l'écran a de la
  // place, la table est tout aussi loin), un combat dense resserre d'un cran.
  const heroesCount = board?.heroes.length ?? 0;
  const monsters = useMemo(
    () => board?.adversaries.reduce((n, a) => n + a.members.length, 0) ?? 0,
    [board],
  );
  const density = tableDensity(heroesCount, monsters);
  // Un camp vide (duel entre personnages, embuscade sans héros) ne laisse pas
  // un tiers blanc : la scène ne montre que les camps qui ont quelqu'un.
  const camps = tableCamps(heroesCount, board?.adversaries.length ?? 0);

  const rootRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const colsRef = useRef<HTMLDivElement>(null);
  const turnRef = useRef<HTMLDivElement>(null);
  const nextRef = useRef<HTMLParagraphElement>(null);
  const turnKey = shown ? `${shown.id}:${shown.turnIndex}:${shown.round}` : null;

  // ---------- À qui le tour, en grand ----------
  // Le nom du combattant courant ouvre le combat, et qui vient ensuite se lit
  // sous lui. La scène ne les accueille que si elle a la place — le combat
  // doit tenir ENTIER, à la hauteur dont il a besoin (aucune colonne ne
  // défile), avec de l'air autour. Par ordre de sacrifice : la ligne « Ensuite »
  // se retire d'abord (le suivant reste marqué dans son camp et dans la
  // colonne du tour), le nom descend d'un cran (`data-size='petit'`), puis
  // sort du flux (`data-out`) et le combat recentre, sans un mot. Le nom en
  // grand est ce que la table lit en premier : il reste tant qu'il peut. La
  // hauteur du combat ne dépend pas de qui joue (repères sans hauteur, place
  // du filet réservée, noms sur une ligne) : la décision est donc LA MÊME d'un
  // tour à l'autre — le nom ne s'efface plus parce qu'un joueur vient de
  // prendre son tour. En portrait, les colonnes s'empilent : toujours hors du
  // flux. Décision prise sur la mise en page, AVANT la peinture et avant le
  // glissement de la scène (`useSceneGlide` l'appelle en premier). Rend vrai
  // quand ce que le bloc prend dans la scène a changé.
  const fitTurn = useCallback((): boolean => {
    const stage = stageRef.current;
    const cols = colsRef.current;
    const turn = turnRef.current;
    const next = nextRef.current;
    if (!stage || !cols || !turn) return false;
    const taken = (): number => (turn.hasAttribute('data-out') ? 0 : turn.offsetHeight);
    const before = taken();
    // Hors du flux, le bloc reste mesurable (caché, jamais display none).
    turn.setAttribute('data-out', '');
    const free = window.matchMedia(STACKED).matches ? -1 : stage.clientHeight - boardHeight(cols);
    /** Le bloc, à ce cran et avec ou sans sa ligne « Ensuite », tient-il ? */
    const fits = (petit: boolean, withNext: boolean): boolean => {
      turn.dataset.size = petit ? 'petit' : 'grand';
      next?.toggleAttribute('data-out', !withNext);
      return turn.offsetHeight + TURN_AIR <= free;
    };
    let out = true;
    for (const [petit, withNext] of [
      [false, true],
      [false, false],
      [true, false],
    ] as const) {
      if (fits(petit, withNext)) {
        out = false;
        break;
      }
    }
    turn.toggleAttribute('data-out', out);
    return taken() !== before;
  }, []);
  // La scène glisse au lieu de sauter quand une carte gagne ou perd une ligne.
  const restScene = useSceneGlide(rootRef, fitTurn);
  // Le cadre ou le combat change de taille hors de tout rendu (rotation,
  // fenêtre, police qui se charge) : la décision est reprise, la scène se repose.
  useLayoutEffect(() => {
    const stage = stageRef.current;
    const cols = colsRef.current;
    if (!stage || !cols) return;
    fitTurn();
    const observer = new ResizeObserver(() => {
      if (fitTurn()) restScene();
    });
    observer.observe(stage);
    observer.observe(cols);
    return () => observer.disconnect();
  }, [board, fitTurn, restScene]);

  // Le combattant courant — et son suivant — restent dans leur camp et dans
  // la colonne du tour, même quand un combat dense fait défiler une colonne.
  const followTurn = useCallback((): void => {
    const root = rootRef.current;
    if (!root) return;
    const smooth = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    // Seule une colonne qui DÉBORDE défile, et elle seule — jamais la page :
    // en portrait (colonnes empilées, page défilante), un `scrollIntoView`
    // naïf remontait le bandeau de nuit hors du cadre.
    const lists = new Set<HTMLElement>();
    for (const row of root.querySelectorAll<HTMLElement>("li[data-turn='now']")) {
      const list = row.closest<HTMLElement>('.table-list, .table-spine');
      if (list) lists.add(list);
    }
    lists.forEach((list) => keepTurnInView(list, smooth));
  }, []);
  useEffect(() => {
    if (turnKey) followTurn();
  }, [turnKey, followTurn]);
  // Le cadre change (rotation, fenêtre) : une colonne qui se met à défiler
  // ramène le courant — et son suivant.
  useEffect(() => {
    window.addEventListener('resize', followTurn);
    return () => window.removeEventListener('resize', followTurn);
  }, [followTurn]);

  // ---------- Le carillon du tour d'un joueur ----------
  // Un signal pour la table : « aux joueurs de jouer ». Il sonne quand le
  // combattant courant CHANGE et que c'est un joueur ; les tours de monstre
  // restent silencieux. La clé suivie est le combattant courant lui-même
  // (sa carte), pas son rang dans l'ordre : un ré-ordonnancement de
  // l'initiative laisse le tour à son combattant, donc pas de son. La
  // première apparition d'un combat compte comme une transition — un combat
  // qui s'affiche sur un tour de joueur s'annonce aussi.
  const lastCurrentKey = useRef<string | null>(null);
  useEffect(() => {
    const slot = board?.currentSlot ?? null;
    const key = slot?.key ?? null;
    const changed = key !== lastCurrentKey.current;
    lastCurrentKey.current = key;
    if (changed && slot?.type === 'player') playPlayerTurnChime();
  }, [board]);
  // Déverrouille l'audio au premier geste (politique autoplay des tablettes).
  useEffect(() => {
    primeAudioOnGesture();
  }, []);

  const current = board?.currentSlot ?? null;
  const next = board?.nextSlot ?? null;
  const nowName = current ? nameOf({ name: current.label, nameHidden: current.nameHidden }) : '';
  const nextName = next ? nameOf({ name: next.label, nameHidden: next.nameHidden }) : '';
  /** De quoi dimensionner un nom pour qu'il tienne sur UNE ligne : ses
   * caractères, le compte d'un groupe (« ×3 ») compris. */
  const sized = (name: string, count: number): number => name.length + (count > 1 ? 3 : 0);
  const nowChars = sized(nowName, current?.count ?? 1);
  const nextChars = Math.max(sized(nextName, next?.count ?? 1), 8);
  const srSummary = verdict
    ? verdict.verdict.outcome === null
      ? t('table.verdict.termine')
      : t('table.verdict.annonce', { outcome: combatOutcomeLabel(verdict.verdict.outcome, t) })
    : current && encounter
      ? next
        ? t('table.resume.avec.suivant', {
            name: spoken(current),
            next: spoken(next),
            round: encounter.round,
          })
        : t('table.resume.seul', {
            name: spoken(current),
            round: encounter.round,
          })
      : '';

  if (phase === 'forbidden') {
    return (
      <div className="table-calm">
        <h1 className="table-calm-title">{t('table.reserve.md')}</h1>
        <p className="table-calm-text">{t('table.reserve.texte')}</p>
      </div>
    );
  }
  if (phase === 'error') {
    return (
      <div className="table-calm">
        <h1 className="table-calm-title">{t('table.impossible.de.charger')}</h1>
        <p className="table-calm-text">{apiErrorMessage(access.error) || t('combat.erreur')}</p>
      </div>
    );
  }
  if (phase === 'loading' || phase === 'cover') return null;

  return (
    <div
      ref={rootRef}
      className="table-root"
      data-density={density}
      data-closing={closing ? '' : undefined}
      style={SPINE_CSS}
    >
      <header className="table-band">
        <div className="table-band-in">
          <h1 className="table-band-name">{shown?.name ?? summary?.name}</h1>
          <p className="sr-only" role="status" aria-live="polite">
            {srSummary}
          </p>
          {/* Note d'état : à voix basse, mais lisible depuis la place du MD.
              Le point rouge est celui de l'indicateur de synchro de l'app. */}
          <div className="table-band-status">
            {offline && (
              <span className="table-band-offline">
                <span aria-hidden="true" className="table-band-dot" />
                {t('app.sync.disconnected')}
              </span>
            )}
          </div>
          <span className="table-band-round">
            {t('combat.tour', { round: shown?.round ?? summary?.round ?? 0 })}
          </span>
        </div>
      </header>

      {/* La scène centre le combat dans le cadre : un combat court se tient au
          milieu de l'écran, il ne se blottit pas sous le bandeau. */}
      <div ref={stageRef} className="table-stage">
        <div className="table-scene">
          {/* À qui le tour, en grand — et qui vient ensuite sous lui ; muet
              pour les lecteurs d'écran : le résumé du bandeau le dit déjà.
              Le combat terminé, son encre se retire : la place est au verdict. */}
          {current && (
            <div
              ref={turnRef}
              className="table-turn"
              aria-hidden="true"
              data-withdraw={verdict ? '' : undefined}
              style={{ '--turn-chars': nowChars, '--next-chars': nextChars } as CSSProperties}
            >
              <p className="table-turn-name">
                <span className={current.defeated ? 'line-through' : ''}>{nowName}</span>
                {current.count > 1 && <span className="table-count">×{current.count}</span>}
              </p>
              {next && (
                <p ref={nextRef} className="table-turn-next">
                  <RowMark kind="next" />
                  <span>
                    {nextName}
                    {next.count > 1 && <span className="table-count">×{next.count}</span>}
                  </span>
                </p>
              )}
            </div>
          )}
          <div ref={colsRef} className="table-cols" data-camps={camps}>
            {(camps === 'both' || camps === 'heroes') && (
              <section className="table-col" aria-labelledby="table-col-heroes" data-camp="heroes">
                <h2 id="table-col-heroes" className="table-colhead">
                  {t('table.les.heros')}
                </h2>
                <ul className="table-list">
                  {board?.heroes.map((hero) => (
                    <li
                      key={hero.key}
                      data-turn={
                        !frozen && hero.isCurrent
                          ? 'now'
                          : !frozen && hero.isNext
                            ? 'next'
                            : undefined
                      }
                    >
                      <HeroCard hero={hero} frozen={frozen} />
                    </li>
                  ))}
                </ul>
              </section>
            )}

            <section
              className="table-col table-spine-col"
              aria-labelledby="table-col-order"
              data-camp="order"
            >
              <h2 id="table-col-order" className="table-colhead">
                {t('table.ordre.du.tour')}
              </h2>
              {board && shown && (
                <TableSpine items={board.spine} encounterKey={shown.id} frozen={frozen} />
              )}
            </section>

            {(camps === 'both' || camps === 'foes') && (
              <section className="table-col" aria-labelledby="table-col-foes" data-camp="foes">
                <h2 id="table-col-foes" className="table-colhead">
                  {t('table.les.adversaires')}
                </h2>
                <ul className="table-list">
                  {board?.adversaries.map((entry) => (
                    <li
                      key={entry.key}
                      data-turn={
                        !frozen && entry.isCurrent
                          ? 'now'
                          : !frozen && entry.isNext
                            ? 'next'
                            : undefined
                      }
                    >
                      <AdversaryCard entry={entry} frozen={frozen} />
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        </div>
        {/* LE VERDICT — l'issue du combat, par-dessus le plateau figé. */}
        {verdict && (
          <TableVerdict
            key={verdict.verdict.encounterId}
            verdict={verdict.verdict}
            cut={cut}
            stageRef={stageRef}
            onAgain={againVerdict}
            onClosing={startClosing}
            onDone={closeVerdict}
          />
        )}
      </div>
    </div>
  );
}
