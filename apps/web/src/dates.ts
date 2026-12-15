/**
 * Les temps servis par l'API, lus une seule fois pour tout l'app.
 *
 * Horodatage SQLite → Date, pour tout temps brut servi par l'API.
 *
 * datetime('now') produit « 2026-05-21 15:30:00 » : forme à espace (rejetée
 * par le Date() de Safari) et UTC sans marqueur (sans le « Z », new Date()
 * lirait l'heure UTC comme une heure LOCALE et l'affichage décalerait du
 * fuseau du lecteur). Les dates seules « YYYY-MM-DD » (jours du carnet,
 * sessions du GM Assistant) sont parsées en LOCAL : le jour affiché reste
 * le jour écrit, quel que soit le fuseau du lecteur. Les ISO complets
 * (avec Z ou décalage) passent intacts.
 *
 * Ce module ne dépend de rien : `utils.ts` le ré-exporte pour l'interface, et
 * la logique pure — hors navigateur — l'importe directement.
 */
export function parseSqliteDate(value: string): Date {
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (dateOnly) return new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]));
  let normalized = value.includes(' ') ? value.replace(' ', 'T') : value;
  if (!/[Zz]$/.test(normalized) && !/[+-]\d{2}:?\d{2}$/.test(normalized)) normalized += 'Z';
  return new Date(normalized);
}
