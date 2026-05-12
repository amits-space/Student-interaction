import { Hono } from 'hono';
import { Env, Variables, UserRole, AuthUser } from '../types';
import { studentRegisterSchema, adminRegisterSchema, loginSchema, updateProfileSchema } from '../lib/validate';
import { generateUUID } from '../lib/uuid';
import { hashPassword, comparePassword } from '../lib/password';
import { signToken } from '../lib/jwt';
import { authMiddleware } from '../middleware/auth';

const app = new Hono<{ Bindings: Env; Variables: Variables }>();

app.post('/register/student', async (c) => {
  const body = await c.req.json();
  const result = studentRegisterSchema.safeParse(body);
  if (!result.success) {
    return c.json({ error: 'Validation failed', details: result.error.format() }, 400);
  }

  const { usn, email, password, name } = result.data;

  // Check if USN or Email exists
  const existing = await c.env.DB.prepare('SELECT id FROM users WHERE usn = ? OR email = ?')
    .bind(usn, email)
    .first();

  if (existing) {
    return c.json({ error: 'User with this USN or Email already exists' }, 400);
  }

  const id = generateUUID();
  const password_hash = await hashPassword(password);
  const created_at = new Date().toISOString();

  await c.env.DB.prepare(
    'INSERT INTO users (id, usn, email, password_hash, name, role, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  )
    .bind(id, usn, email, password_hash, name, 'student', created_at)
    .run();

  const user = { id, usn, email, name, role: 'student' as UserRole, avatar_url: null, is_banned: 0 };
  const token = await signToken({ sub: id, role: 'student' }, c.env.JWT_SECRET);

  return c.json({ data: { token, user } });
});

app.post('/register/admin', async (c) => {
  const body = await c.req.json();
  const result = adminRegisterSchema.safeParse(body);
  if (!result.success) {
    return c.json({ error: 'Validation failed', details: result.error.format() }, 400);
  }

  const { email, password, name, admin_secret_key } = result.data;

  if (admin_secret_key !== c.env.ADMIN_SECRET_KEY) {
    return c.json({ error: 'Forbidden' }, 403);
  }

  const existing = await c.env.DB.prepare('SELECT id FROM users WHERE email = ?').bind(email).first();
  if (existing) {
    return c.json({ error: 'User with this email already exists' }, 400);
  }

  const id = generateUUID();
  const password_hash = await hashPassword(password);
  const created_at = new Date().toISOString();

  await c.env.DB.prepare(
    'INSERT INTO users (id, email, password_hash, name, role, created_at) VALUES (?, ?, ?, ?, ?, ?)'
  )
    .bind(id, email, password_hash, name, 'admin', created_at)
    .run();

  const user = { id, usn: null, email, name, role: 'admin' as UserRole, avatar_url: null, is_banned: 0 };
  const token = await signToken({ sub: id, role: 'admin' }, c.env.JWT_SECRET);

  return c.json({ data: { token, user } });
});

app.post('/login', async (c) => {
  const body = await c.req.json();
  const result = loginSchema.safeParse(body);
  if (!result.success) {
    return c.json({ error: 'Validation failed', details: result.error.format() }, 400);
  }

  const { email, password } = result.data;

  const user = await c.env.DB.prepare('SELECT * FROM users WHERE email = ?').bind(email).first<{
    id: string;
    usn: string | null;
    email: string;
    password_hash: string;
    name: string;
    role: string;
    avatar_url: string | null;
    is_banned: number;
  }>();

  if (!user) {
    return c.json({ error: 'Invalid email or password' }, 401);
  }

  if (user.is_banned === 1) {
    return c.json({ error: 'Account is banned' }, 403);
  }

  const isValid = await comparePassword(password, user.password_hash);
  if (!isValid) {
    return c.json({ error: 'Invalid email or password' }, 401);
  }

  const { password_hash, ...userProfile } = user;
  const token = await signToken({ sub: user.id, role: user.role as UserRole }, c.env.JWT_SECRET);

  return c.json({ data: { token, user: userProfile } });
});

app.get('/me', authMiddleware, async (c) => {
  const user = c.get('user');
  return c.json({ data: user });
});

export default app;
