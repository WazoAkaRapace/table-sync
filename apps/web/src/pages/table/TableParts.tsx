/**
 * Les cartes des deux camps de l'écran de table — les héros à gauche, les
 * adversaires à droite. Lecture seule, à voix de table : nom en display,
 * initiative en mono, la vie telle que la table la lit (chiffres pour les
 * personnages, état apparent pour les monstres), les conditions en pastilles
 * avec leur durée. Le combattant courant porte l'unique sang de l'écran.
 */

import type { Combatant, CombatantCondition } from '@table-sync/shared';
import { useCallback, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { cardColorDisplay, feelingDot, feelingPhraseKey, hpVisible } from '../../combatDisplay';
import { HpBar } from '../../components/ui';
import { conditionLabel } from '../../i18n/labels';
import { useFitLine } from './fitLine';
import type { AdversaryCampEntry, HeroCampEntry } from './tableModel';

/** Une pastille par condition, avec le temps qu'il lui reste à la table. */
function ConditionChips({ conditions }: { conditions: CombatantCondition[] }) {
  const { t } = useTranslation();
  if (conditions.length === 0) return null;
  return (
    <div className="table-chips">
      {conditions.map((cond) => (
        <span
          key={cond.name}
          className="table-chip"
          title={
            cond.duration == null
              ? t('combat.jusqu.a.dissipation')
              : t('combat.tours.restants', { duration: cond.duration })
          }
        >
          {/* La valeur stockée est française : l'écran la dit dans sa langue. */}
          {conditionLabel(cond.name)}
          {cond.duration != null && (
            <span className="text-ink-500">
              {' '}
              · {t('table.cond.duree', { count: cond.duration })}
            </span>
          )}
        </span>
      ))}
    </div>
  );
}

/** L'état apparent d'un monstre : une formule de table, jamais un pourcentage. */
function ApparentHealth({ c }: { c: Combatant }) {
  const { t } = useTranslation();
  const phraseKey = feelingPhraseKey(c);
  if (phraseKey === null) return null;
  const phrase = t(phraseKey);
  return (
    <p className="table-feel">
      <span
        aria-hidden="true"
        className={`table-feel-dot ${feelingDot(c)}`}
        title={t('combat.etat.apparent.phrase', { phrase })}
      />
      {phrase}
    </p>
  );
}

/**
 * Le nom que la table lit. Un nom masqué arrive du serveur comme une
 * constante française : l'écran le dit dans sa langue à lui.
 */
export function useCombatantName(): (c: { name: string; nameHidden: boolean }) => string {
  const { t } = useTranslation();
  return useCallback(
    (c: { name: string; nameHidden: boolean }) =>
      c.nameHidden ? t('table.creature.inconnue') : c.name,
    [t],
  );
}

/**
 * Le nom d'un créneau de l'ordre du tour, comme il se DIT : le nom que la
 * table lit, puis l'effectif d'un groupe. À l'écrit, il se lit « ×2 » dans un
 * bloc muet ; à l'oreille, deux créatures masquées à la même initiative ne se
 * distinguent d'une seule que par lui.
 */
export function useSlotName(): (slot: {
  label: string;
  nameHidden: boolean;
  count: number;
}) => string {
  const { t } = useTranslation();
  const nameOf = useCombatantName();
  return useCallback(
    (slot: { label: string; nameHidden: boolean; count: number }) => {
      const name = nameOf({ name: slot.label, nameHidden: slot.nameHidden });
      return slot.count > 1 ? `${name}, ${t('table.groupe.de', { n: slot.count })}` : name;
    },
    [nameOf, t],
  );
}

/**
 * Le repère d'une ligne, un seul dialecte pour l'écran : un trait puis le mot
 * en capitales espacées — « En jeu » (sang) sur le combattant courant, dans
 * son camp ; « Ensuite » (encre) sur celui qui jouera après lui — SA carte
 * dans son camp (il prépare son tour), son créneau dans la colonne du tour.
 */
export function RowMark({
  kind,
  className,
  out = false,
}: {
  kind: 'now' | 'next';
  className?: string;
  /** Le combat se fige : le repère s'éteint en fondant, au lieu de sauter —
   *  et il se tait pour les lecteurs d'écran : rien n'est plus « en jeu ». */
  out?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <span
      className={`table-rowmark table-rowmark--${kind} ${out ? 'table-rowmark--out' : ''} ${
        className ?? ''
      }`}
      aria-hidden={out || undefined}
    >
      {t(kind === 'now' ? 'table.en.jeu' : 'table.ensuite')}
    </span>
  );
}

/**
 * Un nom sur UNE ligne (`fitLine.ts`) : la boîte qui coupe, le texte qui
 * rétrécit puis défile quand il dépasse. `tier` change quand la taille
 * héritée de la ligne change (un créneau qui devient la pilule du tour).
 */
export function OneLine({
  text,
  tier,
  className,
}: {
  text: string;
  tier?: string | boolean;
  className?: string;
}) {
  const line = useRef<HTMLSpanElement>(null);
  useFitLine(line, text, tier);
  return (
    <span ref={line} className="table-marquee">
      <span className={`table-marquee-run ${className ?? ''}`}>{text}</span>
    </span>
  );
}

export function HeroCard({ hero, frozen = false }: { hero: HeroCampEntry; frozen?: boolean }) {
  const { t } = useTranslation();
  const c = hero.combatant;
  const hp = hpVisible(c);
  // Figé, le combat n'a plus de courant ni de suivant : le sang se retire de
  // la carte (ses teintes fondent, 450 ms) et le repère s'éteint.
  const now = hero.isCurrent && !frozen;
  const next = hero.isNext && !frozen;
  return (
    <article
      className={`table-card ${now ? 'table-card--now' : ''} ${next ? 'table-card--next' : ''} ${
        c.defeated ? 'opacity-55' : ''
      }`}
      aria-current={now ? 'true' : undefined}
    >
      {hero.isCurrent && <RowMark kind="now" out={frozen} />}
      {hero.isNext && <RowMark kind="next" out={frozen} />}
      <div className="table-card-top">
        <h3 className="table-name">
          <OneLine text={hero.label} className={c.defeated ? 'text-ink-400 line-through' : ''} />
        </h3>
        <span className="table-init">{c.initiative ?? '—'}</span>
      </div>
      {hp && (
        <div className="table-hp">
          <HpBar
            current={c.hitPoints ?? 0}
            max={c.maxHitPoints ?? 1}
            size="md"
            className="flex-1"
          />
          <span className="table-num" aria-hidden="true">
            {c.hitPoints}/{c.maxHitPoints}
          </span>
        </div>
      )}
      {hero.dying && (
        <div className="table-chips">
          <span className="table-chip--dying">{t('combat.mourant')}</span>
        </div>
      )}
      <ConditionChips conditions={c.conditions} />
    </article>
  );
}

export function AdversaryCard({
  entry,
  frozen = false,
}: {
  entry: AdversaryCampEntry;
  frozen?: boolean;
}) {
  const { t } = useTranslation();
  const nameOf = useCombatantName();
  const mark = entry.cardColor ? cardColorDisplay(entry.cardColor) : null;
  const single = entry.members.length === 1 ? entry.members[0].combatant : null;
  const alive = entry.members.filter((m) => !m.combatant.defeated).length;
  const now = entry.isCurrent && !frozen;
  const next = entry.isNext && !frozen;
  return (
    <article
      className={`table-card ${now ? 'table-card--now' : ''} ${next ? 'table-card--next' : ''}`}
      aria-current={now ? 'true' : undefined}
    >
      {entry.isCurrent && <RowMark kind="now" out={frozen} />}
      {entry.isNext && <RowMark kind="next" out={frozen} />}
      <div className="table-card-top">
        {/* Nom, pastille et compte ne font QU'UNE ligne : la pastille ouvre, le
            compte « ×2 » reste en bout (toujours lisible), le nom rétrécit
            puis défile entre les deux (fitLine.ts). */}
        <h3 className="table-name">
          {mark && (
            <span aria-hidden="true" className="table-mark" style={{ backgroundColor: mark }} />
          )}
          <OneLine
            text={nameOf(entry)}
            className={entry.defeated ? 'text-ink-400 line-through' : ''}
          />
          {entry.isGroup && alive > 1 && <span className="table-count">×{alive}</span>}
        </h3>
        <span className="table-init">{entry.initiative ?? '—'}</span>
      </div>
      {single ? (
        <>
          <ApparentHealth c={single} />
          <ConditionChips conditions={single.conditions} />
        </>
      ) : (
        <ul className="list-none">
          {entry.members.map((m) => {
            const dead = m.combatant.defeated;
            return (
              <li key={m.combatant.id} className="py-1">
                <div className="flex items-baseline justify-between gap-3">
                  {/* Un groupe masqué ne répète pas « Créature inconnue » sur
                      chaque ligne : la carte le dit déjà, le membre n'est qu'un
                      numéro (celui du traqueur du MD) — « 2 » se distingue
                      par son état. */}
                  <span className={`table-member font-semibold ${dead ? 'text-ink-400' : ''}`}>
                    {entry.nameHidden ? (
                      <>
                        <span className={`table-member-num ${dead ? 'line-through' : ''}`}>
                          {m.rank}
                        </span>
                        {dead && ` · ${t('combat.vaincu')}`}
                      </>
                    ) : (
                      <span className={dead ? 'line-through' : ''}>{m.label}</span>
                    )}
                  </span>
                  {!dead && <ApparentHealth c={m.combatant} />}
                </div>
                <ConditionChips conditions={m.combatant.conditions} />
              </li>
            );
          })}
        </ul>
      )}
    </article>
  );
}
