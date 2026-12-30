/*
 * WEBHOOKS DE TABLE — la page de réglage du MD, de la porte du groupe au
 * premier envoi signé.
 *
 * La spec démarre ELLE-MÊME le récepteur : un `node:http` nu sur le port fixe
 * `E2E_WEBHOOK_PORT`, la SEULE origine que l'API de la stack est autorisée à
 * appeler (e2e/stack.ts pose `WEBHOOK_ALLOWED_ORIGINS` à son démarrage).
 * « Tester » part du navigateur, l'API signe et POSTE, le récepteur garde les
 * octets EXACTS — et la spec revérifie la signature HMAC avec la clef lue dans
 * la feuille « une seule fois ». Le reste est le contrat de la page : la porte
 * dit « Aucun » puis « 1 actif », un joueur ne la voit pas et lit « réservé au
 * MD » sur l'URL forcée, une destination hors allowlist est refusée DANS la
 * feuille, la clef ne se remontre jamais, pause et reprise se lisent sur la
 * carte, la suppression demande son second clic.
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
  'Webhooks de table : du groupe au premier envoi signé, pause, reprise, suppression',
  async ({ page, gmSession }) => {
    const s = seed();
    await forgetHooks(gmSession, s.partyId);
    const groupUrl = `/party/${s.partyId}`;
    /** La porte, sur le groupe — sa queue dit l'état sans entrer. */
    const door = page.getByRole('link', { name: /Webhooks/ }).first();

    // 1. « Aucun » tant que rien n'écoute ; la porte mène à la page vierge du MD.
    await page.goto(groupUrl);
    await expect(door).toContainText('Aucun');
    await door.click();
    await expect(page).toHaveURL(new RegExp(`${groupUrl}/webhooks$`));
    await expect(page.getByRole('heading', { level: 1, name: 'Webhooks' })).toBeVisible();
    await expect(page.getByText(/Ajoutez une destination/)).toBeVisible();

    // 2. Une destination hors allowlist est refusée DANS la feuille — le MD
    //    corrige sans rouvrir, le nom et les événements restent saisis.
    await page.getByRole('button', { name: 'Ajouter un webhook' }).click();
    const dialog = page.getByRole('dialog');
    const urlInput = dialog.locator('#webhook-editor-url');
    await dialog.locator('#webhook-editor-name').fill('Lumières du salon');
    await urlInput.fill('http://refused.invalid/lights');
    await dialog.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(dialog.getByText(/pas autorisée sur ce serveur/)).toBeVisible();
    await expect(dialog.locator('#webhook-editor-name')).toHaveValue('Lumières du salon');

    // 3. La bonne destination : la clef se montre UNE fois — puis plus jamais.
    await urlInput.fill(`${WEBHOOK_ORIGIN}/lights`);
    await dialog.getByRole('button', { name: 'Enregistrer' }).click();
    const secretBox = dialog.locator('code');
    await expect(secretBox).toBeVisible();
    const secret = ((await secretBox.textContent()) ?? '').trim();
    expect(secret).toMatch(/^[A-Za-z0-9_-]{43}$/);
    await dialog.getByRole('button', { name: 'J’ai conservé la clef' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByText(secret, { exact: true })).toHaveCount(0);

    // 4. La porte compte les ACTIFS ; la carte dit sa santé, ses événements,
    //    et n'a encore rien envoyé. La page fraîche ne connaît plus la clef.
    await page.goto(groupUrl);
    await expect(door).toContainText('1 actif');
    await door.click();
    const card = page.locator('li.card', { hasText: 'Lumières du salon' });
    await expect(card.getByText('Actif', { exact: true })).toBeVisible();
    await expect(card.getByText('Combat démarré')).toBeVisible();
    await expect(card.getByText(/Aucun envoi pour l.instant/)).toBeVisible();
    await expect(page.getByText(secret, { exact: true })).toHaveCount(0);

    // 5. « Tester » : le toast dit la réussite, et le récepteur tient un POST
    //    signé avec LA clef — corps, en-tête de livraison et signature d'accord.
    received.length = 0;
    await card.getByRole('button', { name: 'Tester' }).click();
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
    await expect(card.getByText(/Dernier succès/)).toBeVisible();

    // 6. Le journal garde la livraison : « Test » → 200.
    await card.getByRole('button', { name: 'Journal des envois' }).click();
    const row = card.getByRole('row').filter({ hasText: 'Test' });
    await expect(row).toHaveCount(1);
    await expect(row).toContainText('200');
    await card.getByRole('button', { name: 'Masquer le journal' }).click();
    await expect(card.getByRole('row')).toHaveCount(0);

    // 7. Pause : la carte le dit, la porte ne compte plus ce webhook — puis reprise.
    await card.getByRole('button', { name: 'Mettre en pause' }).click();
    await expect(card.getByText('En pause', { exact: true })).toBeVisible();
    const resume = card.getByRole('button', { name: 'Reprendre' });
    await expect(resume).toHaveAttribute('aria-pressed', 'true');
    await page.goto(groupUrl);
    await expect(door).toContainText('Aucun');
    await door.click();
    await expect(card.getByText('En pause', { exact: true })).toBeVisible();
    await card.getByRole('button', { name: 'Reprendre' }).click();
    await expect(card.getByText('Actif', { exact: true })).toBeVisible();

    // 8. Supprimer : deux clics — puis la page vierge, et le récepteur n'a
    //    jamais reçu autre chose que le test.
    const del = card.getByRole('button', { name: /^Supprimer/ });
    await del.click();
    await expect(del).toContainText('Confirmer la suppression');
    await del.click();
    await expect(page.getByText('Webhook supprimé.')).toBeVisible();
    await expect(card).toHaveCount(0);
    await expect(page.getByText(/Ajoutez une destination/)).toBeVisible();
    expect(received.length).toBe(1);
  },
);

playerTest('Webhooks de table : un joueur ne voit ni la porte ni la page', async ({ page }) => {
  const s = seed();
  // La porte n'existe pas sur SON groupe (la liste d'un joueur n'a que Combat,
  // Chronique, PNJ) — attendu que la page soit peinte.
  await page.goto(`/party/${s.partyId}`);
  await expect(page.getByRole('link', { name: /Combat/ }).first()).toBeVisible();
  await expect(page.getByRole('link', { name: /Webhooks/ })).toHaveCount(0);

  // L'URL forcée lit le calme « réservé au MD » — et la porte de sortie ramène au groupe.
  await page.goto(`/party/${s.partyId}/webhooks`);
  await expect(
    page.getByRole('heading', { level: 1, name: 'Les webhooks sont réservés au MD' }),
  ).toBeVisible();
  await page.getByRole('link', { name: 'Retour au groupe' }).click();
  await expect(page).toHaveURL(new RegExp(`/party/${s.partyId}$`));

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
});
