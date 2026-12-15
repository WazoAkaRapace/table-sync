/**
 * Le formulaire « Nouvelle rencontre » de la page Combat — en chemin de
 * création inline (registre vierge) comme dans le Modal de la tête du registre.
 * Sorti de CombatPage.tsx (ratchet de modularité : la page ne regrandit pas).
 */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

export default function NewEncounterForm({
  onCreate,
  autoFocus = false,
}: {
  onCreate: (name: string) => void;
  autoFocus?: boolean;
}) {
  const { t } = useTranslation();
  const [name, setName] = useState('');
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onCreate(name);
        setName('');
      }}
      className="mt-4 space-y-3"
    >
      <div>
        <label className="label" htmlFor="new-encounter-name">
          {t('combat.nom.de.la.rencontre')}
        </label>
        <input
          id="new-encounter-name"
          autoFocus={autoFocus}
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={t('combat.ex.embuscade.gobeline')}
          className="input w-full"
        />
      </div>
      <button type="submit" className="btn-primary w-full" disabled={!name.trim()}>
        {t('combat.creer.la.rencontre')}
      </button>
    </form>
  );
}
