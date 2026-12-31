---
name: Table Sync
description: Le grimoire clair de la table — fiches, inventaire et traqueur de combat D&D 5e en français
colors:
  parchment: "#fdfaf3"
  parchment-raised: "#f7f0e1"
  parchment-line: "#ece0c4"
  parchment-deep: "#ddcb9e"
  parchment-400: "#c9b074"
  ink: "#2a1f14"
  ink-strong: "#3a2b1c"
  ink-700: "#4a3825"
  ink-mid: "#5b4733"
  ink-soft: "#6b5640"
  ink-muted: "#7d6850"
  ink-faint: "#a8926f"
  ink-100: "#e9e1d4"
  ink-200: "#c8b9a1"
  blood: "#7a1f1f"
  blood-hover: "#651515"
  blood-mark: "#8b1a1a"
  blood-ring: "#c05151"
  blood-50: "#faf0f0"
  blood-100: "#f0d4d4"
  blood-200: "#dda3a3"
  blood-400: "#a92424"
  blood-800: "#541212"
  blood-900: "#470d0d"
  gold: "#d4af37"
  gold-soft: "#e3c766"
  gold-50: "#f9f2df"
  gold-100: "#f6ecd2"
  gold-200: "#ecd9a2"
  gold-500: "#b8975a"
  gold-600: "#9a7c48"
  gold-700: "#7e6439"
  gold-800: "#66512d"
  on-gold: "#1a1208"
  rule-good: "#22c55e"
  rule-mid: "#eab308"
  rule-low: "#ef4444"
  rule-critical: "#b91c1c"
  sheet: "#ffffff"
typography:
  sans:
    fontFamily: "Inter, system-ui, sans-serif"
  display:
    fontFamily: "Cinzel, Georgia, serif"
    fontWeight: 700
    lineHeight: 1.25
  body:
    fontFamily: "Iowan Old Style, Palatino, Georgia, serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.5
  mono:
    fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace"
    fontSize: "0.875rem"
  kiosk-band:
    fontFamily: "Cinzel, Georgia, serif"
    fontWeight: 600
    fontSize: "1.55rem"
    lineHeight: 1.25
  kiosk-figure:
    fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace"
    fontWeight: 600
    fontSize: "1.35rem"
  emoji:
    fontFamily: "Apple Color Emoji, Segoe UI Emoji, Noto Color Emoji, Noto Emoji, sans-serif"
rounded:
  control: "12px"
  card: "16px"
  pill: "9999px"
components:
  button-primary:
    backgroundColor: "{colors.blood}"
    textColor: "#ffffff"
    rounded: "{rounded.control}"
    padding: "10px 16px"
  button-secondary:
    backgroundColor: "{colors.parchment-line}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: "10px 16px"
  button-ghost:
    textColor: "{colors.ink-soft}"
    rounded: "{rounded.control}"
    padding: "8px 12px"
  button-ghost-hover:
    backgroundColor: "{colors.parchment-raised}"
  card:
    backgroundColor: "rgba(255, 255, 255, 0.85)"
    textColor: "{colors.ink}"
    rounded: "{rounded.card}"
  input:
    backgroundColor: "#ffffff"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: "10px 12px"
---

# Design System — Table Sync (apps/web)

## Overview

**Creative North Star: « Le grimoire à deux lumières »**

Le monde visuel de l'app : **parchemin, encre, sang, or** — un grimoire
posé sur une table, mobile-first, en français, à DEUX niveaux de lumière :
le **parchemin** (mode clair, identité marketing et captures) et la
**bougie** (mode sombre, « le même grimoire, à la lueur de la bougie » —
pensé pour la pièce tamisée où la table joue). Le parchemin porte tout,
l'encre imprime le registre, et le sang — rare — marque l'instant qui se
joue maintenant. La lisibilité prime à chaque taille d'écran, du laptop
du MD au téléphone tenu à une main.

**Architecture du mode bougie (html.ts-dark, `index.css`)** : les ramps
SÉMANTIQUES se retournent — `parchment-*` devient le cuir sombre de la
table, `ink-*` devient le texte parchemin lisible, chaque nuance garde
son RÔLE (50 = page, 200 = filet, 900 = texte fort) ; les couleurs de
règle se ré-étalent par variable avec leurs rôles SÉPARÉS : les **-500
sont les encres de jauge** (fills profonds qui portent du BLANC —
chiffres HpBar, dés de mort armés), les -600 les fonds de boutons/
toasts (blanc dessus), les -700/800/900 éclaircis le TEXTE sur page et
pastilles foncées — un `-500` ne sert JAMAIS de texte, un `-700`
jamais de fill. La rampe **`night-*` est CONSTANTE** : les surfaces
volontiers sombres dans les DEUX modes (bandeau applicatif, badge
non-lus, visionneuse, pilules du traqueur, sync indicator) y vivent —
JAMAIS d'encre retournée sur du night. `--color-raised` (blanc en
clair, cuir clair en bougie) porte les champs et cartes ; la surface
des PANNEAUX d'overlay (Modal, BottomSheet, feuille d'incantation,
bloc de stats) est `--color-sheet` — la même teinte, un autre rôle :
une feuille posée sur le scrim noir est QUASI OPAQUE (98 %, règle
`.overlay-sheet`), le texte de la page ne se lit plus à travers. Les glows
cardiaques et le ciblage passent par les triplets RGB `--glow-blood` /
`--glow-gold` (sang clair par défaut, sang/or de bougie sous ts-dark) —
un halo ne code JAMAIS sa couleur en dur. Choix du mode :
`localStorage['ts-theme']` ('light'|'dark', null = suivre le système en
direct), classe posée par un script inline AVANT la première peinture
(zéro flash), pastilles Système/Parchemin/Bougie dans Mon compte ; le
splash suit le mode (bougie = cuir sombre, le sceau garde son disque
blanc — le médaillon éclairé de la scène ; le `background_color` du
manifest reste parchemin, la splash SYSTÈME PWA est claire dans les deux
modes). Contraste : **gardé par CI** (`npm run test-theme-contrast`, 101
paires réelles lues dans index.css) — ink-900 14.8:1, ink-400 6.2:1,
blood-600 #96403c blanc dessus 6.8:1, jauges -500 blanc 4.7-5.6:1,
étiquettes des fonds or `on-gold` ≥ 4.7:1 sur gold-500 comme sur le
survol gold-600, lavis or `gold-50` ≥ 4.7:1 sous ses textes (gold-700,
gold-800, ink-400/600/800), dans les DEUX modes. Dette assumée
restante : dés de mort armés ~1.9:1.

Les couleurs de règles (vert/jaune/orange/rouge des paliers d'encombrance et
des PV) enseignent l'état du personnage ; les teintes parchemin/encre portent
le registre. Une seule famille d'icônes : les glyphes emoji existants
(🛡 ❤ ⚔ 🎯), utilisés avec constance. Deux familles de surfaces : la carte
levée (`.card`) pour les panneaux de travail, et la surface réglée — entrées
posées à même le parchemin, séparées par des filets — pour les pages-listes
pleine largeur.

**Key Characteristics:**

- Mobile-first, tout en français, vocabulaire D&D 5e (FOR/DEX/CON, DD/CA/PV).
- Le sang porte « maintenant + action primaire » ; tout le reste est encre.
- Deux familles de surfaces seulement : carte levée ou surface réglée.
- Le mono est réservé aux valeurs mesurées ; le display Cinzel aux titres.
- Un moment signé de motion par surface, coupé sous `prefers-reduced-motion`.

## Colors

Quatre rampes sémantiques définies dans `src/index.css` (`@theme`) — le
parchemin porte les fonds, l'encre le texte, le sang l'action, l'or
l'accent. **Règle : n'utiliser une nuance (`ink-600`, `blood-50`…) que si
elle est définie dans `@theme`** — Tailwind v4 ne génère rien pour une
classe inconnue, l'erreur serait silencieuse.

### Primary

- **Sang** (#7a1f1f `blood-600`, survol #651515 `blood-700`): LE rouge
  d'action — boutons primaires, pilule « Tour N », ordinal de l'entrée
  courante, halo du tour. Sa rareté est sa force.
- **Marque de sang** (#8b1a1a `blood-500`, anneau #c05151 `blood-300`):
  l'ordinal de l'entrée courante du registre, les anneaux d'accent.

### Secondary

- **Or** (#d4af37 `gold-400`, clair #e3c766 `gold-300`): la magie et
  l'accent doré — chips ✨ d'arme magique, appel d'initiative dû. Jamais
  déco gratuite. Les rares FONDS or — les portes de magie : « Imprégner… »,
  « + Ajouter » du catalogue, « lancer le dé », manifestation retenue dans
  la feuille de sort — portent l'encre gravée `on-gold` (#1a1208, token
  CONSTANT dans les deux modes : les fills or restent clairs, l'ink-900
  bougie est crème et deviendrait illisible). Le blanc dessus dérivait à
  2.4–2.8:1 ; `on-gold` tient ≥ 4.7:1 sur gold-500 comme sur le survol
  gold-600, dans les deux modes.
- **Lavis or** (#f9f2df `gold-50`, pastille #f6ecd2 `gold-100`, filet
  #ecd9a2 `gold-200`) et **or gravé** (#66512d `gold-800`, texte seul) :
  la sélection du lanceur de sorts — annonces de calcul de CA, cible
  retenue au picker, option gratuite non choisie, jour courant du
  calendrier, en-têtes des sections de picks, rangées « effets sur
  autrui » du bandeau. Le 50 est le lavis le plus pâle (un cran sous le
  100), le 200 un filet décoratif (même rôle que parchment-200), le 800
  un TEXTE (jamais un fill). En bougie le lavis devient un cuir doré
  tout juste plus clair que la page (#2e2617) et le texte gravé
  s'éclaire (#e2bd5a) — paires gardées par CI dans les deux modes.

### Neutral

- **Parchemin** (#fdfaf3 `parchment-50`): fond de page, teinté de deux
  halos radiaux (or 6 % en haut, sang 4 % en bas).
- **Parchemin soulevé** (#f7f0e1 `parchment-100`): nappes de survol, fonds
  de pastilles.
- **Filet** (#ece0c4 `parchment-200`): séparateurs d'entrées, bordures de
  cartes et de badges.
- **Filet profond** (#ddcb9e `parchment-300`): bordures actives, règle de
  tête secondaire.
- **Or pâle** (#c9b074 `parchment-400`): le trait fort de la double règle
  de tête et du liseré du splash.
- **Encre** (#2a1f14 `ink-900`, #3a2b1c `ink-800`): texte courant et
  fort ; #4a3825 `ink-700` (libellés `.label`, idiomme « Joueur »),
  #5b4733 `ink-600`, #6b5640 `ink-500`, #7d6850 `ink-400`,
  #a8926f `ink-300` déclinent en méta, hint, imprimé discret ; le lavis
  clair #e9e1d4 `ink-100` porte les pastilles « Caché / Masqué » et les
  chips armées (l'encre, quand le sang est pris) ; le filet #c8b9a1
  `ink-200` (bougie #857156) cadre les groupes de contrôles posés sur
  une carte (segmenté de langue de Mon compte).

### Rule Colors (palette Tailwind standard, posée en clair dans `@theme`)

`green/yellow/orange/red` portent les paliers de règle — encombrement,
PV, conditions. Chaque teinte porte un sens de règle : ne pas les
réutiliser comme décoration. Paliers PV : ≤ 0 `red-700`, ≤ 25 %
`red-500`, ≤ 50 % `yellow-500`, sinon `green-500`. En bougie, les
nuances se séparent par RÔLE (les mêmes classes, d'autres valeurs) :
`-500` = encres de jauge (fill profond portant du blanc), `-600` =
fonds de boutons/toasts, `-700/800/900` = texte sur page et pastilles
foncées — d'où les migrations `text-X-500` → `text-X-700` partout où
la nuance servait de TEXTE. Les quatre teintes de palier du frontmatter
(`rule-good`, `rule-mid`, `rule-low`, `rule-critical`) sont posées en
clair dans `@theme` avec leur valeur standard : le fichier de tokens dit
la même chose que ce document.

### Named Rules

**La règle du sang.** Le sang porte « maintenant + action primaire »
uniquement — détent courant, pilule Tour, boutons primaires, l'unique porte
sang de chaque page. Tous les autres états sont des marques imprimées
en encre.

**La règle d'une seule porte.** UN seul élément sang par page : l'action
primaire du moment. Les autres portes restent encre (flèche `ink-300` →
`blood-600` au survol au plus).

## Typography

**Display Font:** Cinzel (fallback Georgia, serif) — titres, ordinaux
romains, noms porteurs d'identité.
**Body Font:** Iowan Old Style (fallback Palatino, Georgia, serif) — le
texte.
**Label/System Font:** Inter (fallback system-ui, sans-serif) — filet de
sécurité système.
**Mono:** réservé aux valeurs mesurées.

**Character:** L'estampe d'un grimoire imprimé — la capitale gravure de
Cinzel titre la page, l'Old Style lit comme un livre, et le mono mesure
comme un instrument.

### Hierarchy

- **Display** (Cinzel 700, `text-2xl`/`sm:text-3xl`, `leading-tight`):
  titre de page centré, nom de rencontre, nom du combattant à la scène.
- **Échelle de l'écran de table** (kiosque, lue à 1–2 m —
  `pages/table/`, frontmatter `kiosk-band` et `kiosk-figure`) : deux
  paliers déclarés — `kiosk-band` (Cinzel 600, `text-[1.55rem]` : nom de
  rencontre du bandeau nuit) et `kiosk-figure`
  (mono 600, `text-[1.35rem]` : « Tour N », têtes de colonne). Le reste
  vit en variables de `.table-root` (nom plafonné à 1.8rem, état 1.3rem,
  pastille 1.1rem, chiffre 1.25rem, pilule du créneau courant 1.55rem,
  repère de ligne 0.85rem), par TROIS paliers de densité fermes
  (`tableDensity` — jamais fluide) : un combat COURT (≤ 5 combattants)
  monte d'un cran (2.5rem / 1.65 / 1.35 / 1.6rem, pilule 1.9rem) — l'écran
  a de la place et la table est tout aussi loin ; un combat DENSE (≥ 6
  héros ou ≥ 7 monstres) resserre (1.45 / 1.1 / 0.95 / 1.05rem) pour
  tenir sans défiler. Seul le nom suit la largeur de sa colonne, sous le
  plafond de son palier (2.5rem en portrait, où les colonnes sont larges) ;
  un nom qui rétrécit pour tenir sur UNE ligne s'arrête au plancher de son
  étage (`--t-name-floor`, 1.45rem — 1.1rem dans la colonne du tour), au-delà
  il défile. Hors densité, deux crans fermes pour la tête du combat : le nom
  de qui joue à `--t-turn` 4.75rem (3.25rem quand la scène serre) et qui
  vient ensuite à `--t-next` 2rem.
- **Section title** (Cinzel 600, `text-lg` — `.section-title`): LE style
  de titre de section, sur tout `h2` de carte ou de feuille.
- **Titre d'entrée** (Cinzel 600, `text-lg`→`text-2xl` selon le cycle de
  vie): noms du registre.
- **Body** (Iowan 400, 1rem/1.5): le texte ; méta et hints en
  `text-sm text-ink-400/500`.
- **Label** (medium, `text-sm` — `.label`): libellés de champs.
- **Micro-étiquette** (`text-[10px]`/`text-[11px]`, souvent semibold
  `uppercase tracking-wide`, encre 300–500): surets, overlines et
  métadonnées serrées — crochets de sorts, « À terre », horodatages de
  chronique, queues de registres. Plus petit que le texte jamais lu en
  continu ; ~75 usages, volontairement hors classes utilitaires nommées.
- **Mono** (`font-mono`): PV, CA, initiative, durées, codes d'invitation,
  `J−N` — la mesure, jamais la déco.

### Named Rules

**La règle du mono mesuré.** Le mono est réservé aux valeurs mesurées
(PV, CA, initiative, durées, codes). Un mono décoratif est un faux
instrument.

## Layout

Mobile-first : le dock flottant (Survie · Caract. · hub adaptatif par
classe) porte la navigation fiche ; ≥ `lg` (1024 px) reprend la barre
d'onglets desktop (mesurée, débord replié derrière « ⋯ Plus ») et l'en-tête
sticky `h-14` (`var(--app-header-h)`) avec son slot `#header-combat-slot`.
Cibles tactiles ≥ 44 px partout ; ornements décoratifs `aria-hidden`.

- **Conteneurs** : pages-listes pleine largeur en `max-w-3xl` ; fiche en
  `max-w-6xl` ; le théâtre du combat en grille 3 colonnes
  `lg:grid-cols-[15rem_minmax(0,1fr)_340px]` (échelle | scène | bloc).
- **Sur-tête** : la double règle de tête (`border-t-2 parchment-400` + à
  3 px `border-t parchment-300`) ferme chaque tête de page centrée.
- **Éléments ancrés au bas** (dock, hub, scrim) portent `.vv-anchor` —
  parade iOS standalone au clavier (`--vv-shift`) ; tout nouveau UI mobile
  ancré au bas doit porter la classe.
- **Overlays** : bottom sheets portaled sur `document.body` — le
  `backdrop-blur` de `.card` crée un containing block qui casse
  `position: fixed` dedans.
- **Hooks avant gardes de rendu** : anywhere with early returns, les hooks
  conditionnels comptés par React passent AU-DESSUS des guards.

## Elevation & Depth

Deux profondeurs, jamais trois. La surface réglée est plate — des entrées
posées à même le parchemin, séparées par des filets 1 px. La carte levée
`.card` est l'unique relief : blanc 85 %, bordure `parchment-200`, ombre
réelle douce. PAS de `backdrop-blur` sur `.card` (des dizaines de
backdrop-filter capturaient le scroll sur vieille tablette) — les overlays
(Modal, BottomSheet) gardent le leur.

**La feuille d'overlay.** La même carte, sur le SCRIM, n'est plus la même
surface : le lavis 85 % y échantillonnait la page assombrie derrière, et son
texte se lisait À TRAVERS (jusqu'à ~10 % du contraste de la page qui
transparaît, mesuré sur la feuille d'incantation comme sur le modal monstre,
dans les deux modes). Les panneaux posés sur un `fixed inset-0` portent donc
`.overlay-sheet` : la teinte `sheet` à 98 % — quasi opaque, un cheveu de
profondeur, la page derrière rendue illisible (≤ ~1,3 % qui transparaît).
La règle vit dans `index.css`, après `.card`, hors couches ; la profondeur
reste l'affaire du scrim (noir 40 %) et de l'ombre de la carte. La chrome
épinglé du formulaire monstre porte `bg-sheet` OPAQUE : il cache ce qui
défile dessous et la couture avec le panneau reste sous la perception
(≤ ~1 % de canal, mesuré).

### Shadow Vocabulary

- **Carte au repos** (`.card`): `0 1px 2px rgba(42,31,20,0.04), 0 4px 12px
  rgba(42,31,20,0.03)` — offset + flou réel, jamais un halo à offset nul.
- **Carte en drag** (`.card-dragging`): `0 4px 8px rgba(42,31,20,0.08),
  0 14px 32px rgba(42,31,20,0.14)` + `scale(1.01)` — le lift EST le
  moment ; rien d'autre ne bouge.
- **Halo du tour** (`.combat-turn-glow`): anneau intérieur + halo
  extérieur sang au battement d'un cœur (lub-dub, 1,5 s — l'OPACITÉ seule
  s'anime, le box-shadow est statique) — le seul halo coloré du système,
  réservé à « c'est ton tour ».

### Named Rules

**La règle des deux surfaces.** La carte levée pour les panneaux de
travail, la surface réglée pour les registres. Pas de troisième surface,
pas de carte dans la carte.

## Shapes

Le rayon suit le rang : cartes `16px` (`rounded-2xl`), contrôles et
champs `12px` (`rounded-xl`), pilules pleines (`9999px`) pour les petites
pastilles d'état (Tour N, Init, compteurs de conditions). Les bordures
sont des filets `1px parchment-200`, l'accent rarement `parchment-300`.
La géométrie signature : la double règle de tête, le filet qui court
jusqu'au bord, la nappe de survol déborder en négatif (`-mx-3 px-3`) sans
toucher aux filets.

## Components

Les contrôles parlent fort mais court : sang pour l'action primaire, encre
pour le reste, chaque verbe à taille de combat (≥ 44 px). Composants dans
`src/components/ui/` (contrat overlay : `overlay.tsx`, bannières : `banner.tsx`).

| Composant | Usage | Points clés |
|---|---|---|
| `Modal` | dialogues : carte du bas sur mobile, centrés sur desktop (idiome unique) | focus trap, Échap, restore le focus ; scrim fondu `modal-scrim` ; panneau `.overlay-sheet` (quasi opaque — voir « La feuille d'overlay ») ; `header` = en-tête riche sans réinventer la croix |
| `BottomSheet` | feuilles portaled — `md` centrée sur desktop comme `Modal`, `lg` feuille de travail ancrée en bas | `size`, `mobileOnly`, `footer`, `bodyClassName`, `header` ; contrat complet du kit (Échap, scroll-lock empilable, trap, restore, scrim fondu) ; panneau `.overlay-sheet` |
| `FloatingBanner` | bannières flottantes sous l'en-tête (concentration, courrier, PWA) | portal + coquille position + `band-rise` portés par le kit (`z` 40/50, `role`, `id`) ; la carte reste propre à chaque bannière |
| `Fab` | bouton d'action flottant `+` | `mobileOnly`, `raised` (au-dessus du dock), `dataTuto` (cible de la visite guidée) |
| `HpBar` | barre de PV partout (fiche, combat, forme animale) | paliers unifiés : ≤0 `red-700`, ≤25 % `red-500`, ≤50 % `yellow-500`, sinon `green-500` ; `temp` = PV temporaires en segment `blue-500` au-delà du remplissage + aria « +N temporaires » ; `size` xs/sm/md, `showText`, `trackClassName` ; `role="progressbar"` ; le nombre `showText` traverse fill ET track — portée `.hpbar-text`, BLANC en bougie (crème hérité ne tient pas 4.5:1 sur les encres de jauge) |
| `Chip` | pastille de stat (attaque 🎯, dégâts ⚔, DD 🛡, ×N, +magique ✨) | `tone` (orange/red/blood/green/blue/amber/gold/indigo), `soft`, `title` = info-bulle de décomposition |
| `EncumbranceBar` | portage et paliers | affiche conséquences de règle au moment où elles s'appliquent ; `compact` = variante une-ligne du bandeau |
| `CharacterStateBand` | bandeau d'état de la fiche joueur | rail réglé épinglé + jumeau fixe compact au défilement (`band-drop`) ; le flux ne change jamais de hauteur |
| `CombatWidget` | bande de combat d'en-tête (lg+, fiche du joueur uniquement) | pilule portaled dans `#header-combat-slot` ; `.combat-strip` scope les tailles compactes (les `.btn-*` hors couches écrasent les utilitaires) |
| `CombatOutcomeModal` / `OutcomePill` (`src/pages/combat/EncounterOutcome.tsx`) | l'issue du combat : feuille de choix du MD, marque d'encre sur la scène terminée | encre seulement — jamais une couleur de règle, le sang reste à « Tour suivant » derrière le scrim ; grille 2×3 `aria-pressed` (l'idiome `MagicBonusField`), tuile courante remplie `bg-ink-800` ; clôture = statut + issue d'UNE requête ; `endedMeta` porte la ligne du registre ; libellés par `combatOutcomeLabel` (`combatDisplay.ts`), réutilisable par l'écran de table |
| `InitiativeStrip` | rail d'initiative de la fiche joueur (mobile et desktop, sous le bandeau d'état, propriétaire uniquement) | lecture seule, dialecte de l'échelle de la page Combat (dent 52 px : initiative mono, marque de couleur, nom, compte de conditions, HpBar si visible, état apparent sinon) ; ORDRE CIRCULAIRE — le courant (son groupe) ouvre la marche, les déjà servis ferment la file après le filet de manche (`Tour {round+1}`, mono, filets `parchment-300`) posé à l'enroulement de l'ordre (absent quand le premier de l'ordre tient le tour) ; MOTION SIGNÉE, la relève : la dent servie QUITTE la tête — soulevée du plan du rail (12 px, ombre de vol), elle survole la file et se pose en queue, seule au-dessus du rang (620 ms WAAPI) — PUIS la file cascade d'une place vers la tête, l'une après l'autre (base 520 ms, écart 55 ms plafonné 8, glissement 300 ms ; la nouvelle meneuse première, le filet de manche AVEC elle) ; un groupe servi voyage en bande décalée de 50 ms ; mesure au rect du `<li>` relatif à l'ol (+ scrollLeft), allure par PLACEMENT de keyframes linéaires (easing par keyframe + offsets explicites = segments faussés en Chromium), interruption propre (vols annulés avant rejeu), vols retardés tenus à leur point de départ (fill backwards pendant le délai), retour du défilement à 0, sang par colors 450 ms ; ne vit que sur la SIGNATURE d'ordre (PV/conditions/largeurs ne bougent rien), réordonnancement structurel = glissement groupé discret ; reduced-motion = réassise immédiate ; ARRIVÉE = le deal — repère posé puis dents glissées depuis la droite une à une (`.rail-deal`, 520 ms, stagger inline plafonné 7 × 60 ms, sur le `<li>`, délai FIGÉ au montage et classe retirée à l'animationend : un `animation-delay` recalculé rejoue une animation finie, et Chromium rejoue les animations d'un `<li>` déplacé — la « re-distribution fantôme ») ; filet posé en fondu (`.rail-filet-in`) puis il cascade comme une dent ; FIN = la distribution rappelée — dents vers le haut + fourreau qui se referme (`.rail-exiting .rail-item`, 700 ms au total, la page anime la hauteur) ; propre dent du joueur anneautée d'encre (`ring-ink-400`), tête de rail = repère de manche (« Tour N » mono seul, pas un lien — la porte vers le traqueur vit hors du rail) ; helpers partagés dans `combatDisplay.ts` ; données du cache partagé `['combat-encounters']`, zéro requête propre |
| `TableCombatScreen` | l'écran de table (`/party/:id/combat/table`) — le combat tourné vers les joueurs, posé une fois sur la tablette et plus jamais touché | page NUE (ni en-tête ni veilleurs globaux : `App.tsx` monte la route hors coquille) ; REPOS = le splash de démarrage en couverture (`cover.ts`), COMBAT = trois camps sous un bandeau nuit ; MD seul, monstres rédigés côté serveur (`?view=table`) ; rien à cliquer — l'écran suit chaque combat par le direct ; en tête, le nom de qui joue EN GRAND et qui vient ensuite — par ordre de sacrifice quand la scène serre (`fitTurn`) |
| `TableSpine` / `motion.ts` | la colonne du tour de l'écran de table, et les glissements de sa scène | un créneau par combattant ou groupe, ordre circulaire lu à l'initiative ; LA RELÈVE (voir « Motion ») ; `useSceneGlide` fait glisser ce qui change de place — places lues sur la mise en page, relative au parent |
| `fitLine.ts` (`useFitLine`, `OneLine`) | les noms de l'écran de table, sur UNE ligne | trop long pour sa colonne, un nom rétrécit jusqu'au plancher de son étage puis défile (WAAPI, linéaire, en pause hors du cadre) ; il rétrécit DANS sa ligne, qui garde la hauteur de l'étage — la hauteur du combat ne doit rien à la longueur des noms ; motion réduite : le nom se replie |
| `ConfirmButton` | suppression en deux temps — LE motif des suppressions de contenu | arme le contrôle **sur place** (rouge + `pulse-warn`), 4 s puis retombe, Échap/blur désarment |
| `TabButton` | onglets internes des pages-outil | souligné sang sur l'actif, encre au repos |
| `ToastStack` / `Toast` | retours d'action | bas d'écran, `aria-live` |
| `RarityBadge` `CategoryBadge` `WeightBadge` `CostBadge` | métadonnées d'objet | rareté teintée (`rarity-*`), jamais grise |
| `EmptyState` `LoadingSpinner` `ErrorMsg` | états de page | libellés français (« Ouverture du registre… ») |
| `SkeletonRegion` `SkeletonRegister` `SkeletonCard` `SkeletonRow` `SkeletonBlock` | squelettes de chargement | le dialecte fantôme — voir « Squelettes de chargement » ci-dessous |
| `RegisterHead` | tête réglée des registres et pages-outil | titre display centré + méta + double règle de tête ; `rise` (défaut — la page vierge porte déjà `register-rise`), `tight` (vue lecture), `announce` (méta en région vivante), `overline` (« Séance N »), `metaClassName` (variante flex à pastilles), `children` (porte de création) |
| `Panel` | carte de travail des onglets de la fiche | `card p-4 sm:p-5 space-y-3` canonique ; `title` rend le `section-title`, `tuto` = ancre `data-tuto` |
| `StepButton` | compteur −/+ parchemin (quantités, dés de vie, ressources) | 44 px mobile / 36 px desktop (idiome bourse), `label` a11y obligatoire, `title` optionnel |
| `VitalButton` | carré PV blesser/soigner (fiche, forme animale, bandeau) | `verb` harm/heal, `temp` (PV temporaires, bleu), `fold` hide/swap — repli ±5/±1 sous 380 px |
| `AuthCard` | carte-sceau des 5 portes (login, inscription, vérification, oubli, réinitialisation) | sceau + titre display sang + sous-titre ; wrapper `min-h-dvh` unifié |
| `AccentLink` | lien sang dans le texte | le verbe d'accent des phrases grises |
| `StatTile` | tuile parchemin des stats | `bg-parchment-100 rounded-xl p-3` + étiquette xs ; `tuto` = ancre |
| `SurvivalChecks` (`pages/character/`) | la bande « Jets » de Survie — six modificateurs, six sauvegardes, la porte de Compétences | juste sous Vitalité ; une VRAIE table à colonnes FIXES dans UN plateau `parchment-50` bordé (jamais douze boîtes) : une colonne d'étiquettes, puis six colonnes ÉGALES ; `th` de colonne = la caractéristique (`abilityShort`, micro-étiquette), `th` de rangée VISIBLE « Mod. » / « Sauv. » (`ink-400`), posés sur la ligne de texte de la porte — pas de légende ; chiffres gras tabulaires en sans, SEULS sur l'axe de leur colonne, comme les tuiles de sauvegarde de Compétences (14 px sous 360 px, 16 px téléphone, 18 px dès sm — jamais de mono) ; disque `blood-500` de 6 px, DESSINÉ (le glyphe ● à cette taille n'est qu'une poussière), HORS FLUX POSÉ SOUS la sauvegarde maîtrisée, sur l'axe de sa colonne (3 px sous la ligne du chiffre, logé dans le remplissage bas de la rangée : le panneau ne grandit pas) — la marque de maîtrise de la fiche : elle ne pèse jamais sur la colonne (à 320 px deux sauvegardes à trois signes voisines n'ont que 5 px entre elles — suspendue à gauche de l'une, elle chevauchait l'autre) et son chiffre est le seul au-dessus d'elle ; porte = `btn-ghost` pleine largeur, 44 px, flèche `ink-300` → `blood-600` au survol ; sm+ : plateau à largeur mesurée (`max-w-xl`) et la porte empilée sous lui porte le MÊME plafond — même bord gauche, même bord droit, jamais plus large que le plateau qu'elle ouvre (640 → 1023 px, la tablette : une porte pleine largeur y dépassait le plateau de 120 à 375 px et sa flèche pendait dans la carte vide) ; lg+ : plateau `max-w-lg`, porte à sa droite ; mêmes chiffres que Compétences (moteur partagé, aura de protection comprise) ; la porte passe par le lien profond `?tab=` de la fiche |

**Squelettes de chargement** — le comportement normal de l'app face à un
chargement de SURFACE pleine (page, registre, panneau, onglet) : ce qui est
statique (filtres, têtes, barres d'onglets) se pose immédiatement, des blocs
`parchment-200` gardent la place du contenu — mais seulement si l'attente
SE VOIT : les blocs attendent 500 ms avant d'apparaître, un chargement
rapide ne montre jamais de fantôme (anti-scintillement ; le statut a11y,
lui, existe dès le montage). Trois règles du système :
(1) **un seul pouls par région** — `SkeletonRegion` porte `role="status"`
+ libellé français (lu une fois) et l'animation ; ses enfants ne pulsent pas
chacun (une couche animée, pas trente — vieille tablette), et `.skeleton`
(index.css) coupe le pouls sous `prefers-reduced-motion` : la structure porte
l'information, les blocs restent lisibles ; (2) **le fantôme parle le
dialecte de sa surface** — `SkeletonRegister` (tête + double règle + une
entrée courante + compactes ; groupes, table des matières, rencontres,
chronique, courrier) pour les pages réglées, `SkeletonCard` (`lines`
suivant le corps réel — PNJ : 4 lignes, tableau MD : 3, bourse : 2) pour
les grilles de cartes, `SkeletonRow`
(`lg`/`md`/`sm`, calibrées sur les cycles de vie des registres) pour les
entrées et listes, `SkeletonBlock` la brique ; (3) **micro-chargements
exceptés** — les chargements inline dans un conteneur déjà occupé (recherche
du catalogue, transfert en modal, sondes de rôle) gardent le texte
`animate-pulse` : un squelette n'ouvre pas une page, il tient une surface.
`LoadingSpinner` reste pour ces cas-là. Corollaire : les états de
chargement intermédiaires (`ProtectedRoute` pendant `/me`, `RouteFallback`
pour les chunks lazy) rendent RIEN — chaque page porte sa propre animation
d'entrée, c'est elle qui fait la transition depuis le parchemin vide.

**Échelle de confirmation** — toute suppression se confirme au point de
tap, jamais ailleurs dans la carte : `ConfirmButton` arme le contrôle
lui-même ; les lignes d'inventaire et l'oubli de sort remplacent la ligne
sur place ; le `Modal` avec texte de conséquences est réservé aux entités
entières dont la suppression est en cascade. État armé = rouge +
`pulse-warn`, partout la même signature.

### Buttons

- **Primary** (`btn-primary`): sang plein (#7a1f1f → #651515 au survol),
  blanc, `12px`, `10px 16px`, `active:scale-[0.98]`, désactivé 50 %.
- **Secondary** (`btn-secondary`): `parchment-200` → `parchment-300` au
  survol, encre.
- **Ghost** (`btn-ghost`): transparent, encre douce, nappe
  `parchment-100` au survol — le verbe discret des pieds et têtes de
  registres.
- **Repos** (`btn-rest-short`/`btn-rest-long`): membres teintés du
  système (indigo = court, violet = long), l'exception documentée.
- **Or** (`bg-gold-500 text-on-gold hover:bg-gold-600`): les portes de
  magie de la fiche — « Imprégner… », « + Ajouter » du catalogue,
  « lancer le dé », manifestation retenue. La PAIRE (fill or + étiquette
  `on-gold`) est le contrat ; chaque site garde ses utilitaires de forme
  (min-h, rayon, états désactivés contourés en filet). Gardé par CI
  (les deux modes, repos et survol).

### Inputs

- **Champ** (`.input`): blanc, filet `parchment-300`, `12px`, focus =
  anneau `blood-500/30` + filet sang ; `.input-compact` pour les mesures
  serrées ; champs numériques = `NumberField` (jamais de clamp manuel).
- **Label** (`.label`): `text-sm medium encre-700`, associé par
  `htmlFor`/`id` (exigé par le lint).

## Do's and Don'ts

### Do:

- **Do** ajouter toute nouvelle nuance à la rampe `@theme` correspondante,
  en respectant l'ordre de luminosité.
- **Do** titrer toute nouvelle section avec `.section-title` (+ classes
  utilitaires si besoin).
- **Do** créer toute nouvelle pastille de stat avec `Chip` et un `tone`
  existant ; un nouveau `tone` seulement si le sens est réellement
  distinct.
- **Do** poser tout overlay plein écran via `Modal` ou `BottomSheet`,
  jamais un `fixed inset-0` manuel.
- **Do** construire toute nouvelle page-liste pleine largeur sur la
  surface réglée (double règle de tête + entrées réglées) — `.card`
  reste l'outil des panneaux de travail.
- **Do** donner à tout `<button>` un `type` explicite et à tout label un
  `htmlFor`/`id` (exigé par le lint).
- **Do** couper tout mouvement sous `prefers-reduced-motion`, avec un
  état statique lisible quand le mouvement porte l'information.

### Don't:

- **Don't** créer une nouvelle barre de PV : `HpBar` (`size`,
  `showText`, `trackClassName`) couvre les cas.
- **Don't** inventer un second système d'icônes : les glyphes emoji
  existants (🛡 ❤ ⚔ 🎯), avec constance.
- **Don't** réutiliser les couleurs de règle (vert/jaune/orange/rouge)
  comme décoration — chaque teinte porte un sens.
- **Don't** poser du blanc (ni une teinte claire) sur un fond or :
  l'étiquette d'un bouton or est `on-gold` (#1a1208), constante dans les
  deux modes — le blanc dérivait à 2.4–2.8:1.
- **Don't** poser un second élément sang sur une page, ni teinter un
  état statique en sang : le sang est « maintenant + action primaire ».
- **Don't** mettre du mono ailleurs que sur une valeur mesurée.
- **Don't** add un second monde visuel ou un habillage de campagne :
  l'outil D&D est générique, le monde est parchemin/encre/sang/or — le
  mode bougie n'est PAS un second monde, c'est le même à plus basse
  lumière (ramps retournées, night constante, règles inchangées).

## Surfaces réglées — le registre & la table des matières

Alternative légitime à `.card` sur les pages-liste pleine largeur : pas de
fond, pas d'ombre, pas de grille de cartes — les entrées sont posées à même
le parchemin et séparées par des filets. C'est le dialecte du registre des
groupes (« Mes groupes »).

| Dispositif | Recette |
|---|---|
| Tête de page | titre `font-display` centré (`text-2xl` / `sm:text-3xl`) au-dessus de la double règle |
| Double règle de tête | `border-t-2` `parchment-400`, puis à 3 px d'écart `border-t` `parchment-300` ; divs `aria-hidden` |
| Entrées | `ol list-none`, chaque `li` refermé par `border-b` `parchment-200` |
| Ordinaux romains | colonne `w-10` alignée à droite en `font-display` (Cinzel), `aria-hidden` ; `blood-500` `text-2xl` sur l'entrée courante, `ink-400` `text-lg` sur les compactes |
| Entrée courante (la plus récente) | nom `text-2xl`, méta `MD : X · N joueurs · N personnages · depuis {mois abrégé fr-FR} {année}`, roster des personnages **actifs** rejoint par « · » sous un filet interne `parchment-200` — les cachés (préparation secrète) restent hors registre pour tous : le volume (table des matières) les porte, avec leur pastille |
| Tampon du MD | hors du lien : chip `<code>` mono sur `parchment-100` bordée `parchment-200` (`tracking-[0.2em]`) + bouton copier à retour inline « Copié ✓ » / « Copie impossible » |
| Entrées compactes | ordinaux `ink-400`, `truncate` sur nom et méta, code MD en `code` mono inline |
| Survol | un seul `Link` par entrée (aria-label « Ouvrir le groupe X ») ; nappe `-mx-3 px-3 rounded-lg` en `parchment-100/70` — le débord négatif étend la nappe au-delà de la mesure sans toucher aux filets |

Page vierge : même tête + double règle, deux chemins d'entrée inline séparés
par des filets (`divide-y` / `sm:divide-x` `parchment-300` — aucune carte,
aucun remplissage), règle de clôture `parchment-200`. Dès qu'une entrée
existe, créer/rejoindre passent en actions fantômes au pied du registre
(`btn-ghost` + séparateur « · ») ouvrant le `Modal` standard ; les mêmes
formulaires servent les deux états. Les états parlent français : chargement
« Ouverture du registre… », échec = `ErrorMsg` + « Réessayer », erreurs API
(chaînes machines anglaises) retraduites par statut HTTP.

La table des matières (`PartyPage.tsx`, la page d'un groupe) est la seconde
page réglée — même grammaire, autre page du même monde : le registre énumère
les volumes, la table des matières ouvre le volume choisi. L'ordre de lecture
EST la hiérarchie : I Ton personnage, II La table, III Outils & annexes.

| Dispositif | Recette |
|---|---|
| Tête de volume | nom du groupe `font-display` centré (`text-2xl` / `sm:text-3xl`), méta « N joueurs · N personnages · mode » ; même double règle de tête, mesure unique `max-w-3xl` |
| En-têtes de section | numéral romain Cinzel `ink-300` (`w-8` aligné à droite, aria-hidden) + `.section-title` + filet `parchment-200` courant jusqu'au bord |
| Points de conduite | `DotLeader` : filet pointillé `parchment-300` entre un libellé et sa valeur de queue (outils, code d'invitation) — réservé aux lignes d'annexes, jamais au corps des entrées |
| La porte sang | UN seul élément sang par page : ici « Ouvrir → » `blood-600` + anneau `blood-300` du médaillon sur SES personnages ; les portes du MD vers les autres fiches restent encre (flèche `ink-300` → `blood-600` au survol) ; fiches des autres joueurs SANS lien, 🔒 `ink-300` en queue avec title explicatif |
| Médaillon | portrait rond ou initiale Cinzel sur `parchment-100`, anneau 2 px — `blood-300` = ton siège, `parchment-300` sinon ; 56 px (`h-14`, portes de section I), 40 px (`h-10`, roster de section II) |
| Roster | un membre par ligne : nom + @pseudo + tampon `MD` (`blood-600` blanc) / `Joueur` (`parchment-200` / `ink-700`) ; sous chaque membre, ses personnages en médaillon 40 px + nom sur méta (verrouillé 🔒 pour les joueurs, porte encre pour le MD) ; « sans personnage » en italique `ink-400`. **Actifs d'abord** — un personnage caché (préparation secrète) descend sous les actifs et porte la pastille « Caché » (`bg-ink-100` `text-ink-600`, title explicatif) pour le MD comme pour son propriétaire (sections I et II) |
| Le pupitre (MD) | la section III cesse d'être une liste pour le MD — il y TRAVAILLE : un panneau `.card` (le monde légitime la carte au travail, cf. la scène de combat) porte les quatre instruments en grille 2×2 à filets INTERNES `parchment-200` (`overflow-hidden` sur le panneau ferme les coins) — pas des boîtes dans la boîte. Chaque tuile entière est la porte (`Instrument` : glyphe `text-2xl`, nom `font-display` semibold `ink-900`, valeur `text-xs` `ink-400` talonnée `mt-auto` — les mesures s'alignent en pied d'instrument, les tuiles d'une rangée sont de même hauteur par la grille) ; ordre = cycle de vie : 🛡 Table du MD (« Fiches · bourse · réglages »), ⚔ Combat (état vif « N rencontres · M en cours », le « M en cours » en `blood-600` — le sang ne porte que le vivant ; « Aucune rencontre » sinon ; `GET /encounters` ETag-cachée, rafraîchie par `combat:change` débouncé + resync de reconnexion), 📓 Carnet (horloge « Jour N · X quêtes »), 🎭 PNJ (« Partagées & secrètes »). Mobile 390 : la valeur se replie à deux lignes sans casser, noms sur une ligne |
| Annexes | sous le pupitre, lignes réglées compactes : Chronique (si GMA lié), Correspondance (pastille non-lus `blood-600`). Joueur : PAS de pupitre — sa fiche est l'entrée I — Combat (queue « N en cours » si son combat tourne), Chronique, PNJ en lignes calmes |
| Ligne de pied (MD) | le code d'invitation n'est ni outil ni annexe : libellé `text-xs` `ink-400` + points de conduite + `code` mono `tracking-[0.2em]` poids normal + bouton copier en pastille bordée `min-h-11` (état « Copié ✓ » passe bord et texte en sang), détachée des annexes par `pt-4` — lisible à voix haute à l'arrivée d'un joueur sans peser sur les portes de travail |

Le registre des rencontres (`CombatPage.tsx`, état liste) est la troisième
page réglée — la hiérarchie de cycle de vie remplace la hiérarchie de
fraîcheur du registre des groupes.

| Dispositif | Recette |
|---|---|
| Tête de page | « Rencontres » `font-display` centré + double règle ; méta « N rencontres au registre — N combat(s) en cours » |
| Entrée courante (combat en cours) | `py-6`, ordinal `blood-500` `text-2xl`, nom `text-2xl`, pilier « Tour N » `blood-600` mono, méta « 🔴 En cours · N combattants », roster sous filet interne comme l'entrée courante du registre des groupes |
| Entrées préparées | `py-4`, ordinal `ink-400` `text-lg`, nom `text-lg`, méta « ⚪ Préparation · N combattants », roster inline `truncate` `text-sm` `ink-500` |
| Entrées terminées (compactes) | `py-3`, ordinal `ink-300` `text-base`, nom `text-base`, méta « ⚫ Terminée · {issue} · tour N · créée {mois année} » — l'issue du combat (Victoire épique … Défaite terrible) quand le MD l'a renseignée, absente sinon (`endedMeta`, `formatCreated`, jamais « depuis ») ; PAS de roster |
| Roster | payload `EncounterSummary.roster` (API) : personnages d'abord, groupes de monstres agrégés « Nom ×N », joints par « · » |
| Tête (MD) | action fantôme « ＋ Nouvelle rencontre » sous la méta, au-dessus de la double règle — visible au chargement quelle que soit la longueur du registre, l'entrée courante reste la première ligne — ouvrant le `Modal` standard ; page vierge (MD) : chemin de création inline sous la double règle, joueur : `EmptyState` |

## Le théâtre du tour — la page Combat (`CombatPage.tsx`, état rencontre)

La scène et l'échelle : le tour en cours possède le centre, tout le champ
reste visible d'un seul regard. C'est un panneau de travail — `.card` légitime
— mais sa discipline est celle du monde : **le sang porte « maintenant +
action primaire » uniquement** (détent courant, pilier Tour, boutons
primaires) ; tous les autres états sont des marques imprimées.

| Dispositif | Recette |
|---|---|
| L'échelle d'initiative | `nav` « Ordre d'initiative » : un détent par combattant sur DEUX rangées — rangée de nom pleine largeur (numéro d'initiative mono `w-5`, marque de couleur en pastille 8 px, nom, compte de conditions en pastille orange titrée) puis `HpBar` xs dessous sur toute la largeur ; **le nom est la clé du détent, il ne cède qu'en dernier** : mobile = détent à la mesure du nom (`min-w-24 max-w-44`, une ligne, ellipse réservée aux noms de 25+ caractères — le nom entier vit dans l'aria-label et le titre de scène), desktop = colonne pleine (15 rem, ~27 caractères). Bandeau horizontal défilant épinglé `top-2` sur mobile, colonne `sticky top-3` sur desktop ; cibles ≥ 52 px |
| États du détent | courant (le groupe entier) = rempli `blood-600` texte `parchment-50` + `aria-current="true"` ; focalisé hors-tour = bordure `ink-500` sur `parchment-100` ; vaincu = nom barré + 💀 + `opacity-55` ; initiative non lancée = « — » `ink-300` |
| La scène | `article` `.card` : pilier d'état (Tour N `blood-600` mono / ⚪ Préparation / ⚫ Terminée / « Hors tour » `parchment-200`), nom `font-display` `text-2xl/3xl` (porte vers la fiche si PJ), badges Init + 🛡 CA (mono sur `parchment-100` bordé), `HpBar` md `showText` comme plus grande mesure ; monstre vu par un joueur (PV masqués) : **état apparent** — pastille de teinte (vert/jaune/orange/rouge, palier serveur jitteré) + phrase vague choisie par monstre (« En pleine forme », « Blessé », « À l'agonie »…), jamais de jauge ; combatant d'un autre joueur : rien ; conditions en pastilles orange avec durées mono |
| Strip de groupe | les membres d'un groupe en pastilles (nom + PV mono) : tape = met ce membre à la scène ; puce armée = applique les dégâts |
| Masque de nom (MD) | monstre masqué : pastille **dans le titre** `h2` (elle touche ce qu'elle cache) — repos `👁 Masquer` encre discrète (bord `parchment-300`, `text-ink-400`), masqué `🙈 Masqué` en pastille encre (`bg-ink-100` `text-ink-600`, l'idiome « Caché » du registre), tape = bascule (`aria-pressed`), le texte long vit dans title/aria ; emoji 🙈 10 px sur le détent de l'échelle (MD seulement) ; révélation à l'ajout : case « Masquer le nom aux joueurs » du modal (idiome case du modal PJ) ; côté joueur le nom ne quitte JAMAIS le serveur — l'API sert « Créature inconnue » (constant shared) au groupe entier, qui fusionne dans le roster |
| Verbes du MD | grille 2/4 colonnes, py-3 (≥ 44 px) : ⚔ Dégâts (BottomSheet dégâts/résist/soins/PV direct), ✎ Cond. (ConditionsEditor), 📜 Stats (monstre), 🎨 Marque (BottomSheet de pastilles nommées en français) ; Retirer / Retirer le groupe en `ConfirmButton` |
| Pied de scène | ▶ Tour suivant (primaire), ⏹ Fin, + Monstre, + PJ, « Puis : X (×N) » à droite en `ink-400` ; ⏹ Fin (MD) n'achève pas sur le champ : il ouvre la feuille d'issue |
| Feuille d'issue (MD) | `Modal` standard, « Issue du combat » : le nom de la rencontre en display et « · Tour N » ; grille 2×3 de tuiles `min-h-16` `rounded-xl` — libellé ink-900 sur une aide ink-400, fond `parchment-100`, filet `parchment-300` — lues de haut en bas du triomphe au désastre (Victoire épique · Victoire / Sans suite · Fuite / Défaite · Défaite terrible, l'ordre de `COMBAT_OUTCOMES`) ; UN TAP ferme le combat avec cette issue, aucune tuile n'est pressée ; au pied, fantôme pleine largeur « Terminer sans préciser » ; ✕ et Échap laissent le combat en cours ; le focus entre sur la première tuile ; en correction (« Modifier l'issue », depuis la marque) : tuile courante pressée — remplie `bg-ink-800`, l'encre, le sang est pris — et « Effacer l'issue » au pied |
| Marque d'issue (combat terminé) | pastille d'encre — `bg-ink-100` `text-ink-700`, glyphe ✎ pour le MD — À CÔTÉ du pilier « Terminée · tour N » dès que la rangée a la place (lg+), repliée dessous sinon ; pour le MD la pastille EST le contrôle (tape → feuille de correction) ; sans issue : porte fantôme « Renseigner l'issue » (MD seul) ; le joueur lit la marque, sans porte ; combat terminé VIDÉ de ses combattants : le banc vide porte le pilier « Terminée » et la marque sous son en-tête — elle y reste le seul contrôle |
| Banc de préparation | statut setup : barre d'assemblage (pilier ⚪/✅, 🎲 Tout lancer — un lancer par groupe, + Monstre, + PJ, ▶ Démarrer le combat bloqué tant qu'une initiative manque) ; saisie d'initiative sur la scène (MD : n'importe qui ; joueur : la sienne) ; banc vide = la scène porte le nom de la rencontre + pilier + `EmptyState` |
| Puce de dégâts | dock `role="status"` au-dessus de la scène : puce ⚔ N dégâts + source, ½ (aria-pressed), ✕, Échap ; armée → `ring-blood-400` + `combat-target` sur les détent et pastilles ; les lancer de dés du bloc de stats amarré alimentent la puce |
| Bloc de stats | desktop : colonne droite 340 px `sticky` (panneau amarré) ; mobile : modal ; jamais reporté d'une rencontre à l'autre |
| Disposition | desktop `lg:grid-cols-[15rem_minmax(0,1fr)_340px]` (échelle \| scène \| bloc) ; mobile : échelle horizontale puis scène |

## Le carnet du MD — la page du même nom (`DmNotebookPage.tsx`, `/party/:id/carnet`)

La quatrième page réglée, entièrement GM-only : derrière une porte d'annexes
que les joueurs ne voient pas, chaque contenu parle son dialecte natif —
le sang porte « maintenant + action primaire » (le « +1 jour », l'ordinal de
la quête courante), tout le reste est encre.

| Dispositif | Recette |
|---|---|
| La porte | ligne réglée 📓 « Carnet du MD » dans les annexes du groupe, points de conduite + **valeur de queue** « Jour 13 · 1 quête en cours » en mono (`TocLink`'s `queue` — l'idiome du code d'invitation étendu aux valeurs mesurées), rafraîchie en direct sur `campaign:change` ; invisible aux joueurs, qui voient l'état calme « réservé au MD » s'ils forcent l'URL |
| Tête de page | titre `font-display` centré + double règle (grammaire des pages-outil), méta « Jour N · saison — X quête(s) en cours » |
| Onglets internes | barre `TabButton` (souligné sang), dérivée de `?tab=`, comptes entre parenthèses ; le panneau change par `sheet-tab-swap` (clé React sur l'onglet — un mouvement par changement, jamais au rafraîchissement) |
| Onglet Calendrier | carte de travail `.card` : le jour en **grande figure** Cinzel (bouton tapable → édition inline = correction SANS archivage), « Semaine ⌈jour/7⌉ · saison » (select invisible au repos), **« +1 jour » = l'unique porte sang**, optimiste (figure + registre avancent avant le POST) ; météo = texte libre + 5 préréglages emoji (☀️🌧️🌩️❄️🌫️, police emoji forcée `.emoji-glyph`) ; **note du jour** = texte libre sous la météo, figée au registre quand le jour s'achève ; **comptes à rebours = lignes d'annexe à points de conduite** — libellé, filet pointillé, valeur `J−N` en mono (échu = « Dépassé de N j » `ink-400`, aujourd'hui = `ink-900`), ✎ édition inline, ConfirmButton × ; « Jours passés » = registre compact inversé (`Jour 12 · ⛈️ Orage` + journal en seconde ligne), retouchable inline (✎, griller météo et note retire la ligne), seuls les jours AVEC météo ou note y entrent |
| Onglet Quêtes | registre à cycle de vie, **jumelle du registre des rencontres** : en cours = ordinal `blood-500` `text-2xl` + titre `text-2xl` ; préparation = ordinaux `ink-400` ; terminées/échouées = compactes `ink-300` avec méta date (⚫ partagé, le texte distingue) ; entrée dépliable (chevron ▼) → corps markdown + pastilles de statut (chips `aria-pressed`, courante = `bg-ink-800` remplie — l'encre, le sang est pris) + verbes ✎/Confirmer ; page vierge = chemin de création inline sous l'état vide, sinon ghost « ＋ Nouvelle quête » + Modal |
| Onglet Notes | cartes `.card` triables (`SortableGrid`) + modal Édition/Aperçu + recherche — la grammaire des notes de fiche, `renderMarkdown` partagé (`src/components/markdown.ts`) |
| Onglet PNJ | la page PNJ existante incrustée (`NpcPage embedded`) — les secrets y arrivent au MD (verrou serveur : GM seul lit ET écrit `secret`) |

## Les webhooks de table — la section de l'onglet Réglages (`pages/gm/WebhooksSection.tsx` + `pages/webhooks/`)

Carte de travail de l'onglet Réglages, GM-only : **un tableau de santé calme
qui devient un établi quand on le touche**. Au repos une ligne par destination,
l'encre seule — la couleur et les verbes n'entrent qu'avec l'état qui demande
le MD. Elle vit dans la Table du MD (`/party/:id/gm?tab=settings`), entre le
renommage du groupe et la zone de danger ; le groupe n'a pas de porte.

| Dispositif | Recette |
|---|---|
| La section | carte de travail `.card p-4 space-y-3` (l'idiome de ses sœurs de Réglages) : `.section-title` « Webhooks de table », méta « N actifs sur 5 » en `ink-400 xs` — seulement sur un registre rempli (vierge, l'`EmptyState` porte seul son « Aucun webhook ») ; **« Ajouter un webhook » = `btn-ghost`** à droite de la tête — aucun sang au repos DANS la section : le « Enregistrer » du renommage porte le sang de l'onglet (la zone de danger garde le sien, en dessous) ; pied = filet `parchment-200` + **le lien vers la doc** (`WebhooksDocLink` : encre soulignée, ↗, survol sang — le dialecte des portes encre, jamais `AccentLink`) |
| États de la section | chargement = un `SkeletonRegion` (deux `SkeletonRow sm`, la méta se tait) ; erreur = `ErrorMsg` + « Réessayer » ; serveur sans destination autorisée = note calme (le nom de la variable, sans blâme), verbes grisés ; registre vierge = `EmptyState` (glyphe `signal`) — seulement la fonctionnalité serveur allumée : éteinte, la note se tient seule, sans état vide ; un 403 = une ligne « réservé au MD » (l'onglet est déjà au MD seul) |
| La ligne au repos | `button` pleine largeur `min-h-11 flex-wrap` : **disque d'état DESSINÉ** de 10 px (plein `ink-400` = saine, **creux** `ink-300` = jamais éprouvée, plein `red-700` = en échec ou révoquée, creux `orange-700` = en pause) · nom en **police de texte** semibold (jamais la police d'affichage : ses petites capitales font crier un nom du MD) + destination en mono `xs ink-500` (tronquée, `title` = l'URL) · **texte d'état** : saine = « Dernier succès · il y a 5 min » en `ink-400` — aucune pastille, rien ne clignote quand tout va bien ; jamais éprouvée = « Pas encore éprouvé » medium `ink-600` ; 1–2 échecs = la RAISON en `red-800` (« HTTP 500 », « délai dépassé ») ; 3 et plus = `Chip red` « N échecs de suite » ; révoquée = `Chip red` « Destination révoquée » ; en pause = `Chip orange soft` · chevron `▸` `ink-400` qui tourne à l'ouverture (`group-hover` encre, `motion-reduce` sans transition). **Au téléphone l'état passe sous le nom** (`order` + `basis-full`, `pl-5` aligné sur le nom) ; dès `sm` tout tient sur une ligne |
| La ligne ouverte | corps sous la ligne (`pl-5`, aligné sur le nom) : la **raison** d'abord quand il y en a une (« Dernier échec · il y a 2 min — délai dépassé », ou l'invite de la jamais éprouvée), les événements en `Chip blue soft` (tous, `title` = leur description, rangés par moment comme dans la feuille — `byMoment`), puis les verbes en `flex-wrap` : **le remède en tête et en parchemin** (`btn-secondary` : « Tester », ou « Modifier » d'une révoquée — la tester ne ferait que répéter le refus), le reste en `btn-ghost` (Modifier, Mettre en pause / Reprendre `aria-pressed`, Regénérer la clef `ConfirmButton` + indice « Clef ····abcd », **Supprimer `ConfirmButton` encre au repos, rouge armé**), « Journal des envois » en `ml-auto` |
| L'ouverture | **la ligne suit son état** : jamais éprouvée, en échec ou révoquée = ouverte TOUTE SEULE (`wantsAttention`) ; saine ou en pause = fermée. Le clic du MD tranche (`toggled`) et **une ligne sur laquelle il agit reste ouverte** (`busy` la pose) : « Tester » revenu sain ne referme pas la ligne sous sa main |
| La feuille de réglage | `Modal` du kit : nom, URL de destination (mono, `type=url`, l'indice sur l'hôte autorisé par l'administrateur), **les événements rangés par MOMENT du combat** (`EVENT_MOMENTS` : la scène s'ouvre · le tour tourne · les coups · la scène se ferme — jamais par clé), libellés de moment `xs semibold uppercase tracking-wide ink-400`, rangées de cases ≥ 44 px, trois marqueurs cochés par défaut (démarré, tour, terminé) ; **la feuille défile d'un bloc** — la liste des événements n'a pas de défilement propre, un moment ne se coupe pas sur un pli intérieur ; **barre d'action ÉPINGLÉE** au bord bas du panneau (l'idiome de `MonsterFormBar` : `sticky`, `bg-sheet`, filet `parchment-200`, « Annuler » puis l'action primaire à droite — « Enregistrer » se trouve en une seconde à toute hauteur de feuille, et la barre pose son bord sur le bord du panneau, en vol comme au bout du défilement, sans saut) ; le refus — du formulaire (« Sélectionnez au moins un événement. ») comme du serveur — se lit DANS la barre, au-dessus des verbes (`role="alert"`, `text-red-700`) — là où le regard revient du tap |
| La clef secrète | `Modal` « Clef secrète du webhook » : l'avertissement, la clef (`code` select-all), **le lien court vers les recettes de vérification**, « Copier » → « Copiée », fermeture par « J'ai conservé la clef » SEULEMENT (`lockClose` : ni croix, ni scrim, ni Échap — un secret qui ne se montre qu'une fois ne se perd pas d'un clic à côté ; « Regénérer la clef » reste la porte de secours) |
| La doc | `links.ts` → `docs/webhooks.md` du dépôt public ; jamais copiée dans l'app |

## La bourse et son changeur (`CoinPurse.tsx` / `CoinTransactionModal.tsx`, onglet Inventaire)

La bourse est une carte repliable de l'inventaire dont la grammaire est celle
des valeurs mesurées : **les figures reposent, les transactions passent par
le changeur**. La carte ne propose plus d'édition inline — le modal est
l'unique surface de gestion, et le moteur de rendu de monnaie vit dans le
partagé (`spendCoins`, casse minimale : pièces exactes d'abord, puis la plus
petite pièce suffisante est cassée en cascade PC→PA→PO→PP, l'électrum hors de
la chaîne décimale).

| Dispositif | Recette |
|---|---|
| En-tête de carte | bouton « Bourse (31 PO 5 PC) » — total PO + reliquat PC, inchangé depuis toujours (e2e y ancre l'attente) |
| Figures au repos | déplié : 5 tuiles — pastille de métal colorée (cuivre #b87333, argent #c0c0c0, électrum #a89968, or #d4af37, platine #e5e4e2) + libellé `.label`, valeur en `font-mono text-xl` encre ; spectateur (lecture seule) : figures seules, `grid-cols-2 sm:grid-cols-5`, aucune porte ni stepper |
| Les steppers rapides | − à gauche, + à droite de chaque figure (#105) — le stepper du modal posé au repos : `rounded-lg bg-parchment-200`, glyphe `text-lg`, `w-11 h-11` au pouce sur la grille 2 colonnes (`grid-cols-2 md:grid-cols-5`), `md:w-9 md:h-9` dès la rangée de 5 (la figure garde sa place) ; `active:scale-95` comme `btn-secondary`, le − se verrouille à zéro (`disabled:opacity-50`) ; tap = ±1 pièce, chiffre optimiste puis le même PATCH plein-purse que le modal ; chiffre ≥ 1000 en `text-lg` pour garder son air entre les steppers |
| Les portes | deux `btn-secondary` « ＋ Encaisser » / « − Dépenser » — le verbe est présélectionné à l'ouverture du modal |
| Le modal du changeur | `Modal` standard (feuille mobile) : fieldset de 3 chips `aria-pressed` (＋ Encaisser / − Dépenser / ✎ Corriger, active = `bg-ink-800` remplie — l'encre, le sang est pris), 5 lignes pastille + stepper − [`NumberField` mono] + (cibles 44 px) ; chaque champ porte `emptyAsZero` — **vider une dénomination la compte à 0** (le grand livre et le CTA suivent à la frappe), le « rollback au blur » du `NumberField` est faite pour les champs auto-sauvegardés, pas pour des deltas |
| Le grand livre | sous filet `parchment-200`, `aria-live="polite"` : « Bourse » (valeur réelle, encre claire) → « Après » (`font-mono font-semibold`) — **la bourse réelle détenue, jamais une conversion canonique** (32 PO · 5 PA, pas « 3 PP ») ; « Il manque X » (PO→PA→PC, jamais PE/PP) verrouille le CTA sans crier ; « Monnaie rendue — 1 PO cassée en 10 PA » en `text-xs ink-500`, encre imprimée |
| Le CTA | `btn-primary` portant le verbe ET le montant (« Dépenser 5 PA », montant mono dans le libellé) ; « Corriger » édite la bourse telle quelle (draft pré-rempli, l'ancienne édition inline) et **reste verrouillé tant que le draft ne diffère pas de la bourse** — une correction identique n'est pas une opération |
| Persistance | un seul PATCH plein-purse (`action: 'coins'` en WS), toast « Bourse mise à jour » ; l'API clampe les 5 pièces en entiers ≥ 0 (400 sur non-numérique) |

## Deux pages réglées de plus — la chronique et le courrier

Le registre des groupes, la table des matières et le registre des
rencontres ne sont plus seuls : la **chronique** (`ChroniclePage.tsx`) et
la **boîte de réception** (`MessagesInboxPage.tsx`) parlent la même
grammaire — tête centrée + double règle (`SkeletonRegister` à
l'ouverture, `register-rise` à l'arrivée), entrées `border-b
parchment-200` refermées par filet.

- **Chronique** : liste des séances (grille de cartes par style de
  résumé), vue de lecture pleine largeur `max-w-3xl` (sur-titre
  « Séance » en capitales `ink-300` + titre Cinzel), chip ambre «
  possiblement obsolète » (`soft`) quand la source l'est.
- **Courrier** : une entrée par correspondance — pastille de non-lus
  (source unique `useMessagesUnread`), dernier message en méta, « sans
  objet » en italique `ink-400` ; le fil (`MessageThread`) charge en
  `SkeletonRegion` + `SkeletonRow sm` — le dialecte fantôme d'une carte
  de fil.

## Le formulaire monstre custom — le chrome épinglé (`CustomMonstersTab.tsx`, `MonsterFormChrome.tsx`)

Le formulaire vit dans le `Modal` standard (feuille `.overlay-sheet`), mais
son contenu fait 3,6 à 4,9 hauteurs de panneau : le chrome le rend
habitables à la table — deux pièces STRICTEMENT `position: sticky` (jamais
`fixed`, jamais portal — le scroll du modal est le fourreau), posées sur
`bg-sheet` OPAQUE pour cacher ce qui défile dessous et se confondre avec le
panneau (couture ≤ ~1 % de canal, mesurée) ; leurs débords négatifs
(`-top-5` / `-bottom-5`, `-mx-5`) recouvrent le padding du panneau, le
contenu ne luit jamais dans les bandes.

| Dispositif | Recette |
|---|---|
| Index de sections (`MonsterFormNav`) | épinglé EN HAUT : les douze sections en puces HORIZONTALES défilantes (`overscroll-x-contain`, `no-scrollbar` — une puce coupée au bord droit est l'invite à balayer ; aucun scroll vertical). La peau est CELLE des puces du formulaire (`ToggleChip` au repos) — une seule peau de puce, jamais deux ; le contrat « ceci est une navigation » se lit sur la PLACE : une bande épinglée sous le titre, aux noms de sections, au-dessus du premier champ — les vraies entrées ne vivent jamais dans une bande. Un tap SAUTE à la section (`scroll-padding` posé par le chrome, le titre visé atterrit sous la bande) ; « Défenses » ouvre la divulgation AVANT de sauter |
| Barre d'action (`MonsterFormBar`) | épinglée EN BAS, `order-last` du conteneur de tout le contenu (un sticky ne quitte jamais sa boîte de mise en page) alors que son ordre DOM la place AVANT l'aperçu — Tab atteint Enregistrer avant les dés de l'aperçu. Annuler fantôme + primaire sang (« ＋ Ajouter au bestiaire » / « Enregistrer ») |
| La ligne « À corriger : … » | dans la barre, `role="status"` : le PREMIER champ fautif seulement (l'ordre du DOM : nom, CA, PV, dés, légendaires, puis les six caractéristiques — une frappe n'annonce pas toute la liste), un tap porte au champ (saut + focus) ; une erreur API la REMPLACE (`role="alert"`, une chose à la fois) |
| Divulgation « Défenses » | UNE `<details>` — l'idiome `FeatureRollWidget` (chevron ▸ qui tourne, `summary` 44 px). Le résumé fermé RECALCULE ce qui est posé (« Résistances aux dégâts : feu, froid · … »), « Aucune » sinon — rien de posé ne devient invisible. La rangée fermée porte la peau des rangées tapables des feuilles (filet `parchment-300`, lavis `parchment-50`, survol `parchment-100`) : sur un résumé de trois lignes, le seul chevron se noyait dans la prose |
| Aperçu (`MonsterStatBlock` `variant="panel"`) | la vraie fiche dérivée du draft, repliable (pied de modal), SANS scroll imbriqué — le bloc vit dans LE scroll du modal |

## Le splash « encre vivante » (`index.html`, premier lancement)

La première peinture de l'app est un document, pas un écran de
chargement : parchemin + halos de body, sceau officiel (jumeau inline
d'`icon-seal.svg`), wordmark « TABLE SYNC » en Cinzel révélé par balayage
d'encre, double règle, poussières d'or. Le splash vit entièrement dans
`index.html` — zéro dépendance au bundle (styles inline, peints avant le
téléchargement du module) ; `main.tsx` le retire après le premier rendu
React (fondu `ts-splash--out`, plancher 1 750 ms). **Il suit le mode** :
sous `ts-dark` (classe posée AVANT la première peinture — le cuir sombre
est le premier pixel servi, plus d'éclat de parchemin dans un salon
tamisé), mêmes keyframes, seule la lumière change — cuir + halos de
bougie, wordmark crème, filets `parchment-400/300` bougie, rideau cuir ;
le sceau GARDE son disque blanc : à la bougie, c'est le médaillon
éclairé de la scène, et l'anneau de braise y trouve enfin sa lumière.

Ses règles, à réutiliser pour toute animation hors React :

- **Convention d'états** : chaque propriété vit à sa valeur FINALE par
  défaut et les keyframes n'entrent DEPUIS l'invisible que sous
  `prefers-reduced-motion: no-preference` — reduced (ou un moteur sans
  animation) pose la page gravée, immobile, sans cas spécifique.
- **Compositor seul** : seules des propriétés transform/opacity bougent
  (vieille tablette oblige).
- **Une seule chorégraphie par session** : un script inline pose
  `html.ts-calm` quand `sessionStorage['ts-splash-played']` existe — un
  rafraîchissement saute le splash ENTIEREMENT, l'app peint directement
  (une PWA relancée ouvre une nouvelle session → la gravure rejoue).

**Couverture de l'écran de table.** Ce même nœud sert d'état de repos à
l'écran de table — `cover.ts` le réclame, le clone, le rejoue et l'inverse
(voir « L'écran de table » ci-après). La gravure, elle, n'a pas bougé d'un
pixel — mais la couverture respire : voir REPOS ci-après.

## L'écran de table — le combat tourné vers la table (`pages/table/`, `/party/:id/combat/table`)

Une tablette posée une fois face aux joueurs, connectée en tant que MD, et
que plus personne ne touche : chaque combat suit, tout seul. Trois
moments — le repos, le combat, et le verdict entre eux —, une même gravure.

**REPOS — la couverture, qui respire.** Pas de combat en cours : l'écran
montre le splash « encre vivante » (le nœud du boot, que `cover.ts`
réclame, ou un clone après un combat), ses couches vivantes continues —
comète, runes, poussières — comme au premier lancement, ET un champ de
poussières d'or qui lui est propre (`breathe` dans `cover.ts`, la classe
`tmote--idle`) : dix à trente suivant la surface du cadre, DERRIÈRE le sceau
et le wordmark, qui montent lentement (120–420 px en 14–32 s) en se
balançant (±8–18 px, 4,5–8 s) et en scintillant (2,8–6 s) — trois périodes
incommensurables par poussière, le champ ne se répète jamais à l'œil ; une
sur cinq est PROCHE (9–14 px, plus douce, plus vive : de la profondeur).
Chacune s'efface en haut de sa course et renaît à sa place ; une
constellation nouvelle à chaque repos. L'or suit le thème (`gold-600`, un
halo taillé dans `gold-400` : or profond sur le parchemin — un éclat pâle
s'y perd —, or nourri à la bougie). La gravure du boot reste intacte : ses
six poussières sont menues, et le champ ne vit que sur la couverture. Une
ligne d'encre sous la double règle, seulement quand le MD doit la lire :
réseau coupé (serif de la gravure, largeur bornée à 42rem et lignes
équilibrées ; `role="status"` — et le sceau se tait alors, `aria-hidden`).

**COMBAT — trois camps sous un bandeau nuit.** L'écran range le combat en
trois régions : **les héros** (gauche), **l'ordre du tour** (centre),
**les adversaires** (droite) — le champ de bataille partagé entre la
table et l'écran, l'ordre circulaire en colonne vertébrale. Le nom du
combattant courant ouvre le combat EN GRAND (`--t-turn`, 4.75rem, Cinzel
600, centré au-dessus des colonnes, ajusté à sa longueur pour tenir sur une
ligne), et QUI VIENT ENSUITE se lit sous lui (« — ENSUITE » puis le nom,
`--t-next` 2rem, `ink-600`) : le suivant prépare son tour. La scène
n'accueille ce bloc que si le combat tient ENTIER (aucune colonne ne
défile) avec 32 px d'air au moins ; sinon il cède PAR ORDRE DE SACRIFICE —
la ligne « Ensuite » se retire (le suivant reste marqué dans son camp et
dans la colonne du tour), le nom descend d'un cran (`--t-turn-petit`,
3.25rem, `data-size='petit'`), puis sort du flux (`data-out`) et le combat
recentre. Le nom en grand est ce que la table lit en premier : il reste
tant qu'il peut. Et sa décision ne dépend jamais de QUI joue — la hauteur
du combat est la même d'un tour à l'autre (voir les trois règles plus
bas) : le nom ne s'efface pas parce qu'un joueur vient de prendre son
tour. En portrait (colonnes empilées), il est toujours hors du flux.

- **Le bandeau** (`night-900`) : nom de la rencontre à gauche en
  `kiosk-band`, « Tour N » à droite en `kiosk-figure` — l'unique endroit
  du combat où le mot s'écrit en entier. La note d'état y vit à voix basse
  mais lisible depuis la place du MD (sans 0.95rem, à droite sous le tour :
  « Hors ligne » et son point rouge — celui de l'indicateur de synchro de
  l'app) ; en écran étroit elle descend sous le nom, elle ne le presse
  jamais.
- **Les cartes** : nom en Cinzel à `--t-name`, initiative en mono, puis la
  vie telle que la table la lit — chiffres et `HpBar` md pour un
  personnage, UNE formule d'état apparent (point coloré + italique) pour
  un monstre ; conditions en pastilles (`orange-100` / `orange-700`,
  bougie comprise) avec leur durée restante. « À terre — jets de
  sauvegarde » pèse son poids (pastille grasse `red-100` / `red-700`) : un
  héros tombé est CE que la table doit voir. Le compte d'un groupe (« ×2 »)
  suit le nom sur sa ligne, plus petit, en encre discrète — et reste en
  bout de ligne, toujours lisible, quand le nom rétrécit ou défile.
- **La colonne du tour** : un créneau par combattant ou par groupe de
  monstres, dans l'ordre circulaire (`circularTurnOrder`, partagé avec
  `InitiativeStrip`) — le courant en tête, un filet « Tour N+1 » là où
  l'ordre s'enroule, les déjà servis en encre pâle. Le créneau courant est
  une pilule nuit (`kiosk-band`). L'ordre se lit à l'initiative : le
  serveur range les vaincus en fin de liste, l'écran les rend à leur rang —
  un groupe à moitié tombé reste UN créneau (« Créature inconnue ×3 ») du
  côté du filet où il a joué ; un vaincu seul se lit servi après le filet
  s'il avait joué, barré avant sinon.
- **Le repère d'une ligne** (`RowMark`) : un trait puis le mot en
  capitales espacées — « En jeu » (`red-700`) sur la carte du combattant
  courant, « Ensuite » (`ink-600`) sur la carte du suivant dans son camp
  (bordure d'encre `ink-400`, aucun fond) comme sur son créneau dans la
  colonne du tour. Sur une carte, le repère est posé À CHEVAL sur le bord
  supérieur — une légende dans le trait, sur le fond du parchemin : il ne
  prend AUCUNE hauteur. Dans la colonne du tour, l'air au-dessus du créneau
  suivant est une MARGE, jamais un remplissage : son texte ne bouge pas
  d'un poil quand le repère s'y pose. La carte courante porte en plus la
  teinte sang (`blood-50`, bordure `blood-300`) : l'unique sang de l'écran.
- **Un nom ne se tronque jamais — et tient sur UNE ligne** : la place
  verticale est au nom de qui joue, en grand. Trop long pour sa colonne,
  il rétrécit jusqu'au plancher de son étage (`--t-name-floor`, la taille
  du palier dense — elle se lit à la même distance) ; au-delà, il DÉFILE
  (`fitLine.ts`) : lecture du début, voyage, lecture de la fin, retour. Il
  rétrécit DANS sa ligne, qui garde toujours la hauteur de l'étage : une
  carte à nom long n'est pas plus courte qu'une autre. « Créature
  inconnue ×2 » est l'étiquette la plus lue d'un écran public : elle
  s'ajuste sans défilement dès qu'elle peut (rétrécit de 3 % sur une
  tablette de 1180 px). Sous `prefers-reduced-motion`, rien ne rétrécit ni
  ne défile : le nom se replie, lignes équilibrées.
- **La hauteur du combat ne doit rien à qui joue** — trois règles, et le
  nom en grand reste : les repères de cartes n'ont pas de hauteur (ci-dessus) ;
  la place du filet « Tour N+1 » est RÉSERVÉE tant qu'il n'est pas posé (un
  créneau vide en queue de file, `.table-spine-void` — il arrive au premier
  passage de tour, et la colonne ne grandit pas d'un bloc ce tour-là) ; la
  colonne du tour est une FILE (flex) : les marges d'un créneau n'y
  s'effondrent jamais sur celles de son voisin, l'air du créneau suivant se
  somme à celle du filet au lieu de s'y confondre.
- **Un groupe masqué ne répète pas son nom** : la carte dit « Créature
  inconnue ×2 », chaque membre n'est qu'un numéro (le rang d'insertion,
  celui du traqueur du MD) suivi de son état ; un vaincu lit « 1 · vaincu ».
- **Cadre** : la scène centre les trois camps dans l'écran (marges
  automatiques — un combat plus haut que le cadre reprend le défilement
  par colonne, têtes en place ; le combattant courant ET son suivant y
  sont gardés en vue, d'un même regard quand la colonne les tient
  ensemble, et une colonne ne défile que si elle DÉBORDE vraiment, lu sur
  la mise en page). Un camp VIDE — duel entre personnages, embuscade sans
  héros — ne laisse pas un tiers blanc : les colonnes restantes se
  serrent au centre, à la largeur qu'elles avaient (`tableCamps`,
  `data-camps`). Portrait ou moins de 900 px : la colonne du tour d'abord,
  puis les camps, défilement revenu — mais la page ne défile jamais
  d'elle-même.

**LE VERDICT — l'issue du combat, prononcée à la table.** Le combat que
l'écran MONTRAIT se termine (le MD choisit son issue sur son portable) : la
table lit sa sentence avant que la couverture ne se repose. Le combat se
FIGE tel que l'écran l'a montré — le sang se retire des cartes, le nom de
qui jouait se retire avec l'encre de la couverture —, le plateau S'EN VA EN
LUMIÈRE (chaque rangée s'efface en rendant son encre à une toile,
`src/pages/table/verdict/cloth.ts`), et l'issue S'ÉCRIT sur la page entière avec les gestes
de la couverture : LE MOT (le libellé de l'issue, en Cinzel, jusqu'à
7,5rem, une seule ligne), son filet, et la ligne serif de l'aide de l'issue
(1,75rem — elle se lit du fond de la table). Puis la page se referme (le
retrait du splash de boot) et la couverture se repose.

- **Une phrase, six tons (`src/pages/table/verdict/grammar.ts`).** Un seul moteur lit des
  PARTITIONS : ce qui distingue une issue est une donnée, la cohérence une
  structure. Le SENS suit la polarité — le mot MONTE pour une victoire
  (l'encre le balaie de gauche à droite), se pose d'un trait sans suite,
  glisse depuis la droite pour la fuite, TOMBE pour une défaite (de plus
  haut, plus lourd, pour le désastre). Le POIDS suit le cran : l'encre pour
  les issues simples, un accent sur les deux bouts de la gamme. Le filet
  qui suit le mot est la PONCTUATION : dessous (affirmé — la victoire),
  autour (le triomphe : un anneau de braise se trace et se referme en haut,
  un éclat le traverse), dessus (il y pend — la défaite), interrompu (deux
  segments qui partent des bords SANS se joindre — sans suite), filant (il
  s'éteint à droite, la traîne de ce qui s'en va — la fuite), refermé (un
  filet À L'ENCRE sous la phrase, tracé après elle — le désastre laisse une
  marque). Le DÉPART du plateau : en fondu d'une pièce (sans suite), rangée
  après rangée DU BAS VERS LE HAUT (ce qui a gagné se soulève), DE HAUT EN
  BAS (ce qui a cédé se pose), d'un seul glissement à gauche — la colonne
  des héros la première, deux fois plus loin (la fuite).
- **La toile.** La matière du départ : rien, ou des lueurs nées de l'encre
  de chaque rangée, qui partent dans le sens du départ — l'or MONTE pour le
  seul triomphe (`gold-updraft`), la braise TOMBE et refroidit pour la
  défaite (`ember-fall`), jusqu'à l'encre pour le désastre (`ink-fall`, une
  pluie plus forte). Les teintes sont celles des poussières du splash ; à la
  bougie elles s'additionnent. Plafonnée (240 lueurs, DPR 2) : la tablette
  posée au bord de la table tient son rythme. Le sang se retire avec le
  dernier tour et n'entre jamais dans un verdict.
- **Le temps de lecture court depuis que la phrase est POSÉE** (`composedAt`
  — le mot, son filet, sa ligne, et l'anneau ou le filet refermé quand il y
  en a un) : 2,2 s pour les deux bouts, 1,8 s pour les issues simples, 1,5 s
  pour la plus calme — la table a le temps de la lire, au fond comme au
  premier rang.
- **Les règles de la décision (`src/pages/table/verdict/model.ts`, pure).** Seul le combat
  que l'écran MONTRAIT se prononce — la liste des rencontres ou le détail,
  le premier venu, confirme la fin. `ended_at` fait la part des choses :
  une clôture se prononce encore 90 s (un événement manqué, rattrapé par la
  sonde, arrive en retard mais il est vrai), une tablette qui se réveille
  une demi-heure plus tard ne rejoue rien, une clôture sans date ne se
  prononce jamais. Une issue nulle ne prononce pas de mot : l'écran referme
  le combat sans verdict (le pont). Une CORRECTION de l'issue, une seconde
  clôture, font chacun un autre verdict — le même ne se prononce jamais deux
  fois. Un combat qui reprend l'écran referme le verdict vite. Une
  correction se prononce même tombée pendant la fermeture : le verdict repart
  de la phrase, la page revient — et le plateau, lui, ne revient pas : son
  départ s'est joué une fois, à la pose du verdict. La décision se prend
  pendant le rendu : l'écran ne passe jamais par la couverture entre la
  dernière relève et son verdict.
- **La voix (`turnSound.ts` pour les notes, `voice.ts` pour les timbres).**
  Un motif par issue, synthétisé — aucun fichier à livrer : ce qui monte a
  gagné, ce qui descend a cédé. L'arpège majeur du triomphe (cors, timbale,
  bourdon de quinte, accord tenu qui enfle, un éclat de cloche), sa forme
  brève pour la victoire ; deux coups bouchés, à sec, pour sans suite ; une
  seconde qui monte et FILE pour la fuite ; l'arpège renversé pour la
  défaite, la timbale plus lourde ; et pour le désastre l'arpège du triomphe
  renversé de haut en bas, sur un bourdon mineur, qui ATterrit en accord
  mineur tenu. Une salle de pierre, engendrée, fait le lointain. Épique
  sans être fort : −15 LUFS pour les deux bouts, −20 pour les issues
  simples, −23 pour la plus calme (crête −5 dB) — la tablette vit à côté de
  la table, pas sur l'estrade. Le pont se tait. Chaque motif a sa propre
  voix : une correction de l'issue le tait pendant que l'autre prend la
  suite, un combat qui reprend l'écran le coupe avec le verdict — le son ne
  joue jamais sur le combat revenu —, et une clôture naturelle le laisse
  finir. Sur une tablette laissée sans interaction, le navigateur peut
  garder le son suspendu : silence jusqu'au premier tap, jamais un plantage.
- **Réduit** : sous `prefers-reduced-motion`, le verdict est écrit d'une
  pièce — mêmes temps de lecture (la phrase y est posée dès l'origine, rien
  n'y attend un geste), aucun geste, ni toile ni éclat — et la couverture ne
  sème rien.

**Rédaction.** Le MD y lit SA rencontre comme la table : le détail arrive
en `?view=table` (monstres rédigés côté serveur — nom masqué, vie → état
apparent —, personnages entiers), et la liste que l'écran sonde arrive
sans son roster. Un nom masqué ne quitte jamais le serveur vers l'écran
tourné vers les joueurs ; à l'écrit, un groupe se lit « Créature inconnue
×2 », à l'oreille le créneau dit son effectif (« groupe de 2 »,
`useSlotName`). Dans une interface en anglais, l'écran le dit dans sa
langue (« Unknown creature », `useCombatantName`), les états aussi
(`conditionLabel`). Joueur simple : état calme « réservé au MD », jamais
de couverture.

**L'écran reste allumé** tant qu'il est visible (Wake Lock API,
`useWakeLock`), redemandé au retour du premier plan — en silence, sans
note à l'écran si le navigateur le refuse.

## Motion

Une seule courbe de sortie : `cubic-bezier(0.16, 1, 0.3, 1)`. Entrées courtes
(0.2–0.45 s), un moment signé par surface (dock, étendard de tour,
sheet-up, sheet-rise, register-rise, stage-swap). L'état « À toi de jouer »
parle en deux temps : L'ÉTENDARD — la carte sang se déroule en montant
depuis le dock (`.combat-turn-banner`, clip-path ancré au bord inférieur,
0,45 s), le titre se tamponne derrière (`.combat-turn-stamp`, échelle
1,35→0,97→1) comme un sceau qui frappe la bannière ; LA BANDE desktop,
persistante, prend une pose de frappe (`turn-strike`) — puis LE BATTEMENT :
le porteur vivant (carte mobile, bande desktop) porte LE GLOW DU HUB EN
PERMANENCE (valeurs exactes du bouton central du dock, anneau statique) et
chaque temps du cœur EMBRASE cette même empreinte (pseudo-élément dédié,
même géométrie, plus dense — jamais plus grand que le hub), lub-dub 1,5 s.
Le bouton « J'ai fini mon tour » reçoit de temps en temps un balayage de
lumière parchemin (`.btn-sheen`, cycle 7,5 s). Le dock ne bat pas (boutons
sous le pouce) — halo pulsé classique seul. Vibration cardiaque
`[70, 100, 160]` à l'instant du changement de tour. Tout est
transform/opacity (le clip-path du déroulé est un one-shot court sur un
petit élément), tout est coupé sous prefers-reduced-motion. Le
registre arrive par `.register-rise` :
montée de 12 px + fondu, 0.35 s, remplissage `backwards`, stagger inline plafonné
(≤ 5 blocs × 60 ms) — les entrées se posent sous la règle de tête l'une après
l'autre, puis plus rien ne bouge. Le théâtre du tour change de combattant par
`.stage-swap` : montée de 8 px + fondu, 0.25 s, clé React sur le combattant
focalisé — un seul moment par tour, rien d'autre ne bouge dans le combat.
La fiche de personnage s'ouvre par `.sheet-rise` : le bandeau d'état monte de
12 px + fondu (0.35 s) et la barre d'onglets desktop se pose 60 ms derrière
lui — l'appareil d'identité d'abord, le contenu ensuite ; changer d'onglet
fait monter le panneau par `.sheet-tab-swap` (8 px, 0.25 s, clé React sur
l'onglet actif — un mouvement par changement, jamais au rafraîchissement des
données).
Sur la fiche, la ligne Agir (ou l'appel
d'initiative) monte par `.band-rise` (6 px + fondu, 0.2 s) à l'instant où le
tour devient tien ; le jumeau épinglé descend par `.band-drop` (−8 px, 0.2 s,
transform seul — jamais de changement de hauteur dans le flux au défilement).
La visionneuse d'illustrations (`ItemImageViewer`) a son unique moment :
fondu du fond + l'image qui se pose de 0.96 à 1 (`.viewer-enter` /
`.viewer-image-enter`) — le zoom, lui, n'anime JAMAIS (outil de lecture).
Le PNJ et les grilles de cartes arrivent par UN `register-rise` sur le
conteneur (le montage ne joue qu'une fois), pas un par carte.
L'écran de table a TROIS moments, et rien d'autre. **La relève de la
couverture** : un combat démarre → la gravure se joue À L'ENDROIT
(0 → 1,15 s — l'encre du wordmark se retire, la double règle se referme,
l'anneau de braise se dé-trace, le halo s'éteint, le tampon se soulève en
dernier) pendant que le combat, déjà rangé dessous, apparaît au travers du
parchemin qui fond ; le combat se termine → LE VERDICT se prononce sur le
combat figé, puis la couverture se repose par la chorégraphie d'entrée du
boot. Les entrées one-shot sont COUPÉES puis relancées en `reverse`
(`cover.ts`) — un simple changement de délai ne relance pas une animation
finie partout —, les couches vivantes gardent leur animation et s'apaisent
par opacité. **Le verdict** : le nom de qui jouait se retire par l'encre de
la couverture (450 ms), le plateau s'en va rangée après rangée dans le sens
de son départ (chaque rangée 520 ms, une fenêtre de 550 ms PARTAGÉE par les
trois camps — un combat dense ne prend pas plus de temps, les camps finissent
ensemble), le mot s'écrit par le balayage d'encre du splash (650 ms) en
voyageant selon sa polarité, son filet se trace, la ligne serif se pose ;
l'anneau du triomphe se trace en 550 ms, le filet refermé du désastre attend
la ligne. La page fond pour se refermer (600 ms — 350 ms quand un combat la
reprend), et le motif sonore part quand le mot s'écrit. Au repos, **la
couverture respire** : trois animations compositor par poussière (`translate`
et `opacity` pour la montée et son fondu, `transform` pour le balancement,
`scale` pour le scintillement), des périodes incommensurables — le champ ne
se répète jamais à l'œil. **Le passage de tour — LA RELÈVE**
(`TableSpine`), le même geste que le rail de la fiche : UN créneau voyage
le premier, celui qui traverse la file — soulevé en pilule nuit au-dessus
du rang (520 ms), il occulte proprement la file qu'il traverse, puis se
pose et S'ÉTEINT : teintes et taille fondent ensemble (260 ms — la pilule
se dégonfle en créneau servi). PUIS la file cascade d'une place, de la
tête vers la queue (420 ms, départ 220 ms, écart 45 ms plafonné à 6,
remplissage `backwards`). Le filet « Tour N+1 » est DE la file : il
glisse avec ses voisins. Ce qui n'a pas d'ancienne place — un renfort, un
filet qui se pose, la marque « Ensuite » — ne se montre qu'une fois les
créneaux voisins rangés (120 ms après leur départ, fondu 200 ms).
**La scène glisse au lieu de sauter** (`motion.ts`, `useSceneGlide`) :
une carte qui gagne ou perd une ligne — une pastille qui expire, un état
qui s'allonge — déplace les cartes du dessous et recentre le bloc entier ;
les unes et l'autre glissent (420 ms) au lieu de sauter d'une image à
l'autre. Le bloc « à qui le tour » fait UN avec elle : la ligne « Ensuite »
qui se retire ou revient, le nom qui descend d'un cran glissent du même
mouvement — et ne changent d'état que quand la place manque vraiment (la
hauteur du combat ne varie plus avec qui joue). **Le nom qui défile**
(`fitLine.ts`) : lecture du début (2,4 s), voyage (38 px/s, entre 1,4 et
7 s), lecture de la fin (1,8 s), retour. WAAPI, jamais une animation CSS
sur un créneau ; les keyframes sont posées en LINÉAIRE, leurs positions à
la main (un easing par keyframe combiné aux offsets explicites fausse le
découpage des segments dans Chromium). Le bord d'où le texte sort se fond
(`mask-image`) — le bord d'arrivée reste net, le début du nom s'y lit
entier. Un nom hors du cadre se met en pause (rien ne bouge que l'œil ne
voit pas). Les places se lisent toujours sur la
MISE EN PAGE, RELATIVE AU PARENT (un ancêtre qui prend une transform
devient l'`offsetParent` de tout ce qu'il porte) : un rendu qui ne
déplace rien n'interrompt jamais un mouvement en cours, et la pilule en
vol ne change pas de boîte (un soin qui tombe pendant le vol ne le
coupe pas). Aucune animation CSS sur les créneaux, un nouveau combat
arrive sans glissement.
Tout est coupé sous
`prefers-reduced-motion: reduce`, avec un état statique lisible quand le
mouvement porte l'information (anneau « à toi de jouer » sans animation,
couverture de l'écran de table retirée sans chorégraphie, verdict de
l'écran de table écrit d'une pièce — mêmes temps de lecture, aucun geste).

## Accessibilité

Cibles tactiles ≥ 44px, focus visible, `aria-label` français nommant l'action
(« Retirer Aldric du combat », pas « supprimer »). Les ornements purement
décoratifs — filets du registre, ordinaux romains — sont `aria-hidden`.
Barres = `progressbar`
avec `aria-valuetext` en français (« 8/20 PV », « 0.0 kg sur 120 kg »).
Dialogues = `role="dialog"` + `aria-modal` + Échap.
L'écran de table s'écoute autant qu'il se lit : chaque région est nommée,
le bandeau porte un résumé `aria-live` (« Au tour de X. Ensuite Y. Tour
N. »), chaque créneau déclare son verbal en sr-only et le courant porte
`aria-current` — doublé par la teinte, jamais porté par elle seul. Le
verdict, lui, est muet pour les lecteurs d'écran (`aria-hidden` : un mot
qui voyage ne s'entend pas) : c'est le résumé du bandeau qui dit l'issue
(« Le combat est terminé : Victoire épique. »), ou la fin sans issue
(« Le combat est terminé. ») — le pont compris. Le combat figé sous le
verdict ne dit plus « En jeu » ni « Ensuite » : ses repères, retirés, sont
`aria-hidden`.
