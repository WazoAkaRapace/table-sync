// Le rail de l'initiative — tout le champ, toujours visible. Extrait de
// CombatPage.tsx à l'identique (ratchet R1 : la page ne regrandit jamais).

import type { Combatant, EncounterStatus } from '@table-sync/shared';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import {
  cardColorDisplay,
  conditionsTitle,
  feelingDot,
  feelingPhraseKey,
  hpVisible,
  numberedCombatantLabels,
} from '../../combatDisplay';
import { Glyph } from '../../components/Glyph';
import { HpBar } from '../../components/ui';

// ---------- The initiative rail ----------

export default function InitiativeRail({
  combatants,
  turnIndex,
  status,
  isGM,
  focusId,
  onFocus,
  targetMode,
  onApplyDamage,
}: {
  combatants: Combatant[];
  turnIndex: number;
  status: EncounterStatus;
  isGM: boolean;
  focusId: number | null;
  onFocus: (id: number | null) => void;
  targetMode: boolean;
  onApplyDamage: (id: number) => void;
}) {
  const { t } = useTranslation();
  // Number group members ("Gobelin 1", "Gobelin 2"…) in sorted order.
  const labels = useMemo(() => numberedCombatantLabels(combatants), [combatants]);

  const currentRef = status === 'active' ? combatants[turnIndex] : undefined;
  const isCurrentDetent = (c: Combatant) =>
    !!currentRef &&
    (currentRef.groupId !== null ? c.groupId === currentRef.groupId : c.id === currentRef.id);

  return (
    <nav aria-label={t('combat.ordre.d.initiative')}>
      <h2 className="section-title mb-2 hidden text-base lg:block">{t('combat.initiative')}</h2>
      <ol className="list-none flex gap-1.5 overflow-x-auto pb-1 lg:flex-col lg:gap-1 lg:overflow-visible lg:pb-0">
        {combatants.map((c, idx) => {
          const label = labels[idx];
          const isCurrent = isCurrentDetent(c);
          const isFocused = focusId === c.id;
          const hp = hpVisible(c);
          const phraseKey = feelingPhraseKey(c);
          const phrase = phraseKey !== null ? t(phraseKey) : null;
          const ariaParts = [
            label,
            c.initiative === null
              ? t('combat.initiative.non.lancee')
              : t('combat.initiative.n', { n: c.initiative }),
          ];
          if (hp) ariaParts.push(`${c.hitPoints}/${c.maxHitPoints} ${t('combat.pv')}`);
          if (phrase) ariaParts.push(phrase.toLowerCase());
          if (c.conditions.length > 0)
            ariaParts.push(t('combat.compteurs.condition', { count: c.conditions.length }));
          if (c.defeated) ariaParts.push(t('combat.vaincu'));
          if (isCurrent) ariaParts.push(t('combat.tour.en.cours'));
          return (
            <li key={c.id} className="shrink-0 lg:w-full">
              <button
                type="button"
                onClick={() => (targetMode ? onApplyDamage(c.id) : onFocus(c.id))}
                aria-current={isCurrent ? 'true' : undefined}
                aria-label={ariaParts.join(', ')}
                className={`relative flex min-h-[52px] w-auto min-w-24 max-w-44 flex-col justify-center gap-1 rounded-lg border px-2 py-1.5 text-left transition-colors lg:w-full lg:max-w-full ${
                  isCurrent
                    ? 'border-blood-500 bg-blood-600 text-white shadow-sm'
                    : isFocused
                      ? 'border-ink-500 bg-parchment-100'
                      : 'border-parchment-200 bg-parchment-50/80 hover:border-parchment-300 hover:bg-parchment-100'
                } ${c.defeated ? 'opacity-55' : ''} ${targetMode ? 'combat-target' : ''}`}
              >
                <span className="flex min-w-0 flex-1 items-center gap-1.5">
                  <span
                    className={`w-5 shrink-0 text-center font-mono text-sm font-bold ${
                      isCurrent ? '' : c.initiative === null ? 'text-ink-300' : 'text-ink-500'
                    }`}
                  >
                    {c.initiative ?? '—'}
                  </span>
                  {c.cardColor && (
                    <span
                      aria-hidden="true"
                      className="h-2 w-2 shrink-0 rounded-full ring-2 ring-white/85"
                      style={{ backgroundColor: cardColorDisplay(c.cardColor) }}
                    />
                  )}
                  <span
                    className={`truncate text-xs font-medium lg:text-sm ${
                      c.defeated ? 'line-through' : ''
                    }`}
                  >
                    {label}
                  </span>
                  {isGM && c.nameHidden && (
                    <span
                      aria-hidden="true"
                      className="shrink-0 text-xs"
                      title={t('combat.nom.masque.aide')}
                    >
                      <Glyph name="hide" />
                    </span>
                  )}
                  {c.conditions.length > 0 && (
                    <span
                      className={`shrink-0 rounded-full px-1.5 text-[10px] font-semibold ${
                        isCurrent ? 'bg-parchment-50/25' : 'bg-orange-100 text-orange-700'
                      }`}
                      title={conditionsTitle(c.conditions, t)}
                    >
                      {c.conditions.length}
                    </span>
                  )}
                  {phrase && (
                    <span
                      aria-hidden="true"
                      className={`h-1.5 w-1.5 shrink-0 rounded-full ring-1 ring-white/85 ${feelingDot(c)}`}
                      title={t('combat.etat.apparent.phrase', { phrase: phrase })}
                    />
                  )}
                  {c.defeated && (
                    <span aria-hidden="true" className="shrink-0 text-xs">
                      <Glyph name="death" />
                    </span>
                  )}
                  {!c.defeated &&
                    c.type === 'player' &&
                    // Vie réelle si visible (MD / propre combatant), sinon
                    // l'indicateur dérivé du serveur — jamais (null ?? 0),
                    // qui affichait « à terre » pour toute vue rédigée (#168).
                    (c.hitPoints !== null ? (c.hitPoints ?? 0) <= 0 : c.dying === true) && (
                      <span
                        aria-hidden="true"
                        className="shrink-0 text-xs"
                        title={t('combat.mourant')}
                      >
                        <Glyph name="water" className={isCurrent ? '' : 'text-blood-500'} />
                      </span>
                    )}
                </span>
                {hp && (
                  <HpBar
                    current={c.hitPoints ?? 0}
                    max={c.maxHitPoints ?? 1}
                    size="xs"
                    trackClassName={isCurrent ? 'bg-blood-800/40' : 'bg-parchment-200'}
                  />
                )}
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
