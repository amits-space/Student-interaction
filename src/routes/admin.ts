import { Hono } from 'hono';
import { Env, Variables } from '../types';
import { authMiddleware } from '../middleware/auth';
import { requireRole } from '../middleware/roleGuard';
import { banUserSchema, resolveReportSchema } from '../lib/validate';

const app = new Hono<{ Bindings: Env; Variables: Variables }>();

app.use('*', authMiddleware, requireRole('admin'));

app.get('/users', async (c) => {
  const { page = '1', search, role, is_banned } = c.req.query();
  const limit = 20;
  const offset = (parseInt(page, 10) - 1) * limit;

  let query = 'SELECT id, usn, email, name, role, is_banned, created_at FROM users WHERE 1=1';
  const params: any[] = [];

  if (search) {
    query += ' AND (name LIKE ? OR email LIKE ? OR usn LIKE ?)';
    params.push(`%${search}%`, `%${search}%`, `%${search}%`);
  }
  if (role) {
    query += ' AND role = ?';
    params.push(role);
  }
  if (is_banned !== undefined) {
    query += ' AND is_banned = ?';
    params.push(is_banned === 'true' ? 1 : 0);
  }

  query += ' ORDER BY created_at DESC LIMIT ? OFFSET ?';
  params.push(limit, offset);

  const { results } = await c.env.DB.prepare(query).bind(...params).all();

  return c.json({
    data: results,
    pagination: { page: parseInt(page, 10), limit }
  });
});

app.patch('/users/:id/ban', async (c) => {
  const id = c.req.param('id');
  const body = await c.req.json();
  const result = banUserSchema.safeParse(body);
  
  if (!result.success) return c.json({ error: 'Validation failed' }, 400);

  const is_banned = result.data.banned ? 1 : 0;
  await c.env.DB.prepare('UPDATE users SET is_banned = ? WHERE id = ?').bind(is_banned, id).run();

  return c.json({ data: { id, is_banned } });
});

app.get('/reports', async (c) => {
  const { status = 'pending', content_type, page = '1' } = c.req.query();
  const limit = 20;
  const offset = (parseInt(page, 10) - 1) * limit;

  let query = `
    SELECT r.*, u.name as reporter_name 
    FROM reports r JOIN users u ON r.reporter_id = u.id 
    WHERE r.status = ?
  `;
  const params: any[] = [status];

  if (content_type) {
    query += ' AND r.content_type = ?';
    params.push(content_type);
  }

  query += ' ORDER BY r.created_at ASC LIMIT ? OFFSET ?';
  params.push(limit, offset);

  const { results } = await c.env.DB.prepare(query).bind(...params).all();

  return c.json({
    data: results,
    pagination: { page: parseInt(page, 10), limit }
  });
});

app.patch('/reports/:id', async (c) => {
  const id = c.req.param('id');
  const admin = c.get('user');
  const body = await c.req.json();
  
  const result = resolveReportSchema.safeParse(body);
  if (!result.success) return c.json({ error: 'Validation failed', details: result.error.format() }, 400);

  const { status, action } = result.data;
  const report = await c.env.DB.prepare('SELECT * FROM reports WHERE id = ?').bind(id).first<{ content_type: string, content_id: string }>();
  
  if (!report) return c.json({ error: 'Report not found' }, 404);

  // Take action if specified
  if (action === 'delete_content') {
    if (report.content_type === 'thread') {
      await c.env.DB.prepare('UPDATE threads SET is_deleted = 1 WHERE id = ?').bind(report.content_id).run();
    } else if (report.content_type === 'reply') {
      await c.env.DB.prepare('UPDATE replies SET is_deleted = 1 WHERE id = ?').bind(report.content_id).run();
    } else if (report.content_type === 'resource') {
      // In real scenario, delete from R2 as well, but keeping simple here
      await c.env.DB.prepare('DELETE FROM resources WHERE id = ?').bind(report.content_id).run();
    }
  } else if (action === 'ban_user') {
    let authorQuery = '';
    if (report.content_type === 'thread') authorQuery = 'SELECT author_id as uid FROM threads WHERE id = ?';
    else if (report.content_type === 'reply') authorQuery = 'SELECT author_id as uid FROM replies WHERE id = ?';
    else if (report.content_type === 'resource') authorQuery = 'SELECT uploader_id as uid FROM resources WHERE id = ?';
    
    const target = await c.env.DB.prepare(authorQuery).bind(report.content_id).first<{ uid: string }>();
    if (target) {
      await c.env.DB.prepare('UPDATE users SET is_banned = 1 WHERE id = ?').bind(target.uid).run();
    }
  }

  await c.env.DB.prepare('UPDATE reports SET status = ?, resolved_by = ? WHERE id = ?').bind(status, admin.id, id).run();

  return c.json({ data: { success: true } });
});

app.get('/stats', async (c) => {
  const total_users = await c.env.DB.prepare('SELECT COUNT(*) as count FROM users').first<{ count: number }>();
  const total_threads = await c.env.DB.prepare('SELECT COUNT(*) as count FROM threads WHERE is_deleted = 0').first<{ count: number }>();
  const total_resources = await c.env.DB.prepare('SELECT COUNT(*) as count FROM resources WHERE is_approved = 1').first<{ count: number }>();
  const pending_reports = await c.env.DB.prepare("SELECT COUNT(*) as count FROM reports WHERE status = 'pending'").first<{ count: number }>();
  
  const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
  const new_users_this_week = await c.env.DB.prepare('SELECT COUNT(*) as count FROM users WHERE created_at > ?').bind(weekAgo).first<{ count: number }>();
  const new_threads_this_week = await c.env.DB.prepare('SELECT COUNT(*) as count FROM threads WHERE created_at > ? AND is_deleted = 0').bind(weekAgo).first<{ count: number }>();

  return c.json({
    data: {
      total_users: total_users?.count || 0,
      total_threads: total_threads?.count || 0,
      total_resources: total_resources?.count || 0,
      pending_reports: pending_reports?.count || 0,
      new_users_this_week: new_users_this_week?.count || 0,
      new_threads_this_week: new_threads_this_week?.count || 0,
    }
  });
});

export default app;
