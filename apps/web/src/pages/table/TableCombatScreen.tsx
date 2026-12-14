/**
 * L'écran de table — le combat tourné vers les joueurs.
 *
 * Un écran qu'on pose une fois sur la table (tablette, paysage, connectée en
 * tant que MD) et que plus personne ne touche : chaque combat suit, tout seul.
 * Deux états, une même gravure entre eux :
 *   - REPOS : le splash de démarrage de l'app (cover.ts) couvre l'écran ;
 *   - COMBAT : trois colonnes — les héros | l'ordre du tour | les adversaires
 *     — sous un bandeau nuit (nom de la rencontre, Tour N), et le nom de qui
 *     joue EN GRAND en tête du combat, quand la scène a la place pour lui.
 * Un combat démarre → la couverture se joue à l'envers et le combat déjà
 * rangé dessous apparaît ; il se termine → la couverture se repose.
 *
 * Page NUE : l'app montée autour (App.tsx) ne rend ici NI en-tête NI veilleurs
 * globaux — un bandeau de message ou une popup de journal s'afficherait
 * devant les joueurs. Rien à naviguer, rien à taper.
 *
 * Le MD y lit SA rencontre comme la table : le détail arrive en vue « table »
 * (monstres rédigés, personnages entiers) — un nom masqué ne quitte jamais
 * le serveur. L'écran reste allumé tant qu'il est visible (useWakeLock), se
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
  type CSSProperties,
} from 'react';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router-dom';
import api from '../../api';
import { useAuth } from '../../auth';
import { useIsOnline } from '../../components/OfflineBanner';
import { claimSplash, presentCover, releaseSplash, reverseCover, setCoverNote } from '../../cover';
import { useSync } from '../../sync';
import { useSceneGlide } from './motion';
import TableSpine from './TableSpine';
import { AdversaryCard, HeroCard, useCombatantName, useSlotName } from './TableParts';
import { buildTableBoard, tableCamps, tableDensity } from './tableModel';
import { useTableFight } from './useTableFight';
import { useWakeLock } from './useWakeLock';

type Phase = 'loading' | 'cover' | 'fight' | 'forbidden' | 'error';

/** Portrait ou écran étroit : les colonnes s'empilent et la page défile — la
 * scène n'a plus de cadre à mesurer (le même seuil que index.css). */
const STACKED = '(max-width: 900px), (orientation: portrait)';
/** L'air que la scène garde autour d'elle quand elle accueille le nom de qui
 * joue : 24 px au-dessus de lui, 24 px sous le combat. */
const TURN_AIR = 48;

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
  useWakeLock(true);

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
  const { encounter, summary } = fight;

  // La couverture ne se lève que sur un combat RANGÉ dessous : la liste
  // décide de QUI est affiché, le détail (vue table) doit être en main.
  // L'écran ne montre jamais un bandeau sur un plateau vide — en attendant,
  // la couverture reste posée.
  const phase: Phase = access.isPending
    ? 'loading'
    : access.isError
      ? 'error'
      : !isGm
        ? 'forbidden'
        : encounter
          ? 'fight'
          : 'cover';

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
  const board = useMemo(() => (encounter ? buildTableBoard(encounter) : null), [encounter]);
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
  const turnRef = useRef<HTMLParagraphElement>(null);
  const turnKey = encounter ? `${encounter.id}:${encounter.turnIndex}:${encounter.round}` : null;

  // ---------- À qui le tour, en grand ----------
  // Le nom du combattant courant ouvre le combat ; la scène ne l'accueille
  // que si elle a la place — le combat doit tenir ENTIER, à la hauteur dont
  // il a besoin (aucune colonne ne défile), avec de l'air autour. Sinon le
  // nom sort du flux et le combat recentre, sans un mot. Décision prise sur
  // la mise en page, AVANT la peinture et avant le glissement de la scène
  // (`useSceneGlide` l'appelle en premier) : le nom se pose ou se retire, et
  // la scène glisse d'un bloc. En portrait, les colonnes s'empilent : toujours.
  const fitTurn = useCallback((): boolean => {
    const stage = stageRef.current;
    const cols = colsRef.current;
    const turn = turnRef.current;
    if (!stage || !cols || !turn) return false;
    const out =
      !window.matchMedia(STACKED).matches &&
      stage.clientHeight - boardHeight(cols) < turn.offsetHeight + TURN_AIR;
    const flipped = turn.hasAttribute('data-out') !== out;
    if (flipped) turn.toggleAttribute('data-out', out);
    return flipped;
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

  // Le combattant courant reste dans son camp et dans la colonne du tour,
  // même quand un combat dense fait défiler une colonne.
  useEffect(() => {
    if (!turnKey || !rootRef.current) return;
    const smooth = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    // Seule une colonne qui DÉBORDE défile, et elle seule — jamais la page :
    // en portrait (colonnes empilées, page défilante), un `scrollIntoView`
    // naïf remontait le bandeau de nuit hors du cadre.
    rootRef.current.querySelectorAll<HTMLElement>("[aria-current='true']").forEach((el) => {
      const list = el.closest<HTMLElement>('.table-list, .table-spine');
      const row = el.closest<HTMLElement>('li') ?? el;
      if (!list) return;
      if (neededHeight(list) <= list.clientHeight + 1) return;
      const delta = topOf(list, row) - (list.clientHeight - row.clientHeight) / 2;
      list.scrollTo({ top: list.scrollTop + delta, behavior: smooth ? 'smooth' : 'auto' });
    });
  }, [turnKey]);

  const current = board?.currentSlot ?? null;
  const next = board?.nextSlot ?? null;
  const nowName = current ? nameOf({ name: current.label, nameHidden: current.nameHidden }) : '';
  /** De quoi dimensionner le nom pour qu'il tienne sur UNE ligne : ses
   * caractères, le compte d'un groupe (« ×3 ») compris. */
  const nowChars = nowName.length + (current && current.count > 1 ? 3 : 0);
  const srSummary =
    current && encounter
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
    <div ref={rootRef} className="table-root" data-density={density}>
      <header className="table-band">
        <div className="table-band-in">
          <h1 className="table-band-name">{encounter?.name ?? summary?.name}</h1>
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
            {t('combat.tour', { round: encounter?.round ?? summary?.round ?? 0 })}
          </span>
        </div>
      </header>

      {/* La scène centre le combat dans le cadre : un combat court se tient au
          milieu de l'écran, il ne se blottit pas sous le bandeau. */}
      <div ref={stageRef} className="table-stage">
        <div className="table-scene">
          {/* À qui le tour, en grand — muet pour les lecteurs d'écran : le
              résumé du bandeau le dit déjà. */}
          {current && (
            <p
              ref={turnRef}
              className="table-turn"
              aria-hidden="true"
              style={{ '--turn-chars': nowChars } as CSSProperties}
            >
              <span className={current.defeated ? 'line-through' : ''}>{nowName}</span>
              {current.count > 1 && <span className="table-count">×{current.count}</span>}
            </p>
          )}
          <div ref={colsRef} className="table-cols" data-camps={camps}>
            {(camps === 'both' || camps === 'heroes') && (
              <section className="table-col" aria-labelledby="table-col-heroes">
                <h2 id="table-col-heroes" className="table-colhead">
                  {t('table.les.heros')}
                </h2>
                <ul className="table-list">
                  {board?.heroes.map((hero) => (
                    <li key={hero.key}>
                      <HeroCard hero={hero} />
                    </li>
                  ))}
                </ul>
              </section>
            )}

            <section className="table-col table-spine-col" aria-labelledby="table-col-order">
              <h2 id="table-col-order" className="table-colhead">
                {t('table.ordre.du.tour')}
              </h2>
              {board && encounter && <TableSpine items={board.spine} encounterKey={encounter.id} />}
            </section>

            {(camps === 'both' || camps === 'foes') && (
              <section className="table-col" aria-labelledby="table-col-foes">
                <h2 id="table-col-foes" className="table-colhead">
                  {t('table.les.adversaires')}
                </h2>
                <ul className="table-list">
                  {board?.adversaries.map((entry) => (
                    <li key={entry.key}>
                      <AdversaryCard entry={entry} />
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
