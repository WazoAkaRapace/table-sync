import type { CharacterSummary, PartyRole } from '@table-sync/shared';
import { type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Glyph } from '../components/Glyph';

// ---------- Small pieces of the contents ----------

export function RoleBadge({ role }: { role: PartyRole }) {
  const { t } = useTranslation();
  return (
    <span
      className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ${
        role === 'gm' ? 'bg-blood-600 text-white' : 'bg-parchment-200 text-ink-700'
      }`}
    >
      {role === 'gm' ? t('role.md') : t('role.joueur')}
    </span>
  );
}

/** Classe + niveau, race — the identity line under a character name. */
export function charMeta(c: CharacterSummary): string {
  const parts: string[] = [];
  if (c.classes && c.classes.length > 1) {
    parts.push(c.classes.map((e) => `${e.classKey} ${e.level}`).join(' / '));
  } else if (c.characterClass) {
    parts.push(c.level ? `${c.characterClass} ${c.level}` : c.characterClass);
  }
  if (c.race) parts.push(c.race);
  return parts.join(' · ');
}

/** Round portrait; the blood ring marks your own seat (section I doors only). */
export function Portrait({
  c,
  own = false,
  size = 'md',
}: {
  c: CharacterSummary;
  own?: boolean;
  size?: 'md' | 'sm';
}) {
  const ring = own ? 'border-blood-300' : 'border-parchment-300';
  const box = size === 'sm' ? 'h-10 w-10' : 'h-14 w-14';
  const letter = size === 'sm' ? 'text-base' : 'text-xl';
  if (c.portraitUrl) {
    return (
      <img
        src={c.portraitUrl}
        alt=""
        className={`shrink-0 rounded-full border-2 object-cover ${ring} ${box}`}
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      className={`flex shrink-0 items-center justify-center rounded-full border-2 bg-parchment-100 font-display text-ink-500 ${ring} ${box} ${letter}`}
    >
      {c.name.charAt(0).toUpperCase()}
    </span>
  );
}

/** The dotted run between a table-of-contents label and its trailing value. */
/**
 * Un instrument du pupitre du MD — la section III cesse d'être une liste pour
 * le MD : un panneau de travail `.card` (comme la scène de combat — le monde
 * légitime la carte quand on y TRAVAILLE), quatre instruments séparés par des
 * filets internes, pas des boîtes. Le tuile entière est la porte ; la ligne de
 * valeur (`value`) s'aligne en pied d'instrument (mt-auto), portions vives en
 * sang portées par l'appelant.
 */
export function Instrument({
  to,
  glyph,
  name,
  value,
  className,
}: {
  to: string;
  glyph: ReactNode;
  name: string;
  value?: ReactNode;
  className?: string;
}) {
  return (
    <li className={className}>
      <Link
        to={to}
        className="group flex h-full flex-col gap-1.5 p-4 transition-colors hover:bg-parchment-100/70"
      >
        <span aria-hidden="true" className="text-2xl leading-none">
          {glyph}
        </span>
        <span className="font-display text-base font-semibold leading-tight text-ink-900 sm:text-lg">
          {name}
        </span>
        {value && <span className="mt-auto pt-1 text-xs leading-snug text-ink-400">{value}</span>}
      </Link>
    </li>
  );
}

/**
 * Section II rows: another member's characters. The MD can open any sheet
 * (quiet ink doors); a player sees them listed but locked — the API allows
 * member view, but by design only your own fiche is a door from this page.
 */
export function MemberCharacters({
  characters,
  isGM,
  partyId,
}: {
  characters: CharacterSummary[];
  isGM: boolean;
  partyId: string;
}) {
  const { t } = useTranslation();
  if (characters.length === 0) {
    return <p className="mt-1.5 text-xs italic text-ink-400">{t('party.sans.personnage')}</p>;
  }
  if (!isGM) {
    return (
      <ul className="mt-2 list-none space-y-1">
        {characters.map((c) => (
          <li key={c.id} className="flex items-center gap-3 py-0.5">
            <Portrait c={c} size="sm" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium text-ink-600">{c.name}</span>
              {charMeta(c) && (
                <span className="mt-0.5 block truncate text-xs text-ink-400">{charMeta(c)}</span>
              )}
            </span>
            <span
              aria-hidden="true"
              className="shrink-0 text-xs text-ink-300"
              title={t('party.seul.son.joueur.peut.ouvrir.cette')}
            >
              <Glyph name="lock" />
            </span>
          </li>
        ))}
      </ul>
    );
  }
  return (
    <ul className="mt-2 list-none">
      {characters.map((c) => (
        <li key={c.id}>
          <Link
            to={`/party/${partyId}/character/${c.id}`}
            className="group -mx-2 flex items-center gap-3 rounded-md px-2 py-1.5 transition-colors hover:bg-parchment-100/70"
            aria-label={t('party.ouvrir.la.fiche.de.c.name', { c_name: c.name })}
          >
            <Portrait c={c} size="sm" />
            <span className="min-w-0 flex-1">
              <span className="flex min-w-0 items-center gap-2">
                <span className="truncate text-sm font-medium text-ink-800">{c.name}</span>
                {c.hidden && (
                  <span
                    className="shrink-0 rounded-full bg-ink-100 px-2 py-0.5 text-[11px] font-medium text-ink-600"
                    title={t('party.invisible.des.autres.joueurs.le.md')}
                  >
                    {t('party.cache')}
                  </span>
                )}
              </span>
              {charMeta(c) && (
                <span className="mt-0.5 block truncate text-xs text-ink-400">{charMeta(c)}</span>
              )}
            </span>
            <span
              aria-hidden="true"
              className="shrink-0 text-sm text-ink-300 transition-colors group-hover:text-blood-500"
            >
              →
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
