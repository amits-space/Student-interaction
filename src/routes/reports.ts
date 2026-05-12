import { Hono } from 'hono';
import { Env, Variables } from '../types';
import { authMiddleware } from '../middleware/auth';
import { createReportSchema } from '../lib/validate';
import { generateUUID } from '../lib/uuid';

const app = new Hono<{ Bindings: Env; Variables: Variables }>();

app.post('/', authMiddleware, async (c) => {
  const user = c.get('user');
  const body = await c.req.json();
  
  const result = createReportSchema.safeParse(body);
  if (!result.success) return c.json({ error: 'Validation failed', details: result.error.format() }, 400);

  const { content_type, content_id, reason } = result.data;

  // Simple validation to check if content exists could be added here
  
  const id = generateUUID();
  await c.env.DB.prepare(
    'INSERT INTO reports (id, reporter_id, content_type, content_id, reason, created_at) VALUES (?, ?, ?, ?, ?, ?)'
  ).bind(id, user.id, content_type, content_id, reason, new Date().toISOString()).run();

  const report = await c.env.DB.prepare('SELECT * FROM reports WHERE id = ?').bind(id).first();

  return c.json({ data: report }, 201);
});

export default app;
