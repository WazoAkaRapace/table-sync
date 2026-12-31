/**
 * Manifeste du périmètre E2E — CE que chaque spec exerce (e2e/scope/).
 *
 * Une spec ne déclare que ses RACINES ; e2e/scope/select.ts en fait un
 * ensemble de fichiers (fermeture transitive des imports — graph.ts, plus
 * l'axe web → API : les routes qu'appellent ces fichiers) :
 *  - `sheet` : onglets de la fiche (relatifs à apps/web/src) → + le CHROME de
 *    la fiche (fermeture STATIQUE de pages/CharacterInventoryPage.tsx, tous
 *    ses onglets moins ceux-ci : bandeau d'état, rail d'initiative, barre
 *    d'onglets, dock, bourse, visionneuse d'illustration…) ;
 *  - `gm` : onglets du pupitre du MD (relatifs à apps/web/src) → + le chrome
 *    du pupitre (pages/GmDashboardPage.tsx moins ses onglets) ;
 *  - `web` : pages et composants hors fiche (relatifs à apps/web/src) ;
 *  - `api` : fichiers de routes (relatifs à apps/api/src/routes) ;
 *  - `files` : fichiers sans import (relatifs à la racine du repo) ;
 *  - `requires` : specs dont celle-ci attend les effets de bord SUR LA BASE
 *    PARTAGÉE (une seule stack, workers: 1). Vide aujourd'hui : chaque spec
 *    réarme son état d'entrée (rencontre dédiée, remise au seed, API de
 *    normalisation) — une sélection ne RETIRE que des specs, jamais n'en
 *    réordonne, donc un sous-ensemble reste sain. Le jour où une spec a
 *    besoin qu'une autre ait TOURNÉ, déclarez-le ici : elle sera jouée avec.
 *
 * Le chrome de l'APPLICATION (main.tsx, App.tsx : en-tête, synchronisation,
 *   garde-fous d'erreur — et les routes qu'il appelle sur toute page : la
 *   session, la fiche du bandeau de concentration) est rendu sur toute page →
 *   déclencheur global, dérivé du code. Ce qu'App MONTE sans en être fait (les widgets ci-dessous) a sa
 *   propre spec et sa propre racine : un correctif du popup de nouveautés ne
 *   joue pas 48 specs.
 *
 * Pour ajouter une spec (scripts/test-e2e-scope.ts le rappelle) : une entrée
 * ICI, avec pour racines ce qu'elle ouvre et pilote réellement. Une racine
 * égale à l'entrée d'un shell (la fiche, le pupitre) dit « son chrome, PAS
 * ses onglets » — l'onglet Inventaire vit dans le shell de la fiche.
 *
 * Inventaire 2026-12 (lecture intégrale des 48 specs, une par une) : aucune
 * précondition inter-specs dure ; combat-state.ts `ensureKaelTurn` part de
 * n'importe quel état laissé ; les remises au seed (spell-effects → spells,
 * gm-rename-party → navigation) ne sont que des FAVEURS — sans la spec qui
 * les accorde, l'état est déjà celui du seed. Vérifié ensuite en jouant
 * chacune SEULE par la vraie machinerie (règle 1 : son fichier « modifié ») :
 * 48 sur 48 vertes. Une spec neuve doit en faire autant — s'appuyer sur le
 * passage d'une autre, c'est réintroduire un `requires`.
 */
export interface SpecScope {
  sheet?: string[];
  gm?: string[];
  web?: string[];
  api?: string[];
  files?: string[];
  requires?: string[];
}

/** Un shell : des entrées qui MONTE(nt) des fonctionnalités sans être faites d'elles. */
export interface Shell {
  /** Fichiers du shell (relatifs à la racine du repo). */
  entries: string[];
  /** Ce qu'il monte (relatif à apps/web/src) : racines de specs à part entière. */
  mounted: string[];
}

export interface Manifest {
  /** Les shells dont le chrome est dérivé. `app` : rendu sur toute page (global). */
  shell: { app: Shell; sheet: Shell; gm: Shell };
  /** Specs → racines. Absente du manifeste = jouée à chaque tir périmétré. */
  scopes: Record<string, SpecScope>;
  /** Déclencheurs de la suite ENTIÈRE — première règle qui matche, [glob, raison]. */
  global: [string, string][];
  /** Fichiers sans aucun effet sur la suite. */
  ignorable: string[];
  /**
   * Fichiers de code qu'AUCUNE spec n'exerce : un changement les concernant
   * joue la suite entière (défaut) — les déclarer ici rend ce fait visible et
   * versionné. Ratchet : retirez une entrée dès qu'une spec la couvre.
   */
  knownUncovered: string[];
}

const WEB = 'apps/web/src';

/** Raccourcis de lecture (les clés restent des chemins relatifs explicites). */
const SHELL = 'pages/CharacterInventoryPage.tsx'; // onglet Inventaire + chrome de fiche
const SURVIE = 'pages/character/SurvivalPanel.tsx';
const SORTS = 'pages/CharacterSpellsTab.tsx';
const TRAITS = 'pages/CharacterFeaturesTab.tsx';
const COMBAT_API = 'combat/index.ts';

export const MANIFEST: Manifest = {
  shell: {
    app: {
      entries: [`${WEB}/main.tsx`, `${WEB}/App.tsx`],
      // Widgets qu'App MONTE : chacun a sa spec et sa racine. Le reste des
      // imports statiques d'App reste global (en-tête, synchronisation,
      // garde-fous d'erreur, dock, polices) — rendu ou chargé sur toute page.
      mounted: [
        'CampaignDayChip.tsx',
        'components/ChangelogPopup.tsx',
        'components/CombatWidget.tsx',
        'components/IOSViewportAnchor.tsx',
        'components/MessageAlert.tsx',
        'components/OfflineBanner.tsx',
        'components/UpdateBanner.tsx',
        'useWakeLock.ts',
      ],
    },
    sheet: {
      entries: [`${WEB}/pages/CharacterInventoryPage.tsx`],
      mounted: [
        'pages/CharacterStatsTab.tsx',
        'pages/CharacterSkillsTab.tsx',
        'pages/CharacterSpellsTab.tsx',
        'pages/CharacterFeaturesTab.tsx',
        'pages/CharacterDescriptionTab.tsx',
        'pages/CharacterNotesTab.tsx',
        'pages/CharacterMessagesTab.tsx',
        'pages/NpcPage.tsx',
        'pages/character/SurvivalPanel.tsx',
        'pages/character/WeekCalendar.tsx',
      ],
    },
    gm: {
      entries: [`${WEB}/pages/GmDashboardPage.tsx`],
      mounted: [
        'pages/gm/CustomItemsTab.tsx',
        'pages/gm/CustomMonstersTab.tsx',
        'pages/gm/CustomSpellsTab.tsx',
        'pages/gm/WebhooksSection.tsx',
        'components/GmaAssistantTab.tsx',
      ],
    },
  },

  scopes: {
    // — Authentification, session, pages publiques —
    'auth.spec.ts': {
      web: ['pages/LoginPage.tsx', 'pages/PartiesPage.tsx'],
      api: ['auth.ts', 'parties.ts'],
    },
    'auth-refresh.spec.ts': {
      web: ['pages/LoginPage.tsx', 'pages/PartiesPage.tsx'],
      api: ['auth.ts'],
    },
    'ws-rejected-token.spec.ts': {
      web: ['pages/LoginPage.tsx', 'pages/PartiesPage.tsx'],
      api: ['auth.ts'],
    },
    'password-reset.spec.ts': {
      web: [
        'pages/ForgotPasswordPage.tsx',
        'pages/ResetPasswordPage.tsx',
        'pages/LoginPage.tsx',
        'pages/PartiesPage.tsx',
      ],
      api: ['auth.ts'],
    },
    'verify-email.spec.ts': {
      web: ['pages/VerifyEmailPage.tsx', 'pages/AccountPage.tsx'],
      api: ['auth.ts'],
    },

    // — Coquille de l'application —
    'browser-gate.spec.ts': { web: ['pages/LoginPage.tsx'] }, // index.html : global
    'navigation.spec.ts': {
      sheet: [SURVIE],
      web: ['pages/PartiesPage.tsx', 'pages/PartyPage.tsx', 'pages/LoginPage.tsx'],
      api: ['parties.ts', 'characters/sheet.ts', 'inventory/index.ts'],
    },
    'viewports.spec.ts': {
      sheet: [SURVIE],
      web: ['pages/LoginPage.tsx', 'components/IOSViewportAnchor.tsx'],
    },
    'candlelight.spec.ts': { web: ['pages/AccountPage.tsx', 'pages/PartiesPage.tsx'] },
    'changelog.spec.ts': {
      web: ['components/ChangelogPopup.tsx', 'pages/AccountPage.tsx'],
      // Embarqué par vite.config.ts (__CHANGELOG__) : ne pèse que sur le journal.
      files: ['CHANGELOG.json'],
    },
    'update.spec.ts': {
      web: ['components/UpdateBanner.tsx', 'pages/PartiesPage.tsx'],
    }, // sw.js : global
    'sync-retry-countdown.spec.ts': { sheet: [SURVIE] }, // indicateur d'en-tête
    'locale-en.spec.ts': {
      sheet: [SURVIE, SORTS],
      web: ['pages/LoginPage.tsx'],
      api: ['character-spells.ts'],
    },
    'tutorial.spec.ts': {
      sheet: [SHELL, SURVIE], // dock + cartes de visite
      web: ['tutorial/TutorialHost.tsx', 'pages/AccountPage.tsx'],
      api: ['auth.ts'],
    },

    // — Mon compte —
    'notifications.spec.ts': { web: ['pages/AccountPage.tsx'], api: ['push.ts'] },
    'wake-lock.spec.ts': {
      web: [
        'useWakeLock.ts',
        'pages/AccountPage.tsx',
        'pages/PartiesPage.tsx',
        'pages/table/TableCombatScreen.tsx',
      ],
      api: ['auth.ts', COMBAT_API],
    },

    // — Combat (traqueur MD, fiche joueur, écran de table) —
    'combat.spec.ts': { web: ['pages/CombatPage.tsx'], api: [COMBAT_API] },
    'combat-npc.spec.ts': {
      web: [
        'pages/CombatPage.tsx',
        'components/AddNpcModal.tsx',
        'components/AddMonsterModal.tsx',
        'components/SidePick.tsx',
        'components/MaskNameToggle.tsx',
      ],
      api: [COMBAT_API],
    },
    'combat-deeplink.spec.ts': { sheet: ['pages/character/CoinPurse.tsx'], api: [COMBAT_API] },
    'combat-group-numbering.spec.ts': { web: ['pages/CombatPage.tsx'], api: [COMBAT_API] },
    'combat-outcome.spec.ts': { web: ['pages/CombatPage.tsx'], api: [COMBAT_API] },
    'end-turn.spec.ts': {
      sheet: ['components/InitiativeStrip.tsx'],
      web: ['components/CombatWidget.tsx', 'pages/CombatPage.tsx'],
      api: [COMBAT_API],
    },
    'initiative-strip.spec.ts': {
      sheet: ['components/InitiativeStrip.tsx'],
      web: ['components/CombatWidget.tsx'],
    },
    'sync.spec.ts': {
      sheet: [SURVIE],
      web: ['pages/CombatPage.tsx'],
      api: [COMBAT_API, 'characters/update.ts'],
    },
    'offline-resync.spec.ts': { sheet: [SURVIE], api: ['characters/update.ts'] },
    'table-screen.spec.ts': {
      web: ['pages/table/TableCombatScreen.tsx', 'pages/CombatPage.tsx'],
      api: [COMBAT_API],
    },

    // — Contrat overlay (kit components/ui) : feuille md + modale —
    'overlay-system.spec.ts': {
      sheet: ['pages/CharacterStatsTab.tsx', 'pages/CharacterSpellsTab.tsx'],
      web: ['components/ui'],
      api: ['characters/sheet.ts'],
    },

    // — Inventaire, bourse, rangements, illustrations —
    'inventory.spec.ts': {
      sheet: [SHELL],
      api: ['inventory/index.ts', 'locations.ts', 'characters/update.ts'],
    },
    'transferts.spec.ts': {
      sheet: [SHELL],
      api: [
        'characters/sheet.ts',
        'characters/update.ts',
        'locations.ts',
        'inventory/index.ts',
        'items.ts',
      ],
    },
    'custom-armor.spec.ts': {
      sheet: [SHELL, 'components/ArmorFields.tsx'],
      gm: ['pages/gm/CustomItemsTab.tsx'],
      api: ['items.ts', 'parties.ts', 'inventory/index.ts', 'characters/update.ts'],
    },
    'custom-weapon.spec.ts': {
      sheet: [SHELL, 'components/WeaponFields.tsx'],
      gm: ['pages/gm/CustomItemsTab.tsx'],
      api: ['items.ts', 'parties.ts', 'inventory/index.ts'],
    },
    'item-images.spec.ts': {
      sheet: ['components/ItemImageViewer.tsx'],
      gm: ['pages/gm/CustomItemsTab.tsx'],
      api: ['item-images.ts', 'items.ts'],
    },
    'item-annotations.spec.ts': {
      sheet: ['components/ItemImageViewer.tsx'],
      gm: ['pages/gm/CustomItemsTab.tsx'],
      api: ['item-images.ts', 'items.ts', 'characters/sheet.ts', 'inventory/index.ts'],
    },

    // — Sorts —
    'spells.spec.ts': {
      sheet: [SORTS],
      api: [
        'character-spells.ts',
        'spells.ts',
        'character-spell-effects.ts',
        'characters/update.ts',
      ],
    },
    'spell-effects.spec.ts': {
      sheet: [SORTS, SURVIE],
      api: ['character-spell-effects.ts', 'characters/update.ts'],
    },
    'spell-effects-target.spec.ts': {
      sheet: [SORTS, SURVIE],
      api: ['character-spell-effects.ts', 'characters/update.ts'],
    },
    'custom-spell.spec.ts': {
      gm: ['pages/gm/CustomSpellsTab.tsx'],
      sheet: [SORTS],
      api: ['spells.ts', 'character-spells.ts'],
    },

    // — Survie, traits, classes —
    'survival.spec.ts': { sheet: [SURVIE], api: ['characters/update.ts', 'characters/sheet.ts'] },
    'survie-ressources.spec.ts': {
      sheet: [SURVIE],
      api: ['characters/sheet.ts', 'character-features.ts'],
    },
    'survie-ressources-partagees.spec.ts': {
      sheet: [SURVIE, TRAITS],
      api: ['character-features.ts', 'characters/sheet.ts'],
    },
    'rage.spec.ts': {
      sheet: [SURVIE],
      api: ['characters/sheet.ts', 'character-features.ts', 'characters/update.ts'],
    },
    'warlock.spec.ts': {
      sheet: [TRAITS, SORTS, SURVIE],
      api: [
        'character-features.ts',
        'character-spells.ts',
        'spells.ts',
        'rest.ts',
        'characters/update.ts',
      ],
    },
    'artificier.spec.ts': {
      sheet: [TRAITS, SORTS, SURVIE],
      api: [
        'characters/sheet.ts',
        'character-spells.ts',
        'character-features.ts',
        'infusions.ts',
        'inventory/index.ts',
        'items.ts',
      ],
    },
    'multiclass.spec.ts': {
      sheet: ['pages/CharacterDescriptionTab.tsx', SORTS, 'pages/CharacterStatsTab.tsx', SURVIE],
      api: ['characters/sheet.ts', 'characters/update.ts', 'character-spells.ts', 'spells.ts'],
    },
    'description.spec.ts': {
      sheet: ['pages/CharacterDescriptionTab.tsx'],
      api: ['characters/update.ts', 'characters/sheet.ts'],
    },

    // — Carnet du MD, calendrier, messages —
    'calendar.spec.ts': {
      sheet: ['pages/character/WeekCalendar.tsx'],
      web: ['CampaignDayChip.tsx', 'pages/DmNotebookPage.tsx'],
      api: ['campaign/index.ts'],
    },
    'messages.spec.ts': {
      sheet: ['pages/CharacterMessagesTab.tsx'],
      web: ['components/MessageAlert.tsx', 'pages/MessagesInboxPage.tsx', 'pages/PartyPage.tsx'],
      api: ['character-messages.ts', 'parties.ts', 'characters/sheet.ts'],
    },

    // — Webhooks de table : la section de l'onglet Réglages de la Table du MD
    //   (l'ancienne adresse /webhooks y redirige — App.tsx, déclencheur global) —
    'webhooks.spec.ts': {
      gm: ['pages/gm/WebhooksSection.tsx'],
      api: ['webhooks.ts', 'parties.ts'],
    },

    // — Pupitre du MD —
    'gm-long-names.spec.ts': {
      gm: ['pages/GmDashboardPage.tsx'],
      api: ['characters/sheet.ts', 'characters/index.ts', 'parties.ts'],
    },
    'gm-rename-party.spec.ts': { gm: ['pages/GmDashboardPage.tsx'], api: ['parties.ts'] },
    'custom-monster.spec.ts': {
      gm: ['pages/gm/CustomMonstersTab.tsx'],
      web: ['pages/CombatPage.tsx'],
      api: ['monsters.ts', COMBAT_API],
    },
  },

  global: [
    // — La suite elle-même : ce qui décide de ce qui tourne change → tout tourne.
    ['e2e/**', 'la suite E2E (fixtures, seed, périmètre)'],
    ['playwright.config.*', 'configuration Playwright'],
    ['scripts/run-e2e.ts', 'lanceur E2E'],
    ['scripts/test-e2e-scope.ts', 'selftest du périmètre E2E'],
    ['.github/workflows/ci-test.yml', 'workflow de validation'],
    // — Dépendances et chaîne de build.
    ['package.json', 'dépendances (racine)'],
    ['package-lock.json', 'verrou des dépendances'],
    ['apps/*/package.json', 'dépendances (workspace)'],
    ['packages/*/package.json', 'dépendances (workspace)'],
    ['**/tsconfig*.json', 'résolution de modules'],
    ['apps/web/vite.config.*', 'build et serveur dev web'],
    ['apps/web/index.html', 'point d\u2019entrée HTML (splash, garde navigateur, thème)'],
    ['apps/web/public/**', 'statiques servis (service worker, manifeste, icônes)'],
    ['apps/web/postcss.config.js', 'chaîne CSS'],
    ['apps/web/tailwind.config.js', 'chaîne CSS'],
    [`${WEB}/assets/**`, 'polices et images embarquées'],
    // — Moteur de règles et données seedées.
    ['packages/shared/**', 'moteur de règles partagé'],
    ['data/**', 'données du catalogue et du bestiaire'],
    // — Socle de l'API.
    ['apps/api/src/server.ts', 'point d\u2019entrée de l\u2019API'],
    ['apps/api/src/db/**', 'schéma, migrations, seed'],
    ['apps/api/drizzle/**', 'migrations Drizzle'],
    ['apps/api/drizzle.config.ts', 'configuration Drizzle'],
    ['apps/api/src/sync/**', 'bus et WebSocket'],
    ['apps/api/src/auth/**', 'session par cookies'],
    ['apps/api/src/rateLimit.ts', 'limiteur d\u2019erreurs'],
    ['apps/api/src/email/**', 'e-mails transactionnels'],
    ['apps/api/src/push/**', 'notifications push'],
    ['apps/api/src/**/gma/**', 'assistant MD (client + routes) — aucune spec E2E'],
  ],

  ignorable: [
    '**/*.md', // README, AGENTS.md, docs/, compétences — jamais exécuté
    '**/*.d.ts', // déclarations de types : aucun effet à l\u2019exécution
    // N\u2019exporte qu\u2019une interface (CastSpellSheetProps), importée en `import type`.
    'apps/web/src/components/CastSpellSheet-parts.ts',
    'docs/**',
    'site/**', // site marketing, workflow Pages à part
    '.github/**', // hors ci-test.yml (global, évalué AVANT)
    'scripts/**', // hors lanceur et selftest E2E (globaux, évalués AVANT)
    'Dockerfile*',
    'docker-compose*.yml',
    'nginx.conf',
    '.env.example',
    '.gitignore',
    '.dockerignore',
    '.oxlintrc.json',
    '.oxfmtrc.json',
  ],

  /**
   * Inventaire 2026-12 : ni l\u2019onglet Notes, ni Compétences, ni la création de
   * personnage, la chronique, l\u2019inscription ou l\u2019assistant MD n\u2019ont de spec
   * E2E (certaines fonctions sont couvertes par `npm run test-api`). Un
   * changement ici joue TOUTE la suite. Ratchet : la spec qui couvre l\u2019une
   * d\u2019elles retire l\u2019entrée (scripts/test-e2e-scope.ts refuse une entrée
   * que la fermeture couvre déjà, ou un fichier disparu).
   */
  knownUncovered: [
    'apps/api/src/routes/character-notes.ts',
    'apps/web/src/components/GmaAssistantTab-parts.tsx',
    'apps/web/src/components/GmaAssistantTab.tsx',
    'apps/web/src/pages/CharacterCreatePage-lib.ts',
    'apps/web/src/pages/CharacterCreatePage-parts.tsx',
    'apps/web/src/pages/CharacterCreatePage-recap.tsx',
    'apps/web/src/pages/CharacterCreatePage-steps.tsx',
    'apps/web/src/pages/CharacterCreatePage.tsx',
    'apps/web/src/pages/CharacterNotesTab.tsx',
    'apps/web/src/pages/CharacterSkillsTab-mastery.tsx',
    'apps/web/src/pages/CharacterSkillsTab.tsx',
    'apps/web/src/pages/ChroniclePage.tsx',
    'apps/web/src/pages/RegisterPage.tsx',
  ],
};
