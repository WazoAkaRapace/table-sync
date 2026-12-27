/**
 * Handlers « session » des routes auth : refresh (rotation du cookie), jeton
 * lisible par le JS et logout.
 * (découpage ratchet 700 l. : déplacement verbatim depuis routes/auth.ts —
 * les corps de handlers ne changent pas d'un caractère ; le registrar
 * `authRoutes` reste dans routes/auth.ts).
 */

import { eq } from 'drizzle-orm';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { getDrizzle } from '../../db/drizzle.ts';
import { cols } from '../../db/projections.ts';
import { users } from '../../db/schema.ts';
import { sanitizeUser, setSessionCookies } from '../../auth/account.ts';
import {
  ACCESS_COOKIE_NAME,
  accessCookieOptions,
  purgeStaleRefreshTokens,
  REFRESH_COOKIE_NAME,
  refreshCookieOptions,
  revokeRefreshToken,
  rotateRefreshToken,
} from '../../auth/refresh.ts';
import { apiMsg } from '../messages.ts';

export async function refreshHandler(
  app: FastifyInstance,
  req: FastifyRequest,
  reply: FastifyReply,
) {
  const raw = req.cookies[REFRESH_COOKIE_NAME] || '';
  if (!raw) {
    return reply.code(400).send({ error: apiMsg(req, 'jeton de rafraîchissement requis') });
  }

  const result = rotateRefreshToken(getDrizzle(), String(raw));
  if (!result) {
    // Inconnu/expiré/révoqué (et famille déjà tuée dans ce dernier cas).
    // Les miettes mortes ne survivent pas : le prochain login les repose.
    reply.clearCookie(REFRESH_COOKIE_NAME, refreshCookieOptions(req));
    reply.clearCookie(ACCESS_COOKIE_NAME, accessCookieOptions(req));
    return reply
      .code(401)
      .send({ error: apiMsg(req, 'jeton de rafraîchissement invalide ou expiré') });
  }

  // Hygiène best-effort : purge des lignes mortes depuis plus d'un cycle.
  const drizzle = getDrizzle();
  purgeStaleRefreshTokens(drizzle);

  const row = drizzle
    .select(cols(users))
    .from(users)
    .where(eq(users.id, result.userId))
    .get() as any;
  if (!row) {
    return reply.code(401).send({ error: apiMsg(req, 'utilisateur introuvable') });
  }
  const user = sanitizeUser(row);
  const token = app.jwt.sign({ sub: user.id, username: user.username });
  setSessionCookies(reply, req, token, result.raw);
  return reply.send({ token, user });
}

export async function tokenHandler(req: FastifyRequest, reply: FastifyReply) {
  const token =
    (req as any).tsAccessSource === 'cookie'
      ? req.cookies[ACCESS_COOKIE_NAME]
      : String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  return reply.send({ token });
}

export async function logoutHandler(req: FastifyRequest, reply: FastifyReply) {
  // Le JWT reste stateless (le client jette sa mémoire) ; le refresh token
  // du cookie est révoqué — l'appareil ne pourra plus se rafraîchir — et
  // les deux cookies sont effacés. Le navigateur pose ts_refresh tout seul
  // sur /api/auth ; sans cookie (session déjà morte), juste un ménage.
  const drizzle = getDrizzle();
  const cookieRaw = req.cookies[REFRESH_COOKIE_NAME];
  if (cookieRaw) revokeRefreshToken(drizzle, cookieRaw);
  reply.clearCookie(REFRESH_COOKIE_NAME, refreshCookieOptions(req));
  reply.clearCookie(ACCESS_COOKIE_NAME, accessCookieOptions(req));
  return reply.code(204).send();
}
