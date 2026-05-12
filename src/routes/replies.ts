import { Hono } from 'hono';
import { Env, Variables } from '../types';
import { authMiddleware } from '../middleware/auth';
import { createReplySchema, voteSchema } from '../lib/validate';
import { generateUUID } from '../lib/uuid';

const app = new Hono<{ Bindings: Env; Variables: Variables }>();

app.get('/', async (c) => {
  const threadId = c.req.param('threadId');
  
  const { results } = await c.env.DB.prepare(`
    SELECT r.*, u.name as author_name, u.avatar_url
    FROM replies r JOIN users u ON r.author_id = u.id
    WHERE r.thread_id = ? AND r.is_deleted = 0
    ORDER BY r.created_at ASC
  `).bind(threadId).all();

  // Could structure into tree here, but returning flat array is common, 
  // letting frontend construct tree via parent_reply_id.
  return c.json({ data: results });
});

app.post('/', authMiddleware, async (c) => {
  const threadId = c.req.param('threadId');
  const user = c.get('user');
  const body = await c.req.json();
  
  const result = createReplySchema.safeParse(body);
  if (!result.success) return c.json({ error: 'Validation failed', details: result.error.format() }, 400);

  const { body: replyBody, parent_reply_id } = result.data;

  // verify thread exists
  const thread = await c.env.DB.prepare('SELECT id FROM threads WHERE id = ? AND is_deleted = 0').bind(threadId).first();
  if (!thread) return c.json({ error: 'Thread not found' }, 404);

  if (parent_reply_id) {
    const parent = await c.env.DB.prepare('SELECT id FROM replies WHERE id = ? AND thread_id = ? AND is_deleted = 0').bind(parent_reply_id, threadId).first();
    if (!parent) return c.json({ error: 'Parent reply not found' }, 404);
  }

  const id = generateUUID();
  await c.env.DB.prepare(
    'INSERT INTO replies (id, thread_id, author_id, body, parent_reply_id, created_at) VALUES (?, ?, ?, ?, ?, ?)'
  ).bind(id, threadId, user.id, replyBody, parent_reply_id || null, new Date().toISOString()).run();

  const reply = await c.env.DB.prepare('SELECT * FROM replies WHERE id = ?').bind(id).first();
  return c.json({ data: reply }, 201);
});

app.delete('/:replyId', authMiddleware, async (c) => {
  const replyId = c.req.param('replyId');
  const user = c.get('user');

  const reply = await c.env.DB.prepare('SELECT author_id FROM replies WHERE id = ?').bind(replyId).first<{ author_id: string }>();
  if (!reply) return c.json({ error: 'Reply not found' }, 404);

  if (reply.author_id !== user.id && user.role !== 'admin') {
    return c.json({ error: 'Forbidden' }, 403);
  }

  await c.env.DB.prepare('UPDATE replies SET is_deleted = 1 WHERE id = ?').bind(replyId).run();
  return c.json({ data: { success: true } });
});

app.post('/:replyId/vote', authMiddleware, async (c) => {
  const replyId = c.req.param('replyId');
  const user = c.get('user');
  const body = await c.req.json();
  
  const result = voteSchema.safeParse(body);
  if (!result.success) return c.json({ error: 'Validation failed' }, 400);

  const { vote } = result.data;

  const reply = await c.env.DB.prepare('SELECT id FROM replies WHERE id = ? AND is_deleted = 0').bind(replyId).first();
  if (!reply) return c.json({ error: 'Reply not found' }, 404);

  const existing = await c.env.DB.prepare('SELECT vote FROM reply_votes WHERE user_id = ? AND reply_id = ?').bind(user.id, replyId).first<{ vote: number }>();

  let upvoteDelta = 0;

  if (existing) {
    if (vote === 0) {
      await c.env.DB.prepare('DELETE FROM reply_votes WHERE user_id = ? AND reply_id = ?').bind(user.id, replyId).run();
      upvoteDelta = -existing.vote;
    } else {
      await c.env.DB.prepare('UPDATE reply_votes SET vote = ? WHERE user_id = ? AND reply_id = ?').bind(vote, user.id, replyId).run();
      upvoteDelta = vote - existing.vote;
    }
  } else if (vote !== 0) {
    await c.env.DB.prepare('INSERT INTO reply_votes (user_id, reply_id, vote) VALUES (?, ?, ?)').bind(user.id, replyId, vote).run();
    upvoteDelta = vote;
  }

  if (upvoteDelta !== 0) {
    await c.env.DB.prepare('UPDATE replies SET upvotes = upvotes + ? WHERE id = ?').bind(upvoteDelta, replyId).run();
  }

  const updated = await c.env.DB.prepare('SELECT upvotes FROM replies WHERE id = ?').bind(replyId).first();
  return c.json({ data: { upvotes: updated?.upvotes } });
});

export default app;
