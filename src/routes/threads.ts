import { Hono } from 'hono';
import { Env, Variables } from '../types';
import { authMiddleware } from '../middleware/auth';
import { createThreadSchema, updateThreadSchema, voteSchema } from '../lib/validate';
import { generateUUID } from '../lib/uuid';

const app = new Hono<{ Bindings: Env; Variables: Variables }>();

app.get('/', async (c) => {
  const { page = '1', limit = '10', tag, search, sort = 'latest' } = c.req.query();
  const pageNum = parseInt(page, 10);
  const limitNum = parseInt(limit, 10);
  const offset = (pageNum - 1) * limitNum;

  // Simplistic auth check just to extract user if present for vote status
  const authHeader = c.req.header('Authorization');
  let currentUserId: string | null = null;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const { verifyToken } = await import('../lib/jwt');
    const token = authHeader.split(' ')[1];
    const payload = await verifyToken(token, c.env.JWT_SECRET);
    if (payload) currentUserId = payload.sub;
  }

  let query = `
    SELECT t.*, u.name as author_name, u.avatar_url,
    (SELECT COUNT(*) FROM replies r WHERE r.thread_id = t.id AND r.is_deleted = 0) as reply_count
  `;
  
  if (currentUserId) {
    query += `, (SELECT vote FROM thread_votes tv WHERE tv.thread_id = t.id AND tv.user_id = '${currentUserId}') as user_vote`;
  } else {
    query += `, 0 as user_vote`;
  }

  query += ` FROM threads t JOIN users u ON t.author_id = u.id WHERE t.is_deleted = 0`;

  const params: any[] = [];

  if (tag) {
    query += ` AND t.tags LIKE ?`;
    params.push(`%${tag}%`); // simplistic JSON array check
  }

  if (search) {
    query += ` AND (t.title LIKE ? OR t.body LIKE ?)`;
    params.push(`%${search}%`, `%${search}%`);
  }

  if (sort === 'top') {
    query += ` ORDER BY t.upvotes DESC, t.created_at DESC`;
  } else {
    query += ` ORDER BY t.created_at DESC`;
  }

  query += ` LIMIT ? OFFSET ?`;
  params.push(limitNum, offset);

  const { results } = await c.env.DB.prepare(query).bind(...params).all();

  // Parse tags
  const formattedResults = results.map((r: any) => ({
    ...r,
    tags: JSON.parse(r.tags || '[]')
  }));

  return c.json({
    data: formattedResults,
    pagination: {
      page: pageNum,
      limit: limitNum,
      // skipping total count query for brevity, it's similar to above
    }
  });
});

app.get('/:id', async (c) => {
  const id = c.req.param('id');
  const thread = await c.env.DB.prepare(`
    SELECT t.*, u.name as author_name, u.avatar_url 
    FROM threads t JOIN users u ON t.author_id = u.id 
    WHERE t.id = ? AND t.is_deleted = 0
  `).bind(id).first();

  if (!thread) {
    return c.json({ error: 'Thread not found' }, 404);
  }

  thread.tags = JSON.parse((thread.tags as string) || '[]');

  const { results: replies } = await c.env.DB.prepare(`
    SELECT r.*, u.name as author_name, u.avatar_url
    FROM replies r JOIN users u ON r.author_id = u.id
    WHERE r.thread_id = ? AND r.is_deleted = 0 AND r.parent_reply_id IS NULL
    ORDER BY r.created_at ASC
  `).bind(id).all();

  return c.json({ data: { ...thread, replies } });
});

app.post('/', authMiddleware, async (c) => {
  const user = c.get('user');
  const body = await c.req.json();
  const result = createThreadSchema.safeParse(body);
  
  if (!result.success) {
    return c.json({ error: 'Validation failed', details: result.error.format() }, 400);
  }

  const { title, body: threadBody, tags } = result.data;
  const id = generateUUID();
  const now = new Date().toISOString();

  await c.env.DB.prepare(
    'INSERT INTO threads (id, author_id, title, body, tags, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).bind(id, user.id, title, threadBody, JSON.stringify(tags), now, now).run();

  const thread = await c.env.DB.prepare('SELECT * FROM threads WHERE id = ?').bind(id).first();
  if(thread) thread.tags = JSON.parse(thread.tags as string);

  return c.json({ data: thread }, 201);
});

app.patch('/:id', authMiddleware, async (c) => {
  const id = c.req.param('id');
  const user = c.get('user');
  const body = await c.req.json();
  
  const thread = await c.env.DB.prepare('SELECT author_id FROM threads WHERE id = ? AND is_deleted = 0').bind(id).first<{ author_id: string }>();
  
  if (!thread) return c.json({ error: 'Thread not found' }, 404);
  if (thread.author_id !== user.id) return c.json({ error: 'Forbidden' }, 403);

  const result = updateThreadSchema.safeParse(body);
  if (!result.success) return c.json({ error: 'Validation failed', details: result.error.format() }, 400);

  const updates = [];
  const params = [];
  if (result.data.title) { updates.push('title = ?'); params.push(result.data.title); }
  if (result.data.body) { updates.push('body = ?'); params.push(result.data.body); }
  if (result.data.tags) { updates.push('tags = ?'); params.push(JSON.stringify(result.data.tags)); }

  if (updates.length > 0) {
    updates.push('updated_at = ?');
    params.push(new Date().toISOString());
    params.push(id);
    await c.env.DB.prepare(`UPDATE threads SET ${updates.join(', ')} WHERE id = ?`).bind(...params).run();
  }

  const updatedThread = await c.env.DB.prepare('SELECT * FROM threads WHERE id = ?').bind(id).first();
  if(updatedThread) updatedThread.tags = JSON.parse(updatedThread.tags as string);

  return c.json({ data: updatedThread });
});

app.delete('/:id', authMiddleware, async (c) => {
  const id = c.req.param('id');
  const user = c.get('user');

  const thread = await c.env.DB.prepare('SELECT author_id FROM threads WHERE id = ?').bind(id).first<{ author_id: string }>();
  if (!thread) return c.json({ error: 'Thread not found' }, 404);

  if (thread.author_id !== user.id && user.role !== 'admin') {
    return c.json({ error: 'Forbidden' }, 403);
  }

  await c.env.DB.prepare('UPDATE threads SET is_deleted = 1 WHERE id = ?').bind(id).run();
  return c.json({ data: { success: true } });
});

app.post('/:id/vote', authMiddleware, async (c) => {
  const id = c.req.param('id');
  const user = c.get('user');
  const body = await c.req.json();
  
  const result = voteSchema.safeParse(body);
  if (!result.success) return c.json({ error: 'Validation failed' }, 400);

  const { vote } = result.data;

  const thread = await c.env.DB.prepare('SELECT id FROM threads WHERE id = ? AND is_deleted = 0').bind(id).first();
  if (!thread) return c.json({ error: 'Thread not found' }, 404);

  // Existing vote?
  const existing = await c.env.DB.prepare('SELECT vote FROM thread_votes WHERE user_id = ? AND thread_id = ?').bind(user.id, id).first<{ vote: number }>();

  let upvoteDelta = 0;

  if (existing) {
    if (vote === 0) {
      await c.env.DB.prepare('DELETE FROM thread_votes WHERE user_id = ? AND thread_id = ?').bind(user.id, id).run();
      upvoteDelta = -existing.vote;
    } else {
      await c.env.DB.prepare('UPDATE thread_votes SET vote = ? WHERE user_id = ? AND thread_id = ?').bind(vote, user.id, id).run();
      upvoteDelta = vote - existing.vote;
    }
  } else if (vote !== 0) {
    await c.env.DB.prepare('INSERT INTO thread_votes (user_id, thread_id, vote) VALUES (?, ?, ?)').bind(user.id, id, vote).run();
    upvoteDelta = vote;
  }

  if (upvoteDelta !== 0) {
    await c.env.DB.prepare('UPDATE threads SET upvotes = upvotes + ? WHERE id = ?').bind(upvoteDelta, id).run();
  }

  const updated = await c.env.DB.prepare('SELECT upvotes FROM threads WHERE id = ?').bind(id).first();
  return c.json({ data: { upvotes: updated?.upvotes } });
});

export default app;
