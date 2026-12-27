/**
 * Handlers « e-mail & jetons » des routes auth : mot de passe oublié, reset
 * par jeton, vérification d'adresse et renvoi du lien de vérification.
 * (découpage ratchet 700 l. : déplacement verbatim depuis routes/auth.ts —
 * les corps de handlers ne changent pas d'un caractère ; le registrar
 * `authRoutes` reste dans routes/auth.ts).
 */

import { randomBytes } from 'node:crypto';
import type {
  ForgotPasswordPayload,
  ResetPasswordPayload,
  VerifyEmailPayload,
} from '@table-sync/shared';
import bcrypt from 'bcryptjs';
import { and, eq, gt, isNull, sql } from 'drizzle-orm';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { getDrizzle } from '../../db/drizzle.ts';
import { getDb } from '../../db/index.ts';
import { cols } from '../../db/projections.ts';
import { emailVerificationTokens, passwordResetTokens, users } from '../../db/schema.ts';
import { emailEnabled } from '../../email/config.ts';
import { appAssets, appLinkBase } from '../../email/links.ts';
import { sendEmail } from '../../email/send.ts';
import { buildResetPasswordEmail } from '../../email/templates/reset-password.ts';
import {
  emailError,
  issueEmailVerification,
  normalizeEmail,
  sanitizeUser,
  setSessionCookies,
} from '../../auth/account.ts';
import { issueRefreshToken } from '../../auth/refresh.ts';
import { sha256Hex } from '../../auth/tokens.ts';
import { BCRYPT_ROUNDS } from './auth-handlers.ts';
import { getUserRowOr404 } from './membership.ts';
import { langFromReq } from '../lang.ts';
import { apiMsg } from '../messages.ts';

/** Durée de validité d'un lien de réinitialisation. */
const RESET_TTL_MINUTES = 60;
/** Anti-bombardement : une demande par utilisateur et par fenêtre (silencieux). */
const RESET_COOLDOWN_SECONDS = 60;
const VERIFY_COOLDOWN_SECONDS = 60;

export async function forgotPasswordHandler(
  req: FastifyRequest<{ Body: ForgotPasswordPayload }>,
  reply: FastifyReply,
) {
  const { email } = req.body || {};
  if (!email) {
    return reply.code(400).send({ error: apiMsg(req, 'adresse e-mail requise') });
  }
  const badEmail = emailError(String(email));
  if (badEmail) return reply.code(400).send({ error: badEmail });
  if (!emailEnabled) {
    return reply
      .code(503)
      .send({ error: apiMsg(req, 'les e-mails sont désactivés sur ce serveur') });
  }

  const requested = req.body?.locale;
  const locale: 'fr' | 'en' =
    requested === 'en' || requested === 'fr' ? requested : langFromReq(req);

  const drizzle = getDrizzle();
  const row = drizzle
    .select(cols(users))
    .from(users)
    .where(eq(users.email, normalizeEmail(String(email))))
    .get() as any;

  if (row?.email) {
    // Cooldown : une demande par utilisateur et par minute — la réponse
    // reste 200 identique, seul l'envoi est silencieusement sauté.
    const recent = drizzle
      .select({ id: passwordResetTokens.id })
      .from(passwordResetTokens)
      .where(
        and(
          eq(passwordResetTokens.userId, row.id),
          isNull(passwordResetTokens.usedAt),
          gt(
            passwordResetTokens.createdAt,
            sql`datetime('now', ${`-${RESET_COOLDOWN_SECONDS} seconds`})`,
          ),
        ),
      )
      .get();
    if (!recent) {
      // Un seul jeton actif : les précédents non consommés sont remplacés.
      drizzle.delete(passwordResetTokens).where(eq(passwordResetTokens.userId, row.id)).run();
      const rawToken = randomBytes(32).toString('base64url');
      drizzle
        .insert(passwordResetTokens)
        .values({
          userId: row.id,
          tokenHash: sha256Hex(rawToken),
          locale,
          expiresAt: sql`datetime('now', ${`+${RESET_TTL_MINUTES} minutes`})`,
        })
        .run();

      // Base du lien : APP_URL configuré, sinon l'Origin de la requête
      // (correct en dev via le proxy Vite comme derrière nginx — le web
      // et l'API partagent l'origine publique).
      const link = `${appLinkBase(req)}/reinitialiser-mot-de-passe?token=${rawToken}`;
      void sendEmail({
        to: row.email,
        toName: row.display_name,
        ...buildResetPasswordEmail(row.display_name, link, locale, appAssets(req)),
      });
    }
  }
  return reply.send({ ok: true });
}

export async function resetPasswordHandler(
  app: FastifyInstance,
  req: FastifyRequest<{ Body: ResetPasswordPayload }>,
  reply: FastifyReply,
) {
  const { token, newPassword } = req.body || {};
  if (!token || !newPassword) {
    return reply.code(400).send({ error: apiMsg(req, 'jeton et nouveau mot de passe requis') });
  }
  if (String(newPassword).length < 6) {
    return reply
      .code(400)
      .send({ error: apiMsg(req, 'le nouveau mot de passe doit faire au moins 6 caractères') });
  }

  const drizzle = getDrizzle();
  const resetRow = drizzle
    .select()
    .from(passwordResetTokens)
    .where(
      and(
        eq(passwordResetTokens.tokenHash, sha256Hex(String(token))),
        isNull(passwordResetTokens.usedAt),
        gt(passwordResetTokens.expiresAt, sql`datetime('now')`),
      ),
    )
    .get() as any;
  const invalidLink = () =>
    reply.code(400).send({ error: apiMsg(req, 'lien de réinitialisation invalide ou expiré') });
  if (!resetRow) return invalidLink();

  const userRow = drizzle
    .select(cols(users))
    .from(users)
    .where(eq(users.id, resetRow.userId))
    .get() as any;
  if (!userRow) return invalidLink();

  const hash = bcrypt.hashSync(String(newPassword), BCRYPT_ROUNDS);
  // NB : getDb().transaction(fn) RETOURNE la fonction transaction — il faut
  // l'invoquer (pattern `})();`, cf. inventory.ts).
  getDb().transaction(() => {
    drizzle.update(users).set({ passwordHash: hash }).where(eq(users.id, userRow.id)).run();
    // Le clic sur le lien e-mail prouve la maîtrise de la boîte : un reset
    // réussi vaut vérification de l'adresse (si elle ne l'était pas).
    if (!userRow.email_verified_at) {
      drizzle
        .update(users)
        .set({ emailVerifiedAt: sql`datetime('now')` })
        .where(eq(users.id, userRow.id))
        .run();
      userRow.email_verified_at = 'now';
    }
    // Usage unique + hygiène : les autres demandes en attente meurent.
    drizzle
      .update(passwordResetTokens)
      .set({ usedAt: sql`datetime('now')` })
      .where(eq(passwordResetTokens.id, resetRow.id))
      .run();
    drizzle
      .delete(passwordResetTokens)
      .where(and(eq(passwordResetTokens.userId, userRow.id), isNull(passwordResetTokens.usedAt)))
      .run();
  })();

  const user = sanitizeUser(userRow);
  const jwtToken = app.jwt.sign({ sub: user.id, username: user.username });
  const refreshToken = issueRefreshToken(drizzle, user.id, req);
  setSessionCookies(reply, req, jwtToken, refreshToken);
  return reply.send({ token: jwtToken, user });
}

export async function verifyEmailHandler(
  req: FastifyRequest<{ Body: VerifyEmailPayload }>,
  reply: FastifyReply,
) {
  const { token } = req.body || {};
  if (!token) {
    return reply.code(400).send({ error: apiMsg(req, 'jeton de vérification requis') });
  }

  const drizzle = getDrizzle();
  const tokenRow = drizzle
    .select()
    .from(emailVerificationTokens)
    .where(
      and(
        eq(emailVerificationTokens.tokenHash, sha256Hex(String(token))),
        isNull(emailVerificationTokens.usedAt),
        gt(emailVerificationTokens.expiresAt, sql`datetime('now')`),
      ),
    )
    .get() as any;
  const invalidLink = () =>
    reply.code(400).send({ error: apiMsg(req, 'lien de vérification invalide ou expiré') });
  if (!tokenRow) return invalidLink();

  const row = drizzle
    .select(cols(users))
    .from(users)
    .where(eq(users.id, tokenRow.userId))
    .get() as any;
  if (!row) return invalidLink();

  const applyChange = row.pending_email !== null;
  if (applyChange) {
    // La cible a pu être claimée par un autre compte entre la demande et
    // le clic — reverifié ici, dans la transaction, avant le remplacement.
    const clash = drizzle
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, row.pending_email))
      .get();
    if (clash) {
      // Le lien est consommé (usage unique) mais l'adresse ne peut pas
      // prendre le compte : le changement devra être redemandé.
      drizzle
        .delete(emailVerificationTokens)
        .where(eq(emailVerificationTokens.userId, row.id))
        .run();
      return reply.code(409).send({ error: apiMsg(req, 'cette adresse e-mail est déjà utilisée') });
    }
  }

  try {
    getDb().transaction(() => {
      if (applyChange) {
        drizzle
          .update(users)
          .set({
            email: row.pending_email,
            emailVerifiedAt: sql`datetime('now')`,
            pendingEmail: null,
          })
          .where(eq(users.id, row.id))
          .run();
        // L'adresse active vient de changer : les liens de reset en
        // attente pointent vers l'ancienne boîte.
        drizzle.delete(passwordResetTokens).where(eq(passwordResetTokens.userId, row.id)).run();
      } else {
        drizzle
          .update(users)
          .set({ emailVerifiedAt: sql`datetime('now')` })
          .where(eq(users.id, row.id))
          .run();
      }
      drizzle
        .update(emailVerificationTokens)
        .set({ usedAt: sql`datetime('now')` })
        .where(eq(emailVerificationTokens.id, tokenRow.id))
        .run();
      drizzle
        .delete(emailVerificationTokens)
        .where(
          and(eq(emailVerificationTokens.userId, row.id), isNull(emailVerificationTokens.usedAt)),
        )
        .run();
    })();
  } catch (err) {
    if (String(err).includes('users_email_unique')) {
      return reply.code(409).send({ error: apiMsg(req, 'cette adresse e-mail est déjà utilisée') });
    }
    throw err;
  }

  const fresh = drizzle.select(cols(users)).from(users).where(eq(users.id, row.id)).get() as any;
  return reply.send({ user: sanitizeUser(fresh) });
}

export async function resendVerificationHandler(req: FastifyRequest, reply: FastifyReply) {
  const userId = (req as any).user?.sub;
  if (!userId) return reply.code(401).send({ error: apiMsg(req, 'non autorisé') });
  if (!emailEnabled) {
    return reply
      .code(503)
      .send({ error: apiMsg(req, 'les e-mails sont désactivés sur ce serveur') });
  }

  const row = getUserRowOr404(req, reply, userId);
  if (!row) return;

  const target = row.pending_email ?? row.email;
  if (!target || (row.email_verified_at && !row.pending_email)) {
    return reply.code(400).send({ error: apiMsg(req, 'aucune adresse e-mail à vérifier') });
  }

  // Cooldown silencieux d'une minute (même convention que forgot/reset).
  const recent = getDrizzle()
    .select({ id: emailVerificationTokens.id })
    .from(emailVerificationTokens)
    .where(
      and(
        eq(emailVerificationTokens.userId, userId),
        isNull(emailVerificationTokens.usedAt),
        gt(
          emailVerificationTokens.createdAt,
          sql`datetime('now', ${`-${VERIFY_COOLDOWN_SECONDS} seconds`})`,
        ),
      ),
    )
    .get();
  if (recent) return reply.send({ ok: true });

  issueEmailVerification(
    getDrizzle(),
    userId,
    row.display_name,
    target,
    langFromReq(req),
    req,
    row.pending_email !== null,
  );
  return reply.send({ ok: true });
}
