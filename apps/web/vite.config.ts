import { readdir, readFile, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

/**
 * Version du build : le SHA du commit (CI) ou « dev » en local. Injectée
 * dans le bundle (__APP_VERSION__) ET dans dist/version.json — le client
 * compare les deux pour proposer le rechargement quand le serveur sert un
 * build plus récent que celui qu'il exécute (banner de mise à jour).
 */
const APP_VERSION = process.env.APP_VERSION || 'dev';

type ChangelogEntry = {
  version: string;
  sha: string | null;
  date: string;
  title: string;
  items: string[];
};

/**
 * Journal des modifications (CHANGELOG.json à la racine du repo, contract
 * dans .github/skills/changelog/SKILL.md) :
 * — dist/changelog.json = copie COMPLÈTE (servie no-cache par nginx,
 *   consultation « Journal » dans Mon compte) ;
 * — __CHANGELOG__ = les entrées jusqu'à la version courante INCLUSE,
 *   embarquées dans le bundle : le popup de diff au chargement ne dépend
 *   d'aucun fetch. En dev (APP_VERSION=dev) : toutes les entrées — le
 *   popup de diff reste éteint côté client sur « dev ».
 */
function readChangelog(): ChangelogEntry[] {
  try {
    // cwd = apps/web en build comme en dev — la racine est à ../../.
    return JSON.parse(readFileSync('../../CHANGELOG.json', 'utf8')) as ChangelogEntry[];
  } catch {
    return [];
  }
}
function changelogPlugin(entries: ChangelogEntry[]): Plugin {
  return {
    name: 'table-sync:changelog',
    async closeBundle() {
      await writeFile('dist/changelog.json', `${JSON.stringify(entries)}\n`);
    },
  };
}

/** Écrit <outDir>/version.json en fin de build (le cwd est apps/web,
 *  aussi bien en local que dans le Dockerfile). */
function versionJson(): Plugin {
  return {
    name: 'table-sync:version-json',
    async closeBundle() {
      await writeFile('dist/version.json', `${JSON.stringify({ version: APP_VERSION })}\n`);
    },
  };
}

/**
 * Précache de coquille du service worker : liste le contenu de dist/ et
 * injecte le manifeste (version + URLs) en tête de dist/sw.js — sous la clé
 * `self.__PRECACHE_MANIFEST__`, que public/sw.js lit avec un repli « dev ».
 * Chaque déploiement change les octets du SW → réinstallation → précache du
 * nouveau jeu dans un cache versionné (purge à l'activation). Les /api, /ws
 * et version.json n'y figurent jamais : le SW ne les intercepte pas.
 * closeBundle court après la copie de public/ : on réécrit la copie dist,
 * la source public/sw.js reste le manifeste vide de dev.
 */
function precacheSw(): Plugin {
  return {
    name: 'table-sync:precache-sw',
    apply: 'build',
    async closeBundle() {
      const [dist, assets] = await Promise.all([
        readdir('dist'),
        readdir('dist/assets').catch(() => [] as string[]),
      ]);
      const rootAssets = dist
        .filter((f) => /\.(png|svg)$/.test(f) || f === 'manifest.json')
        .sort()
        .map((f) => `/${f}`);
      const hashed = assets
        .filter((f) => /\.(js|css|woff2?|png|svg|jpe?g|webp|gif)$/.test(f))
        .sort()
        .map((f) => `/assets/${f}`);
      const manifest = { version: APP_VERSION, urls: ['/', ...rootAssets, ...hashed] };
      const swPath = 'dist/sw.js';
      let sw = await readFile(swPath, 'utf8');
      const line = `self.__PRECACHE_MANIFEST__ = ${JSON.stringify(manifest)};\n`;
      sw = /self\.__PRECACHE_MANIFEST__ = .*;\n/.test(sw)
        ? sw.replace(/self\.__PRECACHE_MANIFEST__ = .*;\n/, line)
        : line + sw;
      await writeFile(swPath, sw);
    },
  };
}

const CHANGELOG = readChangelog();
/** Entrées embarquées :
 *  — dev : tout le journal ;
 *  — build dont la version ne figure PAS dans le journal (main sha non
 *    released) : tout le journal — la zone en attente remonte côté client ;
 *  — build versionné (calver de release) : le LOT versionné complet —
 *    l'entrée du build + toutes les entrées du même stamp (même sha). Ne PAS
 *    se limiter à l'entrée unique : un lot de release porte plusieurs
 *    nouveautés et le joueur doit toutes les voir au popup.
 *  Le défaut historique (2026-12-15) : l'image release était construite
 *  depuis le TAG — commit ANTÉRIEUR au commit de stamp — donc APP_VERSION
 *  n'existait pas dans le journal embarqué (idx=-1, périmètre entier mais
 *  périmé) et le popup ne remontait jamais sur les builds calver. */
const EMBEDDED =
  APP_VERSION === 'dev'
    ? CHANGELOG
    : (() => {
        // Build = une entrée : calver exact (release) ou sha préfixe (main).
        const sha = APP_VERSION.replace(/^sha-/, '');
        const idx = CHANGELOG.findIndex(
          (e) =>
            e.version === APP_VERSION ||
            (e.sha !== null && (e.sha === sha || sha.startsWith(e.sha))),
        );
        if (idx === -1) return CHANGELOG;
        // Tout le lot du stamp : les entrées consécutives partageant le sha
        // de l'entrée du build (unicité assurée par le gate — même
        // jour-calver uniquement).
        const lotSha = CHANGELOG[idx].sha;
        if (lotSha === null) return CHANGELOG.slice(0, idx + 1);
        let last = idx;
        while (last + 1 < CHANGELOG.length && CHANGELOG[last + 1].sha === lotSha) {
          last += 1;
        }
        return CHANGELOG.slice(0, last + 1);
      })();

export default defineConfig({
  plugins: [react(), versionJson(), precacheSw(), changelogPlugin(CHANGELOG)],
  define: {
    __APP_VERSION__: JSON.stringify(APP_VERSION),
    __CHANGELOG__: JSON.stringify(EMBEDDED),
  },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: process.env.DND_API_TARGET || 'http://localhost:4000',
        changeOrigin: true,
      },
      '/ws': {
        target: process.env.DND_API_TARGET || 'http://localhost:4000',
        ws: true,
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: 'dist',
    // Cible large pour les vieilles tablettes : le défaut Vite 8
    // (« baseline-widely-available » ≈ Chrome 107 / Safari 16) produirait un
    // bundle qu'un WebView plus ancien ne peut même pas parser.
    target: 'es2020',
    // Production sourcemaps off: a 2.6 MB .map was shipping in dist/assets.
    // Dev sourcemaps come from the dev server and are unaffected by this flag.
    sourcemap: false,
  },
});
