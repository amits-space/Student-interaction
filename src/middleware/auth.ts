import { Context, Next } from 'hono';
import { verifyToken } from '../lib/jwt';
import { Env, Variables, AuthUser } from '../types';

export const authMiddleware = async (c: Context<{ Bindings: Env; Variables: Variables }>, next: Next) => {
  const authHeader = c.req.header('Authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return c.json({ error: 'Unauthorized', code: 'UNAUTHORIZED' }, 401);
  }

  const token = authHeader.split(' ')[1];
  const payload = await verifyToken(token, c.env.JWT_SECRET);

  if (!payload) {
    return c.json({ error: 'Invalid or expired token', code: 'INVALID_TOKEN' }, 401);
  }

  // Fetch user from DB to ensure they exist and aren't banned
  const user = await c.env.DB.prepare('SELECT id, usn, email, name, role, avatar_url, is_banned FROM users WHERE id = ?')
    .bind(payload.sub)
    .first<AuthUser>();

  if (!user) {
    return c.json({ error: 'User not found', code: 'USER_NOT_FOUND' }, 401);
  }

  if (user.is_banned === 1) {
    return c.json({ error: 'Account banned', code: 'ACCOUNT_BANNED' }, 403);
  }

  c.set('user', user);
  await next();
};
