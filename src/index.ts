import { Hono } from 'hono';
import { corsMiddleware } from './middleware/cors';

import authRoutes from './routes/auth';
import resourcesRoutes from './routes/resources';
import threadsRoutes from './routes/threads';
import repliesRoutes from './routes/replies';
import adminRoutes from './routes/admin';
import usersRoutes from './routes/users';
import reportsRoutes from './routes/reports';
import { Env, Variables } from './types';

const app = new Hono<{ Bindings: Env; Variables: Variables }>();

// Global Middlewares
app.use('*', corsMiddleware);

// Error handling
app.onError((err, c) => {
  console.error(err);
  return c.json({ error: 'Internal Server Error', message: err.message }, 500);
});

// Routes
app.route('/api/auth', authRoutes);
app.route('/api/users', usersRoutes);
app.route('/api/resources', resourcesRoutes);
app.route('/api/threads', threadsRoutes);
app.route('/api/threads/:threadId/replies', repliesRoutes);
app.route('/api/admin', adminRoutes);
app.route('/api/reports', reportsRoutes);

// Health check
app.get('/health', (c) => c.json({ status: 'ok' }));

export default app;
