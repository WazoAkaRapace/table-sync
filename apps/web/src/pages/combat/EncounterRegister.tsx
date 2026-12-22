/**
 * LE REGISTRE DES RENCONTRES — the list state, ruled like Mes groupes.
 * Extrait de CombatPage.tsx à l'identique (ratchet R1 : la page ne
 * regrandit jamais) — le dialecte réglé (double règle, filets, ordinaux
 * romains, entrée courante déployée) vit ici, la page ne garde que le théâtre.
 */

import type { EncounterSummary } from '@table-sync/shared';
import { useTranslation } from 'react-i18next';
import { ConfirmButton, EmptyState, RegisterHead } from '../../components/ui';
import { Glyph } from '../../components/Glyph';
import { toRoman } from '../../utils';
import { endedMeta } from './EncounterOutcome';
import NewEncounterForm from './NewEncounterForm';
import { rosterLine } from '../CombatPage-lib';
import TableScreenLink from '../table/TableScreenLink';

export default function EncounterRegister({
  encounters,
  isGM,
  partyId,
  onOpen,
  onDelete,
  onCreate,
  onOpenModal,
}: {
  encounters: EncounterSummary[];
  isGM: boolean;
  partyId: number;
  onOpen: (id: number) => void;
  onDelete: (id: number) => void;
  onCreate: (name: string) => void;
  onOpenModal: () => void;
}) {
  const { t } = useTranslation();
  // Lifecycle hierarchy: the live fight(s) first as expanded entries, then
  // prepared encounters, finished ones compacted at the foot of the page.
  const live = encounters.filter((e) => e.status === 'active');
  const prepared = encounters.filter((e) => e.status === 'setup');
  const done = encounters.filter((e) => e.status === 'ended');
  const ordered = [...live, ...prepared, ...done];

  // Numérotation CHRONOLOGIQUE (issue #190) : la liste API est triée par
  // création DÉCROISSANTE — la n-ème rencontre créée porte le n, quel que
  // soit son état ou sa rangée à l'écran. Le dernier combat reste en haut
  // de page, simplement numéroté du plus GRAND chiffre.
  const chronoNumber = new Map<number, number>(
    encounters.map((e, j) => [e.id, encounters.length - j]),
  );

  // ---------- Virgin register ----------
  if (encounters.length === 0) {
    return (
      <div className="register-rise">
        <RegisterHead
          rise={false}
          title={t('combat.rencontres')}
          meta={t('combat.le.registre.des.combats.du.groupe')}
          metaClassName="mt-1.5 text-ink-500"
        />

        {isGM ? (
          <section className="mx-auto max-w-md py-8">
            <h2 className="section-title">{t('combat.ouvrir.la.premiere.rencontre')}</h2>
            <p className="mt-1 text-sm text-ink-400">{t('combat.chaque.combat.a.sa.page.nomme')}</p>
            <NewEncounterForm onCreate={onCreate} autoFocus />
            <div className="mt-3 text-center">
              <TableScreenLink partyId={partyId} />
            </div>
          </section>
        ) : (
          <EmptyState
            icon={<Glyph name="combat" />}
            title={t('combat.aucune.rencontre')}
            hint={t('combat.le.md.n.a.pas.encore.ouvert')}
          />
        )}

        <div aria-hidden="true" className="border-b border-parchment-200" />
      </div>
    );
  }

  // ---------- The register with entries ----------
  return (
    <div>
      <RegisterHead
        title={t('combat.rencontres')}
        meta={
          <>
            {t('combat.au.registre', { count: encounters.length })}
            {` — ${t('combat.registre.en.cours', { count: live.length })}`}
          </>
        }
      >
        {/* Creation lives in the head — a long register must never bury its
            only door under 30 filets; the live entry stays the first row. */}
        {isGM && (
          <div className="mt-3 flex items-center justify-center">
            <button type="button" className="btn-ghost min-h-11 text-ink-500" onClick={onOpenModal}>
              {t('combat.nouvelle.rencontre')}
            </button>
            <TableScreenLink partyId={partyId} />
          </div>
        )}
      </RegisterHead>

      <ol className="list-none">
        {ordered.map((enc, i) => {
          const isLive = enc.status === 'active';
          const isDone = enc.status === 'ended';
          const delay = `${Math.min(i + 1, 5) * 60}ms`;
          return (
            <li
              key={enc.id}
              className="register-rise border-b border-parchment-200"
              style={{ animationDelay: delay }}
            >
              <button
                type="button"
                onClick={() => onOpen(enc.id)}
                className={`-mx-3 block w-full rounded-lg px-3 text-left transition-colors hover:bg-parchment-100/70 ${
                  isLive ? 'py-6' : isDone ? 'py-3' : 'py-4'
                }`}
                aria-label={
                  isLive
                    ? t('combat.reprendre.la.rencontre.enc.name', { enc_name: enc.name })
                    : t('combat.ouvrir.la.rencontre.enc.name', { enc_name: enc.name })
                }
              >
                <span className="flex items-start gap-4">
                  <span
                    aria-hidden="true"
                    className={`w-10 shrink-0 text-right font-display ${
                      isLive
                        ? 'pt-1 text-2xl text-blood-500'
                        : isDone
                          ? 'pt-0.5 text-base text-ink-300'
                          : 'pt-0.5 text-lg text-ink-400'
                    }`}
                  >
                    {toRoman(chronoNumber.get(enc.id) ?? i + 1)}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-start justify-between gap-3">
                      <span
                        className={`truncate font-display leading-tight ${
                          isLive
                            ? 'text-2xl font-bold'
                            : isDone
                              ? 'text-base font-semibold'
                              : 'text-lg font-semibold'
                        }`}
                      >
                        {enc.name}
                      </span>
                      {isLive && (
                        <span className="shrink-0 rounded-full bg-blood-600 px-2.5 py-1 font-mono text-xs font-semibold text-white">
                          {t('combat.tour', { round: enc.round })}
                        </span>
                      )}
                    </span>
                    {isLive && (
                      <span className="mt-1.5 block text-sm text-ink-500">
                        <span
                          aria-hidden="true"
                          className="mr-1.5 inline-block h-2 w-2 shrink-0 rounded-full bg-blood-600"
                        />
                        {t('combat.registre.en.cours.ligne', { count: enc.combatantCount })}
                      </span>
                    )}
                    {!isLive && !isDone && (
                      <span className="mt-0.5 block text-sm text-ink-400">
                        <span
                          aria-hidden="true"
                          className="mr-1.5 inline-block h-2 w-2 shrink-0 rounded-full bg-parchment-300 ring-1 ring-ink-400"
                        />
                        {t('combat.registre.preparation.ligne', { count: enc.combatantCount })}
                      </span>
                    )}
                    {isDone && (
                      <span className="mt-0.5 block text-sm text-ink-400">
                        <span
                          aria-hidden="true"
                          className="mr-1.5 inline-block h-2 w-2 shrink-0 rounded-full bg-ink-500"
                        />
                        {endedMeta(enc, t)}
                      </span>
                    )}
                    {enc.roster.length > 0 && !isDone && (
                      <span
                        className={`block leading-relaxed text-ink-700 ${
                          isLive
                            ? 'mt-4 border-t border-parchment-200 pt-4'
                            : 'mt-1 truncate text-sm text-ink-500'
                        }`}
                      >
                        {rosterLine(enc.roster)}
                      </span>
                    )}
                  </span>
                </span>
              </button>
              {isGM && (
                <div className={`pl-14 ${isLive ? 'pb-5' : isDone ? 'pb-2' : 'pb-3'}`}>
                  <ConfirmButton
                    onConfirm={() => onDelete(enc.id)}
                    className="text-xs text-ink-400 hover:text-red-700 inline-flex items-center min-h-11 px-1"
                    armedClassName="font-semibold text-red-700"
                    title={t('combat.supprimer.la.rencontre')}
                    ariaLabel={t('combat.supprimer.la.rencontre.enc.name', { enc_name: enc.name })}
                    confirmChildren={t('combat.confirmer')}
                  >
                    {t('combat.supprimer')}
                  </ConfirmButton>
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
