/**
 * Auth routes: register, login, me, logout, profile & password updates.
 * Passwords hashed with bcrypt. JWT issued on login/register.
 *
 * L'email est stocké normalisé (trim + minuscules) : l'unicité est
 * effectivement insensible à la casse sans COLLATE NOCASE, donc sans
 * rebuild de la table users (qui perdrait le NOCASE de `username`).
 *
 * Découpage ratchet 700 l. : les corps de handlers sont déplacés verbatim vers
 * routes/lib/auth-*.ts ; ce fichier reste LE registrar (une seule fonction
 * exportée, toutes les routes déclarées ici).
 */

import type {
  ChangePasswordPayload,
  ForgotPasswordPayload,
  ResetPasswordPayload,
  UpdateProfilePayload,
  VerifyEmailPayload,
} from '@table-sync/shared';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import {
  changePasswordHandler,
  loginHandler,
  meHandler,
  registerHandler,
  type AuthBody,
  updateMeHandler,
} from './lib/auth-handlers.ts';
import {
  forgotPasswordHandler,
  resendVerificationHandler,
  resetPasswordHandler,
  verifyEmailHandler,
} from './lib/auth-email-token-handlers.ts';
import { logoutHandler, refreshHandler, tokenHandler } from './lib/auth-session-handlers.ts';
import {
  ChangePasswordBody,
  ForgotPasswordBody,
  LoginBody,
  NoBody,
  RegisterBody,
  ResetPasswordBody,
  UpdateProfileBody,
  VerifyEmailBody,
} from '../validation.ts';

export async function authRoutes(app: FastifyInstance) {
  // ---------- Register ----------
  app.post(
    '/register',
    { schema: { body: RegisterBody } },
    async (req: FastifyRequest<{ Body: AuthBody }>, reply: FastifyReply) =>
      registerHandler(app, req, reply),
  );

  // ---------- Login ----------
  app.post(
    '/login',
    { schema: { body: LoginBody } },
    async (req: FastifyRequest<{ Body: AuthBody }>, reply: FastifyReply) =>
      loginHandler(app, req, reply),
  );

  // ---------- Me (current user) ----------
  app.get(
    '/me',
    { onRequest: [(app as any).authenticate] },
    async (req: FastifyRequest, reply: FastifyReply) => meHandler(req, reply),
  );

  // ---------- Update my profile (display name, email) ----------
  app.patch(
    '/me',
    { onRequest: [(app as any).authenticate], schema: { body: UpdateProfileBody } },
    async (req: FastifyRequest<{ Body: UpdateProfilePayload }>, reply: FastifyReply) =>
      updateMeHandler(req, reply),
  );

  // ---------- Change my password ----------
  app.post(
    '/password',
    { onRequest: [(app as any).authenticate], schema: { body: ChangePasswordBody } },
    async (req: FastifyRequest<{ Body: ChangePasswordPayload }>, reply: FastifyReply) =>
      changePasswordHandler(req, reply),
  );

  // ---------- Forgot password (public) ----------
  // Réponse TOUJOURS générique 200 {ok:true} : ne pas révéler si l'adresse
  // correspond à un compte (anti-énumération). Le mail part en fire-and-forget.
  app.post(
    '/forgot-password',
    { schema: { body: ForgotPasswordBody } },
    async (req: FastifyRequest<{ Body: ForgotPasswordPayload }>, reply: FastifyReply) =>
      forgotPasswordHandler(req, reply),
  );

  // ---------- Reset password (public) ----------
  // Invalide/expiré/consommé/mot de passe trop court : même erreur 400 — rien
  // à révéler. Succès = AuthResponse (auto-login : l'utilisateur a prouvé la
  // maîtrise de l'adresse e-mail du compte).
  app.post(
    '/reset-password',
    { schema: { body: ResetPasswordBody } },
    async (req: FastifyRequest<{ Body: ResetPasswordPayload }>, reply: FastifyReply) =>
      resetPasswordHandler(app, req, reply),
  );

  // ---------- Verify email (public) ----------
  // Atterrissage du lien de vérification. Le clic peut venir d'un appareil
  // déconnecté : pas d'auth requise — le jeton EST la preuve. Avec un
  // changement en attente, la nouvelle adresse ne prend le compte qu'ici.
  app.post(
    '/verify-email',
    { schema: { body: VerifyEmailBody } },
    async (req: FastifyRequest<{ Body: VerifyEmailPayload }>, reply: FastifyReply) =>
      verifyEmailHandler(req, reply),
  );

  // ---------- Resend verification link (authenticated) ----------
  app.post(
    '/verify-email/resend',
    { onRequest: [(app as any).authenticate], schema: { body: NoBody } },
    async (req: FastifyRequest, reply: FastifyReply) => resendVerificationHandler(req, reply),
  );

  // ---------- Refresh (public : le refresh token EST la preuve) ----------
  // Rotation intégrale : le jeton présenté est consommé, un neuf part avec un
  // JWT frais et un utilisateur complet (même forme que login). Une
  // réutilisation de jeton consommé tue la famille côté helper (rotateRefreshToken)
  // — le client purgera sur le 401. La preuve arrive UNIQUEMENT par cookie
  // HttpOnly ts_refresh (l'en-tête/corps de transition PR #127 n'ont jamais été
  // déployés : chemin supprimé sans grâce).
  app.post(
    '/refresh',
    { schema: { body: NoBody } },
    async (req: FastifyRequest, reply: FastifyReply) => refreshHandler(app, req, reply),
  );

  // ---------- Token lisible JS (authentifié : cookie ts_access ou header) ----------
  // Le compromis assumé de la bascule cookies : WS (sous-protocole) et URLs
  // d'images (?token=) exigent un JWT que le JS peut LIRE — le cookie HttpOnly
  // ne sortira jamais du navigateur autrement que par cet échange contrôlé.
  // Sous le garde global (PAS d'allowlist) : présenter un cookie valide est la
  // preuve. Le jeton renvoyé est EXACTEMENT celui qui vient d'être vérifié
  // (même signature que le cookie) — 24 h de vie, jamais persisté côté client.
  app.get('/token', async (req: FastifyRequest, reply: FastifyReply) => tokenHandler(req, reply));

  // ---------- Logout ----------
  app.post('/logout', { schema: { body: NoBody } }, async (req, reply) =>
    logoutHandler(req, reply),
  );
}
