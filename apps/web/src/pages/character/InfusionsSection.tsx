/**
 * Imprégnations d'artificier — sous-section du catalogue de classe.
 *
 * Deux limites, comme la table de la classe : les imprégnations CONNUES
 * (lignes de trait du catalogue, choisies ici) et, pour chacune, l'OBJET
 * imprégné. Une imprégnation à cible porte sur un objet de l'inventaire :
 * imprégner retire une unité d'une ligne de la fiche pour poser sa version
 * « +1 » au même emplacement (l'API garde les limites) ; retirer la rend — où
 * que l'objet soit porté (RAW : sans action, à tout moment). Une imprégnation
 * SANS cible d'inventaire (Réplique d'objet magique, Serviteur homoncule,
 * Bottes du sentier sinueux) crée son objet : le joueur le nomme, il compte
 * dans le même plafond, et chaque exemplaire appris a le sien — apprendre une
 * seconde fois Réplique demande donc une place d'imprégnation CONNUE (règle).
 * Au plafond, connues comme objets, le bouton désactivé dit sa raison EN CLAIR
 * (« Plafond » sur lui, le remède dans le bandeau) : jamais seulement en
 * info-bulle, que le doigt ne lit pas (#400). Un seul mot pour deux plafonds :
 * le bandeau dit le remède de chacun — et seulement de celui qui bloque.
 *
 * « Oublier » met fin à une imprégnation CONNUE, depuis sa ligne secondaire :
 * sa place se libère, et son objet s'en va avec elle. L'API en décide — c'est
 * la suppression de la ligne de trait, même chemin que le × de la grille — ;
 * la section ne fait que la demander, puis se relire.
 */
import {
  type Character,
  type CharacterFeature,
  classLevelOf,
  renderFeatureTemplate,
} from '@table-sync/shared';
import {
  type ArtificerCreatedObject,
  type ArtificerInfusedObject,
  type ArtificerInfusion,
  type ArtificerInfusionState,
  ARTIFICER_INFUSIONS,
  artificerInfusedItems,
  artificerInfusionsKnown,
  isArtificerInfusionId,
} from '@table-sync/shared/artificerInfusions';
import { type ReactNode, useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import api from '../../api';
import { Glyph } from '../../components/Glyph';
import { ConfirmButton, ErrorMsg } from '../../components/ui';
import { appLang } from '../../i18n';
import { useResyncOnReconnect, useSyncEvent } from '../../sync';
import { defDesc, defName } from '../CharacterFeaturesTab-lib';
import { AddedTag, LockBadge, PickButton, PicksRow, PicksSection } from './CatalogPicks';
import { CreatedObjectModal, ImbueModal } from './InfusionModals';

const objectName = (o: ArtificerInfusedObject): string =>
  appLang() === 'en' ? o.name : (o.nameFr ?? o.name);

export function InfusionsSection({
  character,
  charId,
  features,
  onAdd,
  onForget,
  onError,
}: {
  character: Character;
  charId: number;
  /** Toute liste de traits recharge les objets imprégnés (retrait d'une
   *  imprégnation connue depuis la grille, remise à niveau…). */
  features: CharacterFeature[];
  onAdd: (inf: ArtificerInfusion) => Promise<void>;
  /** Oublier une imprégnation connue : supprime SA ligne de trait (l'onglet
   *  recharge la liste) — l'objet qu'elle imprégnait suit, côté serveur. */
  onForget: (featureId: number) => Promise<void>;
  onError: (msg: string) => void;
}) {
  const { t } = useTranslation();
  const level = classLevelOf(character, 'Artificier');
  const knownMax = artificerInfusionsKnown(level);
  const infusedMax = artificerInfusedItems(level);
  const [state, setState] = useState<ArtificerInfusionState | null>(null);
  // Une lecture en échec n'est pas un résultat vide : l'état lu reste affiché
  // (jamais remplacé par « 0 objet ») et la reprise est proposée sur place.
  const [loadFailed, setLoadFailed] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [addingId, setAddingId] = useState<string | null>(null);
  const [imbuing, setImbuing] = useState<ArtificerInfusion | null>(null);
  const [naming, setNaming] = useState<ArtificerInfusion | null>(null);
  // L'exemplaire en cours d'oubli : son bouton cède la place aux points de
  // suspension, un second clic ne peut pas repartir sur une ligne déjà partie.
  const [forgetting, setForgetting] = useState<number | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await api.get(`/api/characters/${charId}/infusions`);
      setState(res.data);
      setLoadFailed(false);
    } catch {
      // L'état lu reste tel quel : la reprise est proposée, et l'état se relit
      // au prochain rafraîchissement (événement, reconnexion).
      setLoadFailed(true);
    }
  }, [charId]);

  useEffect(() => {
    void load();
  }, [load, features]);
  useResyncOnReconnect(() => void load());

  // L'objet prêté vit sur une AUTRE fiche : toute écriture d'inventaire du
  // groupe peut avoir déplacé ou rendu un objet imprégné. Les événements de
  // fiche d'un AUTRE personnage suivent le même chemin ; ceux de la fiche
  // passent par la liste de traits du parent (effet sur `features`).
  const partyId = character.partyId ? Number(character.partyId) : undefined;
  useSyncEvent(
    (event) => {
      if (event.partyId !== partyId) return;
      // Un porteur supprimé (party:change action stats) : son objet imprégné
      // redevient orphelin, la lecture le balaye et libère la place.
      const holderGone =
        event.type === 'party:change' && event.action === 'stats' && !!event.characterId;
      const ownSheet = event.type === 'character:change' && event.characterId === charId;
      if (
        holderGone ||
        (!ownSheet && (event.type === 'inventory:change' || event.type === 'character:change'))
      ) {
        void load();
      }
    },
    [partyId, charId],
  );

  const knownIds = features.map((f) => f.catalogId).filter(isArtificerInfusionId);
  const objects = state?.objects ?? [];
  const created = state?.created ?? [];
  // Places prises : les objets imprégnés encore portés, et les objets créés
  // par une imprégnation sans cible (un par exemplaire posé).
  const held = objects.filter((o) => o.holders.length > 0).length + created.length;
  const objectsFull = held >= infusedMax;

  const addRow = async (inf: ArtificerInfusion) => {
    setAddingId(inf.id);
    try {
      await onAdd(inf);
    } finally {
      setAddingId(null);
    }
  };

  const errorOf = (err: unknown, fallback: string): string =>
    (err as { response?: { data?: { error?: string } } })?.response?.data?.error ?? fallback;

  const release = async (obj: ArtificerInfusedObject) => {
    try {
      await api.post(`/api/characters/${charId}/infusions/release`, { itemId: obj.itemId });
      await load();
    } catch (err: unknown) {
      onError(errorOf(err, t('traits.impregnations.erreur')));
    }
  };

  const releaseCreated = async (line: ArtificerCreatedObject) => {
    try {
      await api.post(`/api/characters/${charId}/infusions/release`, { featureId: line.featureId });
      await load();
    } catch (err: unknown) {
      onError(errorOf(err, t('traits.impregnations.erreur')));
    }
  };

  // Oublier un exemplaire connu : la ligne part (avec son objet, côté serveur)
  // et la liste des traits du parent se recharge ; l'état des objets suit.
  const forget = async (feature: CharacterFeature) => {
    setForgetting(feature.id);
    try {
      await onForget(feature.id);
      await load();
    } finally {
      setForgetting(null);
    }
  };

  const placedOf = (inf: ArtificerInfusion): ArtificerInfusedObject[] =>
    objects.filter((o) => o.infusionId === inf.id);
  const createdOf = (inf: ArtificerInfusion): ArtificerCreatedObject[] =>
    created.filter((c) => c.infusionId === inf.id);
  const knownCountOf = (inf: ArtificerInfusion): number =>
    knownIds.filter((id) => id === inf.id).length;
  // Ce qu'une imprégnation CONNUE a encore à poser : sa cible sans objet, ou
  // un exemplaire sans objet créé.
  const unplacedOf = (inf: ArtificerInfusion): number =>
    inf.target
      ? placedOf(inf).length > 0
        ? 0
        : knownCountOf(inf)
      : knownCountOf(inf) - createdOf(inf).length;

  const actionOf = (inf: ArtificerInfusion, knownCount: number): ReactNode => {
    const placed = placedOf(inf)[0];
    // Sans cible d'inventaire : chaque exemplaire appris crée son objet, l'un
    // après l'autre — il en reste à poser tant que tous ne sont pas nommés.
    const unplaced = knownCount - createdOf(inf).length;
    return (
      <>
        {/* Marque « ajouté » : seulement quand plus aucune action ne reste
            (poser, retirer) — sinon l'action dit déjà que l’imprégnation est
            connue, et le nom garde sa place sur mobile. */}
        {knownCount > 0 && !inf.target && unplaced === 0 && <AddedTag />}
        {placed && (
          <button
            type="button"
            onClick={() => void release(placed)}
            className="text-xs px-3 min-h-[44px] rounded-lg shrink-0 bg-parchment-200 text-ink-700 hover:bg-parchment-300 transition-colors"
            title={t('traits.impregnations.retirer.name', { item: objectName(placed) })}
            aria-label={t('traits.impregnations.retirer.name', { item: objectName(placed) })}
          >
            {t('traits.impregnations.retirer')}
          </button>
        )}
        {inf.target && knownCount > 0 && !placed && (
          <InfuseButton
            full={objectsFull}
            label={t('traits.impregnations.poser.name', { name: defName(inf) })}
            onClick={() => setImbuing(inf)}
          />
        )}
        {!inf.target && unplaced > 0 && (
          <InfuseButton
            full={objectsFull}
            // Le nom accessible commence par le verbe VU sur le bouton (« Imprégner… ») :
            // il ne disait que « Nommer l'objet créé », un autre nom que celui qu'on lit.
            label={`${t('traits.impregnations.poser')} — ${t('traits.impregnations.creer.name', { name: defName(inf) })}`}
            onClick={() => setNaming(inf)}
          />
        )}
        {(inf.repeatable || knownCount === 0) && (
          <PickButton
            locked={(inf.prereqLevel ?? 0) > level}
            lockTitle={t('traits.impregnations.raison.niveau', { level: inf.prereqLevel })}
            lockedAriaLabel={t('traits.impregnations.raison.full', {
              name: defName(inf),
              raison: t('traits.impregnations.raison.niveau', { level: inf.prereqLevel }),
            })}
            atCap={knownIds.length >= knownMax}
            capTitle={t('traits.impregnations.plafond')}
            busy={addingId === inf.id}
            onAdd={() => void addRow(inf)}
            addTitle={t('traits.impregnations.ajouter')}
            addAriaLabel={t('traits.impregnations.ajouter.name', { name: defName(inf) })}
          />
        )}
      </>
    );
  };

  // Les deux plafonds, chacun son remède — et le bandeau ne parle que de celui
  // qui bloque VRAIMENT : au plafond d'objets sans rien à poser, rien à dire.
  const knownFull = knownIds.length >= knownMax;
  const placeBlocked = objectsFull && ARTIFICER_INFUSIONS.some((inf) => unplacedOf(inf) > 0);
  const capNotices =
    knownFull || placeBlocked ? (
      <>
        {knownFull && <span className="block">{t('traits.impregnations.plafond.court')}</span>}
        {placeBlocked && (
          <span className={`block ${knownFull ? 'mt-0.5' : ''}`}>
            {t('traits.impregnations.plafond.objets.court')}
          </span>
        )}
      </>
    ) : undefined;

  return (
    <PicksSection
      title={t('traits.impregnations.titre')}
      counters={
        <>
          <span data-tuto="impregnations-compteur">
            {t('traits.impregnations.compteur', { known: knownIds.length, max: knownMax })}
          </span>
          <span data-tuto="impregnations-objets">
            {t('traits.impregnations.objets', { count: held, max: infusedMax })}
          </span>
        </>
      }
      notice={capNotices}
    >
      {loadFailed && (
        <div className="p-3">
          <ErrorMsg
            message={t('traits.impregnations.erreur.chargement')}
            onRetry={() => void load()}
          />
        </div>
      )}
      {[...ARTIFICER_INFUSIONS]
        .sort((a, b) => a.name.localeCompare(b.name, 'fr'))
        .map((inf) => {
          const knownCount = knownCountOf(inf);
          const levelLocked = (inf.prereqLevel ?? 0) > level;
          const reason = t('traits.impregnations.raison.niveau', { level: inf.prereqLevel });
          const placed = placedOf(inf)[0];
          const lines = createdOf(inf);
          // Plusieurs exemplaires d'une répétable : « Oublier » prend d'abord
          // un exemplaire SANS objet créé — un nom posé ne se perd pas par accident.
          const copies = features.filter((f) => f.catalogId === inf.id);
          const forgotten =
            copies.find((f) => !lines.some((l) => l.featureId === f.id)) ?? copies[0];
          return (
            <PicksRow
              key={inf.id}
              name={defName(inf)}
              expanded={expandedId === inf.id}
              onToggle={() => setExpandedId(expandedId === inf.id ? null : inf.id)}
              badges={
                <>
                  {levelLocked && <LockBadge title={reason}>{reason}</LockBadge>}
                  {inf.repeatable && knownCount > 1 && (
                    <span className="text-[10px] text-ink-500 shrink-0 tabular-nums">
                      ×{knownCount}
                    </span>
                  )}
                </>
              }
              action={actionOf(inf, knownCount)}
              subline={
                placed || lines.length > 0 || (forgotten && state !== null) ? (
                  // À gauche ce que l'imprégnation a posé ; à droite, quand elle
                  // est connue, sa fin. La gauche PREND le reste de la ligne
                  // (`flex-1`) : un nom d'objet plus long que la rangée se coupe
                  // d'une ellipse au lieu de déborder du cadre — et « Oublier »
                  // garde sa ligne. C'est aussi un CONTENEUR : la marque de
                  // l'objet lit la largeur réelle pour se replier (voir PlacedTag).
                  <span className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                    <span className="@container flex flex-1 flex-wrap items-center gap-x-3 min-w-0">
                      {placed ? (
                        <PlacedTag object={placed} ownCharacterId={charId} />
                      ) : (
                        // Un objet créé par exemplaire posé : son nom et son retrait.
                        lines.map((line) => (
                          <CreatedTag
                            key={line.featureId}
                            line={line}
                            onRelease={() => void releaseCreated(line)}
                          />
                        ))
                      )}
                    </span>
                    {/* L'oubli attend une lecture fiable des objets : un état
                        inconnu (première lecture en échec) n'est pas un
                        exemplaire libre. La confirmation suit l'exemplaire —
                        un candidat qui change reprend à zéro. */}
                    {forgotten &&
                      state !== null &&
                      (forgetting === forgotten.id ? (
                        // Même hauteur que le bouton qu'il remplace : les points de
                        // suspension n'avaient qu'une ligne de texte, la rangée
                        // sautait de 28 px le temps de l'oubli.
                        <span className="text-xs text-ink-400 shrink-0 min-h-[44px] inline-flex items-center">
                          …
                        </span>
                      ) : (
                        <ForgetButton
                          key={forgotten.id}
                          infusion={inf}
                          reverted={placed ? objectName(placed) : undefined}
                          vanished={
                            placed
                              ? undefined
                              : lines.find((l) => l.featureId === forgotten.id)?.object
                          }
                          onForget={() => void forget(forgotten)}
                        />
                      ))}
                  </span>
                ) : undefined
              }
              detail={renderFeatureTemplate(defDesc(inf), character)}
            />
          );
        })}
      {imbuing && (
        <ImbueModal
          charId={charId}
          infusion={imbuing}
          onClose={() => setImbuing(null)}
          onError={onError}
          onDone={() => {
            setImbuing(null);
            void load();
          }}
        />
      )}
      {naming && (
        <CreatedObjectModal
          charId={charId}
          infusion={naming}
          onClose={() => setNaming(null)}
          onError={onError}
          onDone={() => {
            setNaming(null);
            void load();
          }}
        />
      )}
    </PicksSection>
  );
}

/**
 * « Oublier » : la fin d'une imprégnation CONNUE — sa place se libère, et son
 * objet s'en va avec elle. Ce que l'oubli emporte se dit en info-bulle :
 * `reverted` = l'objet d'inventaire qui redevient ordinaire, `vanished` = l'objet
 * créé qui disparaît. Confirmation en deux temps, comme la suppression d'un trait.
 */
function ForgetButton({
  infusion,
  reverted,
  vanished,
  onForget,
}: {
  infusion: ArtificerInfusion;
  reverted?: string;
  vanished?: string;
  onForget: () => void;
}) {
  const { t } = useTranslation();
  const title = [
    t('traits.impregnations.oublier.aide'),
    reverted ? t('traits.impregnations.oublier.rend', { object: reverted }) : null,
    vanished ? t('traits.impregnations.oublier.cree', { object: vanished }) : null,
  ]
    .filter(Boolean)
    .join(' ');
  return (
    <ConfirmButton
      onConfirm={onForget}
      className="text-xs px-2 min-h-[44px] rounded-lg shrink-0 text-ink-500 hover:text-blood-600 hover:bg-parchment-200 transition-colors"
      armedClassName="bg-red-600 hover:brightness-90 text-white! px-2.5 py-1 font-semibold"
      title={title}
      ariaLabel={t('traits.impregnations.oublier.name', { name: defName(infusion) })}
      confirmChildren={t('traits.impregnations.oublier.confirme')}
    >
      {t('traits.impregnations.oublier')}
    </ConfirmButton>
  );
}

/** « Imprégner… » : grisé au plafond d'objets imprégnés — la raison se LIT sur
 *  le bouton (« Plafond »), le détail dans l'info-bulle et le nom accessible
 *  (une info-bulle ne se lit pas au doigt, #400). */
function InfuseButton({
  full,
  label,
  onClick,
}: {
  full: boolean;
  label: string;
  onClick: () => void;
}) {
  const { t } = useTranslation();
  const text = full ? t('traits.impregnations.plafond.objets') : label;
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={full}
      // Au plafond : un bloc CONTOURNÉ, sans remplissage — un bloc plein avait
      // le poids d'une action, et huit rangées en portaient un de mort.
      className={`text-xs px-3 min-h-[44px] rounded-lg shrink-0 transition-colors ${
        full
          ? 'border border-parchment-300 bg-transparent text-ink-400 cursor-not-allowed'
          : 'bg-gold-500 text-on-gold hover:bg-gold-600'
      }`}
      title={text}
      aria-label={text}
    >
      {full ? t('traits.selection.plafond.atteint') : t('traits.impregnations.poser')}
    </button>
  );
}

/** L'objet imprégné en place : son nom, qui le porte (et s'il est porté).
 *  Le nom se coupe d'une ellipse ; QUI le porte reste lu. Sur une largeur
 *  étroite (moins de 15 rem dans son conteneur) la marque se replie plutôt
 *  que d'écraser le nom à une lettre : le nom en haut, le porteur dessous. */
function PlacedTag({
  object,
  ownCharacterId,
}: {
  object: ArtificerInfusedObject;
  ownCharacterId: number;
}) {
  const { t } = useTranslation();
  const holder = object.holders[0];
  const who = !holder
    ? t('traits.impregnations.orphelin')
    : [
        holder.characterId === ownCharacterId
          ? t('traits.impregnations.porteur.toi')
          : holder.characterName,
        holder.equipped ? t('traits.impregnations.equipe') : null,
      ]
        .filter(Boolean)
        .join(' · ');
  return (
    <span className="text-xs text-ink-600 flex items-center gap-x-1 min-w-0 @max-[15rem]:flex-wrap">
      {/* Glyphe et nom voyagent ensemble : seuls, le glyphe restait en tête
          d'une ligne vide quand la marque se repliait. */}
      <span className="flex items-center gap-1 min-w-0">
        <Glyph name="spark" className="shrink-0" />
        <span className="truncate min-w-0">{objectName(object)}</span>
      </span>
      <span className="text-ink-400 shrink-0 min-w-0 truncate @max-[15rem]:shrink">· {who}</span>
    </span>
  );
}

/** Un objet créé par une imprégnation sans cible : son nom et son retrait —
 *  chaque exemplaire posé a le sien (Réplique d'objet magique apprise deux fois). */
function CreatedTag({ line, onRelease }: { line: ArtificerCreatedObject; onRelease: () => void }) {
  const { t } = useTranslation();
  const name = t('traits.impregnations.retirer.name', { item: line.object });
  return (
    // Même loi que PlacedTag, seuil plus bas (le repli coûte une ligne de
    // bouton) : sur une largeur étroite, le nom garde sa ligne entière.
    <span className="flex items-center gap-x-1 min-w-0 text-ink-700 @max-[11rem]:flex-wrap">
      <span className="flex items-center gap-1 min-w-0">
        <Glyph name="spark" className="shrink-0" />
        <span className="truncate min-w-0">{line.object}</span>
      </span>
      <button
        type="button"
        onClick={onRelease}
        className="text-xs px-2 min-h-[44px] rounded-lg shrink-0 text-ink-500 hover:text-blood-600 hover:bg-parchment-200 transition-colors"
        title={name}
        aria-label={name}
      >
        {t('traits.impregnations.retirer')}
      </button>
    </span>
  );
}
