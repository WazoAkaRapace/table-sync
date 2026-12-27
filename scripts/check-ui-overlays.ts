/**
 * Gate overlays UI — le contrat d'overlay est porté par le kit
 * `apps/web/src/components/ui/` (Overlay → Modal/BottomSheet/FloatingBanner,
 * voir ARCHITECTURE.md). Une surface d'overlay fait main (portal + scrim +
 * animation posés à la main) est LA régression que ce gate interdit : c'est
 * elle qui a produit les deux idiomes desktop et les ouvertures non animées
 * (bloc de stats collé au bas sur desktop, scrims qui sautent — corrigés
 * 2026-12, branche feat/ui-overlay-system).
 *
 * Règle U1 — hors de `components/ui/`, une chaîne de className ne porte
 *   JAMAIS un token d'overlay : `overlay-sheet`, `sheet-enter`, `modal-enter`,
 *   `modal-scrim`, `viewer-enter`, et jamais un scrim fait main
 *   (`fixed inset-0`). Les tokens de motion INLINE (`band-rise`, `fab-enter`,
 *   `toast-enter`, `dock-rise`…) restent libres : ils animent des surfaces
 *   non modales (dock, boutons, bandes).
 * Règle U2 — hors du kit, `createPortal(` comme les tokens U1 passent
 *   uniquement par la carte EXEMPT DE FICHIER (shrink-only : une exemption
 *   se RETIRE quand elle disparaît, jamais ajoutée sans décision documentée).
 *   Familles exemptées : la visionneuse d'images (plein écran, à part), le
 *   widget de combat (portale dans le slot d'en-tête de Nav), le dial du
 *   dock mobile (scrim local). Une exemption couvre le FICHIER : c'est une
 *   famille légitime déclarée, pas un blanc-seing sur un token.
 *
 * Usage :
 *   tsx scripts/check-ui-overlays.ts             # gate (exit 1 si violation)
 *   tsx scripts/check-ui-overlays.ts --selftest  # scénarios synthétiques
 *
 * (Pas de baseline disque : la carte EXEMPT vit dans le script, shrink-only
 * par revue — le même mécanisme que SHRINK_ONLY de check-modularity.)
 */

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT } from './api-tests/harness.ts';

const KIT_DIR = 'apps/web/src/components/ui';
const SCOPE = 'apps/web/src';

/** U1 : tokens d'overlay interdits dans les chaînes de className hors du kit. */
const FORBIDDEN_CLASS_TOKENS = [
  'overlay-sheet',
  'sheet-enter',
  'modal-enter',
  'modal-scrim',
  'viewer-enter',
  'fixed inset-0',
];

/** Familles légitimes hors kit (fichier entier) — shrink-only, avec raison. */
const EXEMPT: Record<string, string> = {
  'apps/web/src/components/ItemImageViewer.tsx':
    'visionneuse plein écran (famille viewer, verrou de scroll partagé)',
  'apps/web/src/components/CombatWidget.tsx':
    'portale dans le slot #header-combat-slot de Nav (bandeau, pas un overlay)',
  'apps/web/src/pages/CharacterInventoryPage-dock.tsx':
    'scrim du dial du dock mobile (vv-anchor, famille locale du dock)',
};

interface Violation {
  rule: 'U1' | 'U2';
  file: string;
  message: string;
}

function listFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, name.name);
    if (name.isDirectory()) {
      if (name.name === 'node_modules' || name.name.startsWith('.')) continue;
      listFiles(p, out);
    } else if (name.name.endsWith('.tsx')) {
      out.push(p);
    }
  }
  return out;
}

/** Contenus des chaînes quoted ('…', "…", `…`) d'une ligne — les tokens
 *  U1 ne sont cherchés QUE là : un commentaire qui cite un token ne compte
 *  pas (CharacterStateBand documente le portal du BottomSheet en prose). */
function quotedStrings(line: string): string[] {
  const out: string[] = [];
  const re = /['"`]([^'"`]*)['"`]/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(line)) !== null) out.push(m[1]);
  return out;
}

function scan(): Violation[] {
  const violations: Violation[] = [];
  const files = listFiles(join(REPO_ROOT, SCOPE));
  for (const abs of files) {
    const repoPath = abs.slice(REPO_ROOT.length + 1).replace(/\\/g, '/');
    const inKit = repoPath.startsWith(`${KIT_DIR}/`);
    const text = readFileSync(abs, 'utf8');

    for (const [i, raw] of text.split('\n').entries()) {
      // Lignes de commentaire ignorées : la prose documente le contrat
      // (JSDoc cite `.overlay-sheet`, un commentaire cite createPortal) et
      // ne DOIT pas compter comme un usage.
      const t = raw.trim();
      if (t.startsWith('//') || t.startsWith('/*') || t.startsWith('*')) continue;
      const line = raw;
      // U1 — tokens d'overlay dans les chaînes de className
      if (!inKit && !(repoPath in EXEMPT)) {
        for (const s of quotedStrings(line)) {
          for (const token of FORBIDDEN_CLASS_TOKENS) {
            if (s.includes(token)) {
              violations.push({
                rule: 'U1',
                file: repoPath,
                message: `« ${token} » posé à la main (ligne ${i + 1}) — passez par Modal/BottomSheet/FloatingBanner du kit (components/ui).`,
              });
            }
          }
        }
      }
      // U2 — portal hors kit : appel réel `createPortal(`, exemption requise
      if (!inKit && /createPortal\s*\(/.test(line) && !(repoPath in EXEMPT)) {
        violations.push({
          rule: 'U2',
          file: repoPath,
          message: `createPortal hors du kit (ligne ${i + 1}) — une nouvelle surface passe par Overlay/Modal/BottomSheet/FloatingBanner ; une famille légitime entre dans la carte EXEMPT avec sa raison.`,
        });
      }
    }
  }
  // Intégrité de la carte d'exemptions : un fichier disparu retire son entrée.
  for (const path of Object.keys(EXEMPT)) {
    if (!existsSync(join(REPO_ROOT, path))) {
      violations.push({
        rule: 'U2',
        file: path,
        message: 'exemption U2 listée mais le fichier n’existe plus — retirez l’entrée du script.',
      });
    }
  }
  return violations;
}

// ---------------------------------------------------------------------------
// selftest (scénarios synthétiques en mémoire — jamais dans le repo)
// ---------------------------------------------------------------------------

function selftest(): number {
  const scanText = (
    repoPath: string,
    text: string,
    exists: (p: string) => boolean = () => true,
  ): Violation[] => {
    const violations: Violation[] = [];
    const inKit = repoPath.startsWith(`${KIT_DIR}/`);
    const exempt = repoPath in EXEMPT;
    for (const line of text.split('\n')) {
      if (!inKit && !exempt) {
        for (const s of quotedStrings(line)) {
          for (const token of FORBIDDEN_CLASS_TOKENS) {
            if (s.includes(token)) {
              violations.push({ rule: 'U1', file: repoPath, message: token });
            }
          }
        }
      }
      if (!inKit && /createPortal\s*\(/.test(line) && !(repoPath in EXEMPT)) {
        violations.push({ rule: 'U2', file: repoPath, message: 'portal' });
      }
    }
    for (const path of Object.keys(EXEMPT)) {
      if (!exists(path)) {
        violations.push({ rule: 'U2', file: path, message: 'exemption orpheline' });
      }
    }
    return violations;
  };

  try {
    // 1. scrim + sheet-enter faits main dans une page → U1 ×3 + U2 (portal)
    let v = scanText(
      'apps/web/src/pages/MaPage.tsx',
      `return createPortal(\n  <div className="fixed inset-0 z-50 flex items-end bg-black/40">\n    <div className="card overlay-sheet sheet-enter">…</div>`,
    );
    if (v.length !== 4 || v.filter((x) => x.rule === 'U1').length !== 3) {
      throw new Error(`overlay fait main mal détecté : ${JSON.stringify(v)}`);
    }

    // 2. le MÊME contenu dans le kit → aucune violation
    v = scanText(
      'apps/web/src/components/ui/overlay.tsx',
      `return createPortal(\n  <div className="modal-scrim fixed inset-0 z-50 bg-black/40">\n    <div className="card overlay-sheet modal-enter">…</div>`,
    );
    if (v.length !== 0) throw new Error('kit flaggé à tort');

    // 3. createPortal réel hors kit sans exemption → U2
    v = scanText('apps/web/src/pages/MaPage.tsx', 'return createPortal(<div />);');
    if (!(v.length === 1 && v[0].rule === 'U2')) throw new Error('portal non détecté');

    // 4. la PROSE qui cite createPortal (pas d'appel) ne compte pas
    v = scanText(
      'apps/web/src/components/MaBande.tsx',
      '// (createPortal document.body : le backdrop-blur casserait un fixed interne)',
    );
    if (v.length !== 0) throw new Error('commentaire flaggé à tort');

    // 5. fichier exempté (famille déclarée) : portal ET tokens du viewer OK
    v = scanText(
      'apps/web/src/components/ItemImageViewer.tsx',
      'return createPortal(<div className="viewer-enter fixed inset-0" />);',
    );
    if (v.length !== 0) throw new Error(`famille exemptée flaggée : ${JSON.stringify(v)}`);

    // 6. band-rise / fab-enter inline hors kit : motion libre, jamais flaggé
    v = scanText(
      'apps/web/src/components/MaBande.tsx',
      `<div className="band-rise flex gap-2"><button className="fab-enter">+</button></div>`,
    );
    if (v.length !== 0) throw new Error('motion inline flaggée à tort');

    // 7. exemption orpheline → violation d'intégrité
    v = scanText('apps/web/src/components/CombatWidget.tsx', 'x', () => false);
    if (!v.some((x) => x.message === 'exemption orpheline')) {
      throw new Error('exemption orpheline non détectée');
    }

    console.log('✓ selftest check-ui-overlays : 7/7 scénarios.');
    return 0;
  } catch (err) {
    console.error(`✗ selftest échoué : ${(err as Error).message}`);
    return 1;
  }
}

// ---------------------------------------------------------------------------
// main
// ---------------------------------------------------------------------------

const args = process.argv.slice(2);
if (args.includes('--selftest')) process.exit(selftest());

const violations = scan();
if (violations.length > 0) {
  console.error(
    `✗ overlays UI : ${violations.length} violation(s) — le contrat d'overlay vit dans components/ui, pas dans les surfaces.`,
  );
  for (const v of violations) console.error(`  ${v.rule} ${v.file} : ${v.message}`);
  process.exit(1);
}
const kit = listFiles(join(REPO_ROOT, KIT_DIR)).length;
console.log(
  `✓ overlays OK : tout portal/scrim/animation d'overlay vit dans le kit (${kit} fichiers) ou sous exemption documentée (${Object.keys(EXEMPT).length}).`,
);
