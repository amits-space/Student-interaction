import { cors } from 'hono/cors';

export const corsMiddleware = cors({
  origin: '*', // For dev. In production, specify the frontend domain.
  allowHeaders: ['Content-Type', 'Authorization'],
  allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  exposeHeaders: ['Content-Length'],
  maxAge: 600,
});
