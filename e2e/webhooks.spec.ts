/*
 * WEBHOOKS DE TABLE — la section de l'onglet Réglages de la Table du MD, du
 * premier réglage au premier envoi signé.
 *
 * La spec démarre ELLE-MÊME le récepteur : un `node:http` nu sur le port fixe
 * `E2E_WEBHOOK_PORT`, la SEULE origine que l'API de la stack est autorisée à
 * appeler (e2e/stack.ts pose `WEBHOOK_ALLOWED_ORIGINS` à son démarrage).
 * « Tester » part du navigateur, l'API signe et POSTE, le récepteur garde les
 * octets EXACTS — et la spec revérifie la signature HMAC avec la clef lue dans
 * la feuille « une seule fois ». Le reste est le contrat de la section : elle
 * vit dans Réglages, entre le renommage et la zone de danger (l'ancienne
 * adresse /webhooks y mène, le groupe n'a plus de porte), une destination hors
 * allowlist est refusée DANS la feuille, la clef ne se remontre jamais, la doc
 * est un lien au pied du registre et dans la feuille de clef, une destination
 * jamais éprouvée s'ouvre toute seule et se referme en revenant saine, pause
 * et reprise se lisent sur la ligne, la suppression demande son second clic.
 * L'onglet suit l'URL dans les deux sens, et un rafraîchissement silencieux
 * du pupitre qui échoue ne démonte pas la clef affichée une seule fois.
 * Un joueur n'a ni l'onglet Réglages ni la section.
 */
import { createHmac } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import { expect } from 'playwright/test';
import { API_BASE, E2E_WEBHOOK_PORT, WEBHOOK_ORIGIN } from './env';
import { gmTest, playerTest, seed, type SeedSession } from './fixtures';

/** Une requête reçue, avec ses octets exacts — la signature se calcule sur le corps TEL qu'envoyé. */
interface Received {
  method: string;
  path: string;
  /** En-têtes en minuscules. */
  headers: Record<string, string>;
  raw: string;
}

const received: Received[] = [];
let receiver: Server | null = null;

gmTest.beforeAll(async () => {
  const srv = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      received.push({
        method: req.method ?? '',
        path: req.url ?? '',
        headers: Object.fromEntries(
          Object.entries(req.headers).map(([k, v]) => [k, Array.isArray(v) ? v[0] : (v ?? '')]),
        ),
        raw: Buffer.concat(chunks).toString('utf8'),
      });
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end('{"ok":true}');
    });
  });
  await new Promise<void>((resolveListen, rejectListen) => {
    srv.once('error', rejectListen);
    srv.listen(E2E_WEBHOOK_PORT, '127.0.0.1', () => {
      srv.off('error', rejectListen);
      resolveListen();
    });
  });
  receiver = srv;
});

gmTest.afterAll(async () => {
  const srv = receiver;
  if (!srv) return;
  // L'API garde ses connexions en vie (keep-alive d'undici) : sans les fermer,
  // `close()` attendrait la fin du monde.
  srv.closeAllConnections();
  await new Promise<void>((resolveClose) => srv.close(() => resolveClose()));
});

/** La signature attendue d'un envoi — le contrat de docs/webhooks.md, recalculé ici. */
function signatureOf(secret: string, hit: Received): string {
  const signed = `${hit.headers['x-tablesync-timestamp']}.${hit.raw}`;
  return `sha256=${createHmac('sha256', secret).update(signed).digest('hex')}`;
}

/** L'état d'entrée, réarmé : la spec repart d'un groupe sans webhook (un essai interrompu en laisse un). */
async function forgetHooks(s: SeedSession, partyId: number) {
  const headers = { authorization: `Bearer ${s.token}` };
  const res = await fetch(`${API_BASE}/api/parties/${partyId}/webhooks`, { headers });
  const body = (await res.json()) as { hooks: Array<{ id: number }> };
  for (const hook of body.hooks) {
    await fetch(`${API_BASE}/api/parties/${partyId}/webhooks/${hook.id}`, {
      method: 'DELETE',
      headers,
    });
  }
}

gmTest(
  'Webhooks de table : de l’onglet Réglages au premier envoi signé, pause, reprise, suppression',
  async ({ page, gmSession }) => {
    const s = seed();
    await forgetHooks(gmSession, s.partyId);
    const settingsUrl = `/party/${s.partyId}/gm?tab=settings`;
    const section = page.getByRole('region', { name: 'Webhooks de table' });
    const docHref = /github\.com\/WazoAkaRapace\/table-sync\/blob\/main\/docs\/webhooks\.md$/;

    // 1. L'ancienne adresse mène à Réglages ; la section y vit, entre le
    //    renommage et la zone de danger, et la doc est un lien à son pied.
    await page.goto(`/party/${s.partyId}/webhooks`);
    await expect(page).toHaveURL(new RegExp(`${settingsUrl.replace('?', '\\?')}$`));
    await expect(section.getByRole('heading', { name: 'Webhooks de table' })).toBeVisible();
    await expect(section.getByText('Aucun webhook', { exact: true })).toBeVisible();
    await expect(section.getByText(/Ajoutez une destination/)).toBeVisible();
    const tops = await page.evaluate(() => {
      const y = (name: string) =>
        [...document.querySelectorAll('h3')]
          .find((h) => h.textContent?.trim() === name)
          ?.getBoundingClientRect().top ?? NaN;
      return {
        rename: y('Renommer le groupe'),
        webhooks: y('Webhooks de table'),
        danger: y('Zone de danger'),
      };
    });
    expect(tops.rename).toBeLessThan(tops.webhooks);
    expect(tops.webhooks).toBeLessThan(tops.danger);
    await expect(section.getByRole('link', { name: /guide des webhooks/ })).toHaveAttribute(
      'href',
      docHref,
    );
    // 1b. L'onglet vit dans l'URL dans les DEUX sens : un clic y écrit, un
    //     rechargement rouvre l'onglet affiché — l'adresse ne reste pas sur
    //     « Réglages » une fois le MD passé ailleurs.
    const charactersTab = page.getByRole('button', { name: /^Personnages \(\d+\)$/ });
    await charactersTab.click();
    await expect(page).toHaveURL(new RegExp(`/party/${s.partyId}/gm\\?tab=characters$`));
    await page.reload();
    await expect(charactersTab).toHaveClass(/border-blood-500/);
    await expect(section).toHaveCount(0);
    await page.getByRole('button', { name: 'Réglages', exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/gm\\?tab=settings$`));
    await expect(section.getByRole('heading', { name: 'Webhooks de table' })).toBeVisible();
    // Le groupe n'a plus de porte : les webhooks se règlent dans la Table du MD.
    await page.goto(`/party/${s.partyId}`);
    await expect(page.getByRole('link', { name: /Combat/ }).first()).toBeVisible();
    await expect(page.getByRole('link', { name: /Webhooks/ })).toHaveCount(0);

    // 2. Une destination hors allowlist est refusée DANS la feuille — le MD
    //    corrige sans rouvrir, le nom et les événements restent saisis. Les
    //    événements se rangent par moment, les trois marqueurs de scène cochés.
    await page.goto(settingsUrl);
    await section.getByRole('button', { name: 'Ajouter un webhook' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByText('La scène s’ouvre')).toBeVisible();
    await expect(dialog.getByText('La scène se ferme')).toBeVisible();
    const urlInput = dialog.locator('#webhook-editor-url');
    await dialog.locator('#webhook-editor-name').fill('Lumières du salon');
    for (const checked of ['Combat démarré', 'Tour d’un combattant', 'Combat terminé']) {
      await expect(dialog.getByRole('checkbox', { name: new RegExp(checked) })).toBeChecked();
    }
    await expect(dialog.getByRole('checkbox', { name: /PV modifiés/ })).not.toBeChecked();
    await urlInput.fill('http://refused.invalid/lights');
    await dialog.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(dialog.getByText(/pas autorisée sur ce serveur/)).toBeVisible();
    await expect(dialog.locator('#webhook-editor-name')).toHaveValue('Lumières du salon');

    // 3. La bonne destination : la clef se montre UNE fois — puis plus jamais.
    //    La recette pour la vérifier est un lien, dans la feuille.
    await urlInput.fill(`${WEBHOOK_ORIGIN}/lights`);
    await dialog.getByRole('button', { name: 'Enregistrer' }).click();
    const secretBox = dialog.locator('code');
    await expect(secretBox).toBeVisible();
    await expect(dialog.getByRole('link', { name: /guide des webhooks/ })).toHaveAttribute(
      'href',
      docHref,
    );
    const secret = ((await secretBox.textContent()) ?? '').trim();
    expect(secret).toMatch(/^[A-Za-z0-9_-]{43}$/);

    // 3b. Un rafraîchissement SILENCIEUX du pupitre qui échoue — la liaison
    //     trébuche pendant qu'un joueur écrit sa fiche — ne démonte pas la
    //     section : la clef, affichée une seule fois, reste sous les yeux.
    let refused = false;
    const partyDetail = `**/api/parties/${s.partyId}`;
    await page.route(partyDetail, async (route) => {
      if (route.request().method() === 'GET' && !refused) {
        refused = true;
        await route.abort();
      } else {
        await route.fallback();
      }
    });
    const gmAuth = { authorization: `Bearer ${gmSession.token}` };
    const guerrierRes = await fetch(`${API_BASE}/api/characters/${s.guerrier.id}`, {
      headers: gmAuth,
    });
    const before = ((await guerrierRes.json()) as { character: { currentHp: number } }).character
      .currentHp;
    // Une écriture de fiche par l'API : le pupitre rafraîchit en silence — et
    // ce rafraîchissement-là n'arrive pas.
    const touched = await fetch(`${API_BASE}/api/characters/${s.guerrier.id}`, {
      method: 'PATCH',
      headers: { ...gmAuth, 'content-type': 'application/json' },
      body: JSON.stringify({ currentHp: before > 0 ? before - 1 : 1 }),
    });
    expect(touched.ok).toBe(true);
    await expect.poll(() => refused).toBe(true);
    await page.unroute(partyDetail);
    // L'échec remonte au composant sans rien changer à l'écran.
    await page.waitForTimeout(400);
    await expect(secretBox).toBeVisible();
    await expect(page.getByRole('alert')).toHaveCount(0);

    await dialog.getByRole('button', { name: 'J’ai conservé la clef' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByText(secret, { exact: true })).toHaveCount(0);

    // 4. Jamais éprouvée : la ligne s'ouvre TOUTE SEULE, le dit, et montre ses
    //    événements — la page fraîche ne connaît plus la clef.
    await page.goto(settingsUrl);
    await expect(section.getByText('1 actif sur 5')).toBeVisible();
    const line = section.locator('ol > li', { hasText: 'Lumières du salon' });
    const toggle = line.locator('button[aria-expanded]').first();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(line.getByText('Pas encore éprouvé')).toBeVisible();
    await expect(line.getByText('Combat démarré', { exact: true })).toBeVisible();
    await expect(page.getByText(secret, { exact: true })).toHaveCount(0);

    // 5. « Tester » : le toast dit la réussite, et le récepteur tient un POST
    //    signé avec LA clef — corps, en-tête de livraison et signature d'accord.
    //    La ligne reste ouverte sous la main du MD et dit son succès.
    received.length = 0;
    await line.getByRole('button', { name: 'Tester' }).click();
    await expect(page.getByText(/Destination atteinte \(200 · \d+ ms\)/)).toBeVisible();
    await expect.poll(() => received.length).toBe(1);
    const hit = received[0];
    expect(hit.method).toBe('POST');
    expect(hit.path).toBe('/lights');
    expect(hit.headers['x-tablesync-event']).toBe('webhook.test');
    const body = JSON.parse(hit.raw) as { id: string; event: string; party: { id: number } };
    expect(body.event).toBe('webhook.test');
    expect(body.party.id).toBe(s.partyId);
    expect(hit.headers['x-tablesync-delivery']).toBe(body.id);
    expect(hit.headers['x-tablesync-signature']).toBe(signatureOf(secret, hit));
    await expect(line.getByText(/Dernier succès/)).toBeVisible();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');

    // 6. Le journal garde la livraison : « Test » → 200.
    await line.getByRole('button', { name: 'Journal des envois' }).click();
    const row = line.getByRole('row').filter({ hasText: 'Test' });
    await expect(row).toHaveCount(1);
    await expect(row).toContainText('200');
    await line.getByRole('button', { name: 'Masquer le journal' }).click();
    await expect(line.getByRole('row')).toHaveCount(0);

    // 7. Pause : la ligne le dit, le registre ne compte plus ce webhook. La
    //    page fraîche la garde au repos (fermée : une pause ne demande rien) ;
    //    un clic rouvre ses verbes, et la reprise rend sa santé.
    await line.getByRole('button', { name: 'Mettre en pause' }).click();
    await expect(line.getByText('En pause', { exact: true })).toBeVisible();
    await expect(section.getByText(/\d actifs? sur 5/)).toHaveText('0 actif sur 5');
    const resume = line.getByRole('button', { name: 'Reprendre' });
    await expect(resume).toHaveAttribute('aria-pressed', 'true');
    await page.goto(settingsUrl);
    await expect(line.getByText('En pause', { exact: true })).toBeVisible();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await toggle.click();
    await line.getByRole('button', { name: 'Reprendre' }).click();
    await expect(line.getByText(/Dernier succès/)).toBeVisible();
    await expect(section.getByText(/\d actifs? sur 5/)).toHaveText('1 actif sur 5');

    // 8. Supprimer : deux clics — puis le registre vierge, et le récepteur n'a
    //    jamais reçu autre chose que le test.
    const del = line.getByRole('button', { name: /^Supprimer/ });
    await del.click();
    await expect(del).toContainText('Confirmer la suppression');
    await del.click();
    await expect(page.getByText('Webhook supprimé.')).toBeVisible();
    await expect(line).toHaveCount(0);
    await expect(section.getByText(/Ajoutez une destination/)).toBeVisible();
    await expect(section.getByText('Aucun webhook', { exact: true })).toBeVisible();
    expect(received.length).toBe(1);
  },
);

playerTest(
  'Webhooks de table : un joueur n’a ni la porte, ni l’onglet, ni la section',
  async ({ page }) => {
    const s = seed();
    // Le groupe n'a plus de porte du tout (la liste d'un joueur n'a que Combat,
    // Chronique, PNJ) — attendu que la page soit peinte.
    await page.goto(`/party/${s.partyId}`);
    await expect(page.getByRole('link', { name: /Combat/ }).first()).toBeVisible();
    await expect(page.getByRole('link', { name: /Webhooks/ })).toHaveCount(0);

    // La Table du MD est au MD seul, et l'API le tient : un lien profond vers
    // Réglages ne dessine jamais un onglet — le pupitre répond « GM only ». Et
    // l'ancienne adresse /webhooks y mène sans rien ouvrir de plus.
    await page.goto(`/party/${s.partyId}/gm?tab=settings`);
    await expect(page.getByRole('alert')).toContainText('GM only');
    await expect(page.getByRole('heading', { name: 'Webhooks de table' })).toHaveCount(0);
    await page.goto(`/party/${s.partyId}/webhooks`);
    await expect(page).toHaveURL(new RegExp(`/party/${s.partyId}/gm\\?tab=settings$`));
    await expect(page.getByRole('alert')).toContainText('GM only');
    await expect(page.getByRole('heading', { name: 'Webhooks de table' })).toHaveCount(0);

    // L'invariant API : un joueur prend 403, en lecture comme en écriture.
    const headers = { authorization: `Bearer ${s.player.token}` };
    const read = await fetch(`${API_BASE}/api/parties/${s.partyId}/webhooks`, { headers });
    expect(read.status).toBe(403);
    const write = await fetch(`${API_BASE}/api/parties/${s.partyId}/webhooks`, {
      method: 'POST',
      headers: { ...headers, 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Pirate', url: `${WEBHOOK_ORIGIN}/lights`, events: [] }),
    });
    expect(write.status).toBe(403);
  },
);
