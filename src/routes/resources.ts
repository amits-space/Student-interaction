import { Hono } from 'hono';
import { Env, Variables } from '../types';
import { authMiddleware } from '../middleware/auth';
import { requireRole } from '../middleware/roleGuard';
import { generateUUID } from '../lib/uuid';
import { getPresignedUrl, uploadFile, deleteFile } from '../lib/r2';

const app = new Hono<{ Bindings: Env; Variables: Variables }>();

app.get('/', async (c) => {
  const { type, subject, year, page = '1', limit = '10' } = c.req.query();
  const pageNum = parseInt(page, 10);
  const limitNum = parseInt(limit, 10);
  const offset = (pageNum - 1) * limitNum;

  let query = 'SELECT r.*, u.name as uploader_name FROM resources r JOIN users u ON r.uploader_id = u.id WHERE r.is_approved = 1';
  const params: any[] = [];

  if (type) {
    query += ' AND r.type = ?';
    params.push(type);
  }
  if (subject) {
    query += ' AND r.subject = ?';
    params.push(subject);
  }
  if (year) {
    query += ' AND r.year = ?';
    params.push(parseInt(year, 10));
  }

  query += ' ORDER BY r.created_at DESC LIMIT ? OFFSET ?';
  params.push(limitNum, offset);

  const { results } = await c.env.DB.prepare(query).bind(...params).all();
  
  // Need separate count query for total (simplified here)
  const countQuery = query.replace('SELECT r.*, u.name as uploader_name', 'SELECT COUNT(*) as total').split('ORDER BY')[0];
  const totalRes = await c.env.DB.prepare(countQuery).bind(...params.slice(0, -2)).first<{ total: number }>();
  const total = totalRes?.total || 0;

  return c.json({
    data: results,
    pagination: {
      page: pageNum,
      limit: limitNum,
      total,
      total_pages: Math.ceil(total / limitNum),
    },
  });
});

app.get('/:id', async (c) => {
  const id = c.req.param('id');
  
  const resource = await c.env.DB.prepare('SELECT * FROM resources WHERE id = ? AND is_approved = 1').bind(id).first();
  if (!resource) {
    return c.json({ error: 'Resource not found' }, 404);
  }

  // Increment download count
  await c.env.DB.prepare('UPDATE resources SET download_count = download_count + 1 WHERE id = ?').bind(id).run();

  // As per our r2 lib, getting public URL
  const downloadUrl = await getPresignedUrl(c.env.BUCKET, resource.file_key as string, c.env.R2_PUBLIC_URL);

  return c.json({ data: { ...resource, downloadUrl } });
});

app.post('/', authMiddleware, async (c) => {
  const user = c.get('user');
  const body = await c.req.parseBody();
  
  const title = body['title'] as string;
  const description = body['description'] as string;
  const type = body['type'] as string;
  const subject = body['subject'] as string;
  const year = parseInt(body['year'] as string, 10);
  const file = body['file'];

  if (!title || !type || !subject || !year || !file || !(file instanceof File)) {
    return c.json({ error: 'Missing required fields or file' }, 400);
  }

  const allowedTypes = ['application/pdf', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/vnd.openxmlformats-officedocument.presentationml.presentation', 'application/msword', 'application/vnd.ms-powerpoint'];
  if (!allowedTypes.includes(file.type)) {
    return c.json({ error: 'Invalid file type. Only PDF, DOCX, PPTX allowed' }, 400);
  }

  if (file.size > 25 * 1024 * 1024) {
    return c.json({ error: 'File too large (max 25MB)' }, 400);
  }

  const id = generateUUID();
  const ext = file.name.split('.').pop();
  const file_key = `resources/${user.id}/${id}.${ext}`;
  const file_url = `${c.env.R2_PUBLIC_URL}/${file_key}`;

  await uploadFile(c.env.BUCKET, file_key, file);

  const is_approved = user.role === 'admin' ? 1 : 1; // You could default to 0 for students if needed

  await c.env.DB.prepare(
    'INSERT INTO resources (id, uploader_id, title, description, type, subject, year, file_url, file_key, file_size, is_approved, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).bind(id, user.id, title, description, type, subject, year, file_url, file_key, file.size, is_approved, new Date().toISOString()).run();

  const resource = await c.env.DB.prepare('SELECT * FROM resources WHERE id = ?').bind(id).first();

  return c.json({ data: resource }, 201);
});

app.delete('/:id', authMiddleware, async (c) => {
  const id = c.req.param('id');
  const user = c.get('user');

  const resource = await c.env.DB.prepare('SELECT * FROM resources WHERE id = ?').bind(id).first<{ uploader_id: string; file_key: string }>();
  if (!resource) {
    return c.json({ error: 'Resource not found' }, 404);
  }

  if (resource.uploader_id !== user.id && user.role !== 'admin') {
    return c.json({ error: 'Forbidden' }, 403);
  }

  await deleteFile(c.env.BUCKET, resource.file_key);
  await c.env.DB.prepare('DELETE FROM resources WHERE id = ?').bind(id).run();

  return c.json({ data: { success: true } });
});

app.patch('/:id/approve', authMiddleware, requireRole('admin'), async (c) => {
  const id = c.req.param('id');
  
  const result = await c.env.DB.prepare('UPDATE resources SET is_approved = 1 WHERE id = ?').bind(id).run();
  
  if (!result.success) {
    return c.json({ error: 'Failed to approve resource' }, 500);
  }

  const resource = await c.env.DB.prepare('SELECT * FROM resources WHERE id = ?').bind(id).first();
  return c.json({ data: resource });
});

export default app;
