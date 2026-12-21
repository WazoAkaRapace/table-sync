/**
 * Item illustration routes — attach / serve / remove an image on CUSTOM items
 * (hand-drawn maps, letters, documents photographed at the table) — and the
 * per-copy ANNOTATION flow (drawing/notes flattened into the image): the
 * annotated copy becomes a DERIVED item so it survives inventory transfers.
 *
 * Responsiveness contract: image BYTES never ride in list/search/inventory
 * payloads — those carry only the derived hasImage boolean + imageRev (file
 * version, see lib/mappers.ts imageRevision). The GET below is the single fetch per
 * item (ETag + no-cache : le cache sert, chaque ouverture revalide).
 *
 * GET authenticates via ?token=<JWT> like /ws (an <img src> cannot send an
 * Authorization header) — it is exempted from the global auth hook in
 * server.ts and verifies the token itself.
 *
 * PUT/DELETE follow the custom-item creation gate (GM always; players when
 * the party allows playersCreateItems) so the player's « Créer un objet »
 * modal can stage an illustration the same way the GM dashboard does.
 */

import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { MultipartFile } from '@fastify/multipart';
import { and, eq, isNull, ne, sql } from 'drizzle-orm';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { getDrizzle } from '../db/drizzle.ts';
import { getDb, getItemImagesDir } from '../db/index.ts';
import { cols } from '../db/projections.ts';
import { characters, inventory, items, parties } from '../db/schema.ts';
import { bus } from '../sync/bus.ts';
import { imageRevision, mapInventoryEntry } from './lib/mappers.ts';
import { isOwnerOrGM, isPartyGM, isPartyMember, requireUser } from './lib/membership.ts';
import { INVENTORY_WITH_ITEM } from './inventory/index.ts';
import { langFromReq } from './lang.ts';
import { apiMsg } from './messages.ts';

/** Hard upload ceiling — the client downscales to 1280px JPEG (~150-400 ko);
 * anything bigger than this is a client that skipped the canvas step. */
const MAX_IMAGE_BYTES = 2 * 1024 * 1024;

/** Sniff the magic bytes: JPEG (ffd8) or PNG (8950). */
function sniffImageMime(buffer: Buffer): 'image/jpeg' | 'image/png' | null {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8) return 'image/jpeg';
  if (buffer.length >= 4 && buffer[0] === 0x89 && buffer[1] === 0x50) return 'image/png';
  return null;
}

/** Load an item row or null. */
function getItem(itemId: number): any {
  return getDrizzle().select(cols(items)).from(items).where(eq(items.id, itemId)).get() as any;
}

/**
 * May this user attach/remove an illustration? Same door as custom-item
 * creation: the GM always, a member when the party lets players create items.
 * Returns an error reply, or null when allowed.
 */
function rejectImageMutation(
  item: any,
  req: FastifyRequest,
  userId: number,
  reply: FastifyReply,
): FastifyReply | null {
  if (item.source !== 'custom') {
    return reply.code(403).send({ error: apiMsg(req, 'can only modify custom items') });
  }
  if (isPartyGM(item.party_id, userId)) return null;
  const allowed =
    isPartyMember(item.party_id, userId) &&
    !!getDrizzle().select(cols(parties)).from(parties).where(eq(parties.id, item.party_id)).get()
      ?.players_create_items;
  if (!allowed) {
    return reply.code(403).send({ error: apiMsg(req, 'only the GM can modify items') });
  }
  return null;
}

export async function itemImageRoutes(app: FastifyInstance) {
  // ---------- Serve the illustration (public route, ?token= JWT like /ws) ----------
  app.get(
    '/items/:id/image',
    async (req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
      const token = (req.query as any)?.token;
      if (typeof token !== 'string' || token === '') {
        return reply.code(401).send({ error: apiMsg(req, 'unauthorized') });
      }
      let userId: number;
      try {
        const payload = (app as any).jwt.verify(token);
        userId = payload.sub;
      } catch {
        return reply.code(401).send({ error: apiMsg(req, 'unauthorized') });
      }

      const row = getItem(Number(req.params.id));
      if (!row) return reply.code(404).send({ error: apiMsg(req, 'item not found') });
      // Same visibility rule as GET /items/:id: custom items stay in-party.
      if (row.party_id != null && !isPartyMember(row.party_id, userId)) {
        return reply.code(403).send({ error: apiMsg(req, 'not a member') });
      }
      if (!row.image_url) return reply.code(404).send({ error: apiMsg(req, 'no image') });
      const filePath = join(getItemImagesDir(), String(row.image_url));
      if (!existsSync(filePath)) return reply.code(404).send({ error: apiMsg(req, 'no image') });

      const buffer = readFileSync(filePath);
      // The column stores what was uploaded (client sends JPEG; a raw PNG is
      // accepted) — serve the true type from the magic bytes.
      const mime = sniffImageMime(buffer) ?? 'image/jpeg';
      // The URL is stable per item but the CONTENT changes (GM replace,
      // player re-annotation on the derived item) — 'immutable' would pin a
      // stale first edit in every browser forever (leçon 2026-08-23 : la 2e
      // annotation semblait « ne pas passer » — elle passait, mais personne
      // ne la revoyait). ETag = mtime+size, no-cache : le cache sert, chaque
      // ouverture revalide (304 tant que le fichier n'a pas changé).
      // NB : côté client, Item.imageRev (même forme) fait changer l'URL des
      // <img> à chaque écriture — c'est LUI qui déclenche la re-demande, l'ETag
      // ne sert qu'à éviter de re-télécharger les octets.
      const etag = `"${imageRevision(String(row.image_url))}"`;
      // Révalidation : le navigateur renvoie son ETag en If-None-Match — tant
      // que le fichier n'a pas changé, 304 sans octet. Fastify ne gère pas
      // If-None-Match automatiquement, on le compare ici.
      if (req.headers['if-none-match'] === etag) {
        reply.status(304);
        reply.header('Cache-Control', 'private, no-cache');
        reply.header('ETag', etag);
        return reply.send();
      }
      reply.header('Cache-Control', 'private, no-cache');
      reply.header('ETag', etag);
      reply.header('Content-Type', mime);
      return reply.send(buffer);
    },
  );

  // ---------- Attach / replace the illustration (multipart field `image`) ----------
  app.put(
    '/items/:id/image',
    { onRequest: [(app as any).authenticate], bodyLimit: 5 * 1024 * 1024 },
    async (req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
      const ctx = getImageItem(req, reply);
      if (ctx === null) return;
      const { userId, itemId, item } = ctx;

      const upload = await readImageUpload(req, reply);
      if (upload === null) return;
      const buffer = upload.buffer;

      const dir = getItemImagesDir();
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, `${itemId}.jpg`), buffer);

      getDrizzle()
        .update(items)
        .set({ imageUrl: `${itemId}.jpg` })
        .where(eq(items.id, itemId))
        .run();
      bus.emitChange({
        type: 'party:change',
        partyId: item.party_id,
        action: 'custom-item',
        actorUserId: userId,
      });
      return reply.send({ ok: true });
    },
  );

  // ---------- Remove the illustration ----------
  app.delete(
    '/items/:id/image',
    { onRequest: [(app as any).authenticate] },
    async (req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
      const ctx = getImageItem(req, reply);
      if (ctx === null) return;
      const { userId, itemId, item } = ctx;

      if (item.image_url) {
        const filePath = join(getItemImagesDir(), item.image_url);
        if (existsSync(filePath)) unlinkSync(filePath);
        getDrizzle().update(items).set({ imageUrl: null }).where(eq(items.id, itemId)).run();
      }
      bus.emitChange({
        type: 'party:change',
        partyId: item.party_id,
        action: 'custom-item',
        actorUserId: userId,
      });
      return reply.send({ ok: true });
    },
  );

  // ---------- Annotation (dessin/notes) : l'exemplaire devient un dérivé ----------
  //
  // Au premier enregistrement, la ligne d'inventaire se détache de l'objet de
  // base et pointe une COPIE DÉRIVÉE (même nom/poids/description, image =
  // JPEG annoté, party_id = celle du personnage propriétaire — piège SRD : la
  // base globale a party_id NULL, le dérivé doit rester dans le groupe). Le
  // dérivé survit aux transferts (c'est un objet comme un autre) et l'image
  // de base n'est jamais touchée. Re-annoter un dérivé écrase SON fichier —
  // jamais de second niveau de dérivation.

  app.post(
    '/inventory/:id/annotation',
    { onRequest: [(app as any).authenticate], bodyLimit: 5 * 1024 * 1024 },
    async (req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
      const ctx = await getAnnotationEntry(req, reply);
      if (ctx === null) return;
      const { userId, entry, char, drizzle } = ctx;
      // Annoter n'a de sens que sur un objet illustré — on dessine SUR l'image.
      if (!entry.i_image_url) {
        return reply.code(400).send({ error: apiMsg(req, 'item has no illustration to annotate') });
      }

      const upload = await readImageUpload(req, reply);
      if (upload === null) return;
      const buffer = upload.buffer;

      // L'objet porté : dérivé existant (écrasement) ou objet de base (dérivation).
      const carried = getItem(entry.item_id);
      const alreadyDerived = carried.derived_from_item_id != null;

      const dir = getItemImagesDir();
      mkdirSync(dir, { recursive: true });

      let updatedEntryId = entry.id;
      getDb().transaction(() => {
        if (alreadyDerived) {
          // Écrasement : même dérivé, nouveau JPEG — pas de second niveau.
          writeFileSync(join(dir, `${carried.id}.jpg`), buffer);
          return;
        }
        // Dérivation : copie de l'objet de base, ancrée au groupe du personnage.
        const derived = drizzle
          .insert(items)
          .values({
            source: 'custom',
            partyId: char.party_id,
            createdBy: userId,
            category: carried.category,
            name: carried.name,
            nameFr: carried.name_fr,
            rarity: carried.rarity,
            weightKg: carried.weight_kg,
            costQty: carried.cost_qty,
            costUnit: carried.cost_unit,
            description: carried.description,
            damageDice: carried.damage_dice,
            damageType: carried.damage_type,
            acBase: carried.ac_base,
            strMin: carried.str_min,
            stealthDisadvantage: carried.stealth_disadvantage,
            propertiesJson: carried.properties_json,
            survivalTags: carried.survival_tags,
            aliases: carried.aliases,
            imagePath: carried.image_path,
            derivedFromItemId: carried.id,
          })
          .returning(cols(items))
          .get() as any;
        writeFileSync(join(dir, `${derived.id}.jpg`), buffer);
        drizzle
          .update(items)
          .set({ imageUrl: `${derived.id}.jpg` })
          .where(eq(items.id, derived.id))
          .run();

        if (entry.quantity > 1) {
          // Split (motif transfert partiel) : la pile d'origine garde son état
          // (qty−1, équipé, notes), l'exemplaire annoté naît neutre à côté.
          drizzle
            .update(inventory)
            .set({ quantity: entry.quantity - 1 })
            .where(eq(inventory.id, entry.id))
            .run();
          updatedEntryId = drizzle
            .insert(inventory)
            .values({
              characterId: entry.character_id,
              itemId: derived.id,
              quantity: 1,
              equipped: 0,
              notes: null,
              storageLocationId: entry.storage_location_id,
            })
            .returning({ id: inventory.id })
            .get().id;
        } else {
          // qty 1 : la ligne change d'objet, l'état (équipé/notes/emplacement) reste.
          drizzle
            .update(inventory)
            .set({ itemId: derived.id })
            .where(eq(inventory.id, entry.id))
            .run();
        }
      })();

      return emitAnnotationChanges(char, userId, updatedEntryId, req, reply);
    },
  );

  // ---------- Reset : l'exemplaire redevient l'objet de base ----------
  app.post(
    '/inventory/:id/annotation/reset',
    { onRequest: [(app as any).authenticate] },
    async (req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
      const ctx = await getAnnotationEntry(req, reply);
      if (ctx === null) return;
      const { userId, entry, char, drizzle } = ctx;
      const derived = getItem(entry.item_id);
      // Base supprimée entre-temps → SET NULL → la ligne n'est plus « annotée ».
      if (!derived || derived.derived_from_item_id == null) {
        return reply.code(400).send({ error: apiMsg(req, 'entry is not annotated') });
      }
      // Un objet IMPRÉGNÉ est un dérivé d'un autre genre : son retrait passe
      // par la fiche de son artificier (route dédiée — droits, CA du traqueur,
      // événements). Le porteur d'un objet prêté ne le « réinitialise » pas.
      if (derived.infusion_id) {
        return reply.code(409).send({
          error: apiMsg(
            req,
            'Cet objet est imprégné : l’imprégnation se retire depuis la fiche de son artificier',
          ),
        });
      }
      const baseId = derived.derived_from_item_id;

      // Le dérivé n'a pu être créé que pour CETTE ligne, mais un transfert a pu
      // déplacer cette dernière : si une autre ligne le référence, on refuse.
      const otherRows = drizzle
        .select({ id: inventory.id })
        .from(inventory)
        .where(and(eq(inventory.itemId, entry.item_id), ne(inventory.id, entry.id)))
        .all();
      if (otherRows.length > 0) {
        return reply
          .code(409)
          .send({ error: apiMsg(req, 'annotated copy is referenced elsewhere') });
      }

      let updatedEntryId = entry.id;
      getDb().transaction(() => {
        // Re-fusion (motif /transfer) : une pile de la base existe déjà au même
        // emplacement → la quantité s'y replie ; sinon la ligne reprend la base.
        const mergeTarget = drizzle
          .select({ id: inventory.id })
          .from(inventory)
          .where(
            and(
              eq(inventory.characterId, entry.character_id),
              eq(inventory.itemId, baseId),
              // Même emplacement, NULL compris (SQLite : NULL ≠ NULL dans l'index
              // unique — on cible explicitement le NULL quand la ligne annotée l'est).
              entry.storage_location_id == null
                ? isNull(inventory.storageLocationId)
                : eq(inventory.storageLocationId, entry.storage_location_id),
            ),
          )
          .get();
        if (mergeTarget) {
          drizzle
            .update(inventory)
            .set({ quantity: sql`${inventory.quantity} + ${entry.quantity}` })
            .where(eq(inventory.id, mergeTarget.id))
            .run();
          drizzle.delete(inventory).where(eq(inventory.id, entry.id)).run();
          updatedEntryId = mergeTarget.id;
        } else {
          drizzle.update(inventory).set({ itemId: baseId }).where(eq(inventory.id, entry.id)).run();
        }
        drizzle.delete(items).where(eq(items.id, entry.item_id)).run();
        if (derived.image_url) {
          const filePath = join(getItemImagesDir(), derived.image_url);
          if (existsSync(filePath)) unlinkSync(filePath);
        }
      })();

      return emitAnnotationChanges(char, userId, updatedEntryId, req, reply);
    },
  );
}

/** The inventory row (with its item, i_ aliases) for one inventory id. */
function getEntryWithItem(invId: number): any {
  return (
    getDrizzle()
      .select(INVENTORY_WITH_ITEM)
      .from(inventory)
      .innerJoin(items, eq(items.id, inventory.itemId))
      .where(eq(inventory.id, invId))
      .get() ?? null
  );
}

/**
 * Porte « objet illustrable » (PUT/DELETE /items/:id/image) : 404 « item not
 * found », puis la garde des mutations d'image (custom + droits du groupe).
 * Renvoie null après avoir envoyé la réponse — l'appelant fait `return`.
 */
function getImageItem(
  req: FastifyRequest<{ Params: { id: string } }>,
  reply: FastifyReply,
): { userId: number; itemId: number; item: any } | null {
  const userId = requireUser(req, reply);
  if (userId === null) return null;
  const itemId = Number(req.params.id);
  const item = getItem(itemId);
  if (!item) {
    reply.code(404).send({ error: apiMsg(req, 'item not found') });
    return null;
  }
  const rejected = rejectImageMutation(item, req, userId, reply);
  if (rejected) return null;
  return { userId, itemId, item };
}

/**
 * Porte « annotation d'entrée » (POST /inventory/:id/annotation[/reset]) :
 * 404 entrée, 404 personnage, puis owner/MD (403 « …can annotate »). Renvoie
 * null après avoir envoyé la réponse — l'appelant fait `return`.
 */
async function getAnnotationEntry(
  req: FastifyRequest<{ Params: { id: string } }>,
  reply: FastifyReply,
): Promise<{
  userId: number;
  entry: any;
  char: any;
  drizzle: ReturnType<typeof getDrizzle>;
} | null> {
  const userId = requireUser(req, reply);
  if (userId === null) return null;
  const drizzle = getDrizzle();

  const entry = getEntryWithItem(Number(req.params.id));
  if (!entry) {
    reply.code(404).send({ error: apiMsg(req, 'inventory entry not found') });
    return null;
  }
  const char = drizzle
    .select(cols(characters))
    .from(characters)
    .where(eq(characters.id, entry.character_id))
    .get() as any;
  if (!char) {
    reply.code(404).send({ error: apiMsg(req, 'character not found') });
    return null;
  }
  if (!isOwnerOrGM(char, userId)) {
    reply.code(403).send({ error: apiMsg(req, 'only the owner or GM can annotate') });
    return null;
  }
  return { userId, entry, char, drizzle };
}

/**
 * Upload d'image partagé (PUT image, POST annotation) : champ multipart
 * requis (400), taille ≤ MAX_IMAGE_BYTES (413), JPEG/PNG détecté au sniff
 * (400). Renvoie null après avoir envoyé la réponse.
 */
async function readImageUpload(
  req: FastifyRequest,
  reply: FastifyReply,
): Promise<{ data: MultipartFile; buffer: Buffer } | null> {
  const data = (await req.file()) as MultipartFile | undefined;
  if (!data) {
    reply.code(400).send({ error: apiMsg(req, 'image field is required') });
    return null;
  }
  const buffer = await data.toBuffer();
  if (buffer.length === 0 || buffer.length > MAX_IMAGE_BYTES) {
    reply.code(413).send({ error: apiMsg(req, 'image must be at most 2 MB') });
    return null;
  }
  if (!sniffImageMime(buffer)) {
    reply.code(400).send({ error: apiMsg(req, 'file is not a JPEG or PNG image') });
    return null;
  }
  return { data, buffer };
}

/**
 * Queue d'annotation : émission inventory:change 'adjust' + party:change
 * 'custom-item', puis réponse 200 { entry } rechargée (même contrat que le
 * PATCH quantité).
 */
function emitAnnotationChanges(
  char: any,
  userId: number,
  updatedEntryId: number,
  req: FastifyRequest,
  reply: FastifyReply,
): FastifyReply {
  bus.emitChange({
    type: 'inventory:change',
    partyId: char.party_id,
    characterId: char.id,
    action: 'adjust',
    actorUserId: userId,
  });
  bus.emitChange({
    type: 'party:change',
    partyId: char.party_id,
    action: 'custom-item',
    actorUserId: userId,
  });
  return reply
    .code(200)
    .send({ entry: mapInventoryEntry(getEntryWithItem(updatedEntryId), langFromReq(req)) });
}
