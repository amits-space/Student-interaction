import { Hono } from 'hono';
import { Env, Variables } from '../types';
import { authMiddleware } from '../middleware/auth';
import { updateProfileSchema } from '../lib/validate';

const app = new Hono<{ Bindings: Env; Variables: Variables }>();

app.get('/:id', async (c) => {
  const id = c.req.param('id');
  const user = await c.env.DB.prepare('SELECT id, name, usn, avatar_url, created_at FROM users WHERE id = ?')
    .bind(id)
    .first();

  if (!user) {
    return c.json({ error: 'User not found' }, 404);
  }

  const threadCount = await c.env.DB.prepare('SELECT COUNT(*) as count FROM threads WHERE author_id = ? AND is_deleted = 0')
    .bind(id)
    .first<{ count: number }>();

  const resourceCount = await c.env.DB.prepare('SELECT COUNT(*) as count FROM resources WHERE uploader_id = ? AND is_approved = 1')
    .bind(id)
    .first<{ count: number }>();

  return c.json({
    data: {
      ...user,
      thread_count: threadCount?.count || 0,
      resource_count: resourceCount?.count || 0,
    },
  });
});

app.patch('/me', authMiddleware, async (c) => {
  const user = c.get('user');
  const body = await c.req.json();
  const result = updateProfileSchema.safeParse(body);

  if (!result.success) {
    return c.json({ error: 'Validation failed', details: result.error.format() }, 400);
  }

  const { name, avatar_url } = result.data;
  
  if (name !== undefined && avatar_url !== undefined) {
    await c.env.DB.prepare('UPDATE users SET name = ?, avatar_url = ? WHERE id = ?')
      .bind(name, avatar_url, user.id)
      .run();
  } else if (name !== undefined) {
    await c.env.DB.prepare('UPDATE users SET name = ? WHERE id = ?')
      .bind(name, user.id)
      .run();
  } else if (avatar_url !== undefined) {
    await c.env.DB.prepare('UPDATE users SET avatar_url = ? WHERE id = ?')
      .bind(avatar_url, user.id)
      .run();
  }

  const updatedUser = await c.env.DB.prepare('SELECT id, usn, email, name, role, avatar_url, is_banned FROM users WHERE id = ?')
    .bind(user.id)
    .first();

  return c.json({ data: updatedUser });
});

export default app;
