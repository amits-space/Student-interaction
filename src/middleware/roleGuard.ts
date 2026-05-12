import { Context, Next } from 'hono';
import { Env, Variables, UserRole } from '../types';

export const requireRole = (role: UserRole) => {
  return async (c: Context<{ Bindings: Env; Variables: Variables }>, next: Next) => {
    const user = c.get('user');
    
    if (!user) {
      return c.json({ error: 'Unauthorized', code: 'UNAUTHORIZED' }, 401);
    }
    
    if (user.role !== role) {
      return c.json({ error: 'Forbidden: Insufficient permissions', code: 'FORBIDDEN' }, 403);
    }
    
    await next();
  };
};
