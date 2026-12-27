/**
 * Handlers « compte » des routes auth : register, login, me, mise à jour du
 * profil et changement de mot de passe.
 * (découpage ratchet 700 l. : déplacement verbatim depuis routes/auth.ts —
 * les corps de handlers ne changent pas d'un caractère ; le registrar
 * `authRoutes` reste dans routes/auth.ts).
 */

import type { ChangePasswordPayload, UpdateProfilePayload } from '@table-sync/shared';
import bcrypt from 'bcryptjs';
import { eq } from 'drizzle-orm';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { getDrizzle } from '../../db/drizzle.ts';
import { cols } from '../../db/projections.ts';
import { emailVerificationTokens, passwordResetTokens, users } from '../../db/schema.ts';
import {
  emailError,
  issueEmailVerification,
  normalizeEmail,
  sanitizeUser,
  setSessionCookies,
} from '../../auth/account.ts';
import { issueRefreshToken, revokeAllRefreshTokens } from '../../auth/refresh.ts';
import { getUserRowOr404 } from './membership.ts';
import { profileFlagValues } from './profileFlags.ts';
import { langFromReq } from '../lang.ts';
import { apiMsg } from '../messages.ts';

export const BCRYPT_ROUNDS = 10;

export interface AuthBody {
  username: string;
  password: string;
  displayName?: string;
  email?: string;
}

export async function registerHandler(
  app: FastifyInstance,
  req: FastifyRequest<{ Body: AuthBody }>,
  reply: FastifyReply,
) {
  const { username, password, displayName, email } = req.body || {};
  if (!username || !password || !displayName || !email) {
    return reply.code(400).send({
      error: apiMsg(req, 'nom d’utilisateur, mot de passe, nom affiché et adresse e-mail requis'),
    });
  }
  if (username.length < 3) {
    return reply
      .code(400)
      .send({ error: apiMsg(req, 'le nom d’utilisateur doit faire au moins 3 caractères') });
  }
  if (password.length < 6) {
    return reply
      .code(400)
      .send({ error: apiMsg(req, 'le mot de passe doit faire au moins 6 caractères') });
  }
  const badEmail = emailError(email);
  if (badEmail) return reply.code(400).send({ error: badEmail });

  const drizzle = getDrizzle();
  const existing = drizzle
    .select({ id: users.id })
    .from(users)
    .where(eq(users.username, username))
    .get();
  if (existing)
    return reply.code(409).send({ error: apiMsg(req, 'ce nom d’utilisateur est déjà pris') });

  const emailClash = drizzle
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, normalizeEmail(email)))
    .get();
  if (emailClash) {
    return reply.code(409).send({ error: apiMsg(req, 'cette adresse e-mail est déjà utilisée') });
  }

  const hash = bcrypt.hashSync(password, BCRYPT_ROUNDS);
  // users.username is COLLATE NOCASE at the column level (schema.sql) — the
  // uniqueness check above inherits it, no query-text collation needed.
  const normalizedEmail = normalizeEmail(email);
  const row = drizzle
    .insert(users)
    .values({ username, passwordHash: hash, displayName, email: normalizedEmail })
    .returning(cols(users))
    .get() as any;
  // L'adresse part non vérifiée : lien de vérification immédiat (no-op si
  // les e-mails sont désactivés — l'inscription ne doit jamais échouer).
  issueEmailVerification(
    drizzle,
    row.id,
    row.display_name,
    normalizedEmail,
    langFromReq(req),
    req,
    false,
  );
  const user = sanitizeUser(row);
  const token = app.jwt.sign({ sub: user.id, username: user.username });
  const refreshToken = issueRefreshToken(drizzle, user.id, req);
  setSessionCookies(reply, req, token, refreshToken);
  return reply.code(201).send({ token, user });
}

export async function loginHandler(
  app: FastifyInstance,
  req: FastifyRequest<{ Body: AuthBody }>,
  reply: FastifyReply,
) {
  const { username, password } = req.body || {};
  if (!username || !password) {
    return reply.code(400).send({ error: apiMsg(req, 'nom d’utilisateur et mot de passe requis') });
  }

  const drizzle = getDrizzle();
  const row = drizzle
    .select(cols(users))
    .from(users)
    .where(eq(users.username, username))
    .get() as any;
  if (!row) return reply.code(401).send({ error: apiMsg(req, 'identifiants invalides') });

  const ok = bcrypt.compareSync(password, row.password_hash);
  if (!ok) return reply.code(401).send({ error: apiMsg(req, 'identifiants invalides') });

  const user = sanitizeUser(row);
  const token = app.jwt.sign({ sub: user.id, username: user.username });
  const refreshToken = issueRefreshToken(drizzle, user.id, req);
  setSessionCookies(reply, req, token, refreshToken);
  return reply.send({ token, user });
}

export async function meHandler(req: FastifyRequest, reply: FastifyReply) {
  const userId = (req as any).user?.sub;
  if (!userId) return reply.code(401).send({ error: apiMsg(req, 'non autorisé') });
  const row = getDrizzle().select(cols(users)).from(users).where(eq(users.id, userId)).get() as any;
  if (!row) return reply.code(404).send({ error: apiMsg(req, 'utilisateur introuvable') });
  return reply.send({ user: sanitizeUser(row) });
}

export async function updateMeHandler(
  req: FastifyRequest<{ Body: UpdateProfilePayload }>,
  reply: FastifyReply,
) {
  const userId = (req as any).user?.sub;
  if (!userId) return reply.code(401).send({ error: apiMsg(req, 'non autorisé') });
  const body = req.body || {};

  const drizzle = getDrizzle();
  const row = getUserRowOr404(req, reply, userId);
  if (!row) return;

  const values: {
    displayName?: string;
    email?: string;
    emailVerifiedAt?: string | null;
    pendingEmail?: string | null;
    tutorialSeenAt?: string | null;
    tutorialTabsDone?: string;
    tutorialDisabled?: number;
    wakeLockDisabled?: number;
  } = {};
  // Post-traitement une fois la ligne mise à jour : adresse à vérifier
  // (changement direct ou en attente), abandon de changement en attente
  // et purges associées.
  let verifyTarget: string | null = null;
  let cancelledPending = false; // changement en attente abandonné
  let emailReplaced = false; // l'adresse ACTIVE a changé
  if (body.displayName !== undefined) {
    const displayName = String(body.displayName).trim();
    if (!displayName || displayName.length > 40) {
      return reply
        .code(400)
        .send({ error: apiMsg(req, 'le nom affiché doit contenir entre 1 et 40 caractères') });
    }
    values.displayName = displayName;
  }
  if (body.email !== undefined) {
    const raw = body.email === null ? '' : String(body.email).trim();
    // Un compte garde TOUJOURS une adresse une fois posée : '' (ou null,
    // envoyé par les vieux bundles) est refusé. Les comptes sans email
    // sont un héritage d'avant son obligation à l'inscription.
    if (!raw) {
      return reply
        .code(400)
        .send({ error: apiMsg(req, 'l’adresse e-mail ne peut pas être retirée') });
    }
    const badEmail = emailError(raw);
    if (badEmail) return reply.code(400).send({ error: badEmail });
    const email = normalizeEmail(raw);
    if (email === row.email) {
      // Même adresse (la casse se normalise) : réécriture idempotente —
      // et abandon d'un éventuel changement en attente (revenir à
      // l'active = renoncer à la nouvelle).
      values.email = email;
      if (row.pending_email) {
        values.pendingEmail = null;
        cancelledPending = true;
      }
    } else if (email === row.pending_email) {
      // Déjà en attente pour cette adresse : réécriture idempotente.
      values.pendingEmail = email;
    } else {
      const clash = drizzle
        .select({ id: users.id })
        .from(users)
        .where(eq(users.email, email))
        .get();
      if (clash) {
        return reply
          .code(409)
          .send({ error: apiMsg(req, 'cette adresse e-mail est déjà utilisée') });
      }
      if (row.email_verified_at) {
        // Adresse actuelle VÉRIFIÉE : elle reste active tant que la
        // nouvelle n'a pas prouvé sa boîte — changement en attente.
        values.pendingEmail = email;
        verifyTarget = email;
      } else {
        // Adresse actuelle absente (compte hérité) ou non vérifiée :
        // rien à protéger, la nouvelle remplace directement et repart
        // de zéro.
        values.email = email;
        values.emailVerifiedAt = null;
        values.pendingEmail = null;
        verifyTarget = email;
        emailReplaced = true;
      }
    }
  }

  if (body.tutorialSeenAt !== undefined) {
    if (body.tutorialSeenAt === null) {
      // Réarmement (« Réinitialiser le tutoriel ») : la visite repart de
      // zéro sur tous les appareils, onglets inclus — et la coupe totale
      // (« Ne plus montrer les tutoriels ») se lève : réinitialiser,
      // c'est vouloir REVOIR les visites.
      values.tutorialSeenAt = null;
      values.tutorialTabsDone = '[]';
      values.tutorialDisabled = 0;
    } else {
      const when = new Date(body.tutorialSeenAt);
      if (Number.isNaN(when.getTime())) {
        return reply.code(400).send({ error: apiMsg(req, 'horodatage de tutoriel invalide') });
      }
      values.tutorialSeenAt = when.toISOString();
    }
  }
  if (body.tutorialTabsDone !== undefined) {
    if (!Array.isArray(body.tutorialTabsDone)) {
      return reply.code(400).send({ error: apiMsg(req, 'liste d’onglets de tutoriel invalide') });
    }
    const ids = [...new Set(body.tutorialTabsDone.filter((id) => typeof id === 'string'))];
    values.tutorialTabsDone = JSON.stringify(ids);
  }
  // Drapeaux booléens du compte (tutoriels, verrou d'écran) : vérité
  // quelconque tranchée dans la lib, « couper » l'emporte.
  Object.assign(values, profileFlagValues(body));
  if (Object.keys(values).length === 0) {
    return reply.code(400).send({ error: apiMsg(req, 'aucun champ à mettre à jour') });
  }

  let updated: any;
  try {
    updated = drizzle
      .update(users)
      .set(values)
      .where(eq(users.id, userId))
      .returning(cols(users))
      .get() as any;
  } catch (err) {
    // Race sur users_pending_email_unique : un autre compte vient de
    // demander la même adresse — même message que le clash d'email.
    if (String(err).includes('users_pending_email_unique')) {
      return reply.code(409).send({ error: apiMsg(req, 'cette adresse e-mail est déjà utilisée') });
    }
    throw err;
  }
  if (emailReplaced) {
    // L'adresse active a changé : les liens de reset en attente pointent
    // vers une boîte qui n'est plus rattachée au compte.
    drizzle.delete(passwordResetTokens).where(eq(passwordResetTokens.userId, userId)).run();
  }
  if (cancelledPending) {
    // Changement abandonné : le lien de vérification en vol vers la
    // nouvelle adresse meurt avec lui.
    drizzle.delete(emailVerificationTokens).where(eq(emailVerificationTokens.userId, userId)).run();
  }
  if (verifyTarget) {
    issueEmailVerification(
      drizzle,
      userId,
      updated.display_name,
      verifyTarget,
      langFromReq(req),
      req,
      Boolean(values.pendingEmail),
    );
  }
  return reply.send({ user: sanitizeUser(updated) });
}

export async function changePasswordHandler(
  req: FastifyRequest<{ Body: ChangePasswordPayload }>,
  reply: FastifyReply,
) {
  const userId = (req as any).user?.sub;
  if (!userId) return reply.code(401).send({ error: apiMsg(req, 'non autorisé') });
  const { currentPassword, newPassword } = req.body || {};
  if (!currentPassword || !newPassword) {
    return reply
      .code(400)
      .send({ error: apiMsg(req, 'mot de passe actuel et nouveau mot de passe requis') });
  }
  if (String(newPassword).length < 6) {
    return reply
      .code(400)
      .send({ error: apiMsg(req, 'le nouveau mot de passe doit faire au moins 6 caractères') });
  }

  const drizzle = getDrizzle();
  const row = getUserRowOr404(req, reply, userId);
  if (!row) return;

  if (!bcrypt.compareSync(currentPassword, row.password_hash)) {
    return reply.code(400).send({ error: apiMsg(req, 'mot de passe actuel incorrect') });
  }

  const hash = bcrypt.hashSync(newPassword, BCRYPT_ROUNDS);
  drizzle.update(users).set({ passwordHash: hash }).where(eq(users.id, userId)).run();
  // Mot de passe changé depuis la session : toute demande de reset en
  // attente est obsolète, et TOUTES les sessions (refresh tokens de tous
  // les appareils) meurent — le JWT en cours reste valable jusqu'à
  // expiration (stateless), mais rien ne pourra plus le renouveler.
  drizzle.delete(passwordResetTokens).where(eq(passwordResetTokens.userId, userId)).run();
  revokeAllRefreshTokens(drizzle, userId);
  return reply.send({ user: sanitizeUser(row) });
}
