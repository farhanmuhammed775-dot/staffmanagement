import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import path from 'node:path';
import fs from 'node:fs';
import { CLIENT_DIST_DIR, PORT } from './config.js';
import { getDb } from './db.js';
import { seedIfEmpty } from './seed.js';
import { resolveUserFromRequest } from './auth.js';
import { registerSseClient, removeSseClient } from './events.js';
import authRoutes from './routes/authRoutes.js';
import staffRoutes from './routes/staffRoutes.js';
import orderRoutes from './routes/orderRoutes.js';
import adminStaffRoutes from './routes/adminStaffRoutes.js';
import financeRoutes from './routes/financeRoutes.js';
import catalogRoutes from './routes/catalogRoutes.js';
import reportRoutes from './routes/reportRoutes.js';

// Initialize DB & seed on startup
getDb();
seedIfEmpty();

const app = express();

app.use(
  cors({
    origin: true,
    credentials: true,
  })
);
app.use(cookieParser());
app.use(express.json({ limit: '4mb' }));

// Health check
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', time: new Date().toISOString() });
});

// Real-time Server-Sent Events stream (authenticated, role-scoped)
app.get('/api/events', (req, res) => {
  const user = resolveUserFromRequest(req);
  if (!user) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  const clientId = registerSseClient(user.role, user.staff_id, res);
  res.write(`event: connected\ndata: ${JSON.stringify({ ok: true, role: user.role })}\n\n`);

  const keepAlive = setInterval(() => {
    try {
      res.write(': ping\n\n');
    } catch {
      clearInterval(keepAlive);
      removeSseClient(clientId);
    }
  }, 25000);

  req.on('close', () => {
    clearInterval(keepAlive);
    removeSseClient(clientId);
  });
});

// API Routes
app.use('/api/auth', authRoutes);
app.use('/api/staff', staffRoutes);
app.use('/api/orders', orderRoutes);
app.use('/api/catalog', catalogRoutes);
app.use('/api/admin', adminStaffRoutes);
app.use('/api/admin', financeRoutes);
app.use('/api/admin', reportRoutes);

// 404 for unknown API paths
app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found' });
});

// Serve built frontend in production
if (fs.existsSync(CLIENT_DIST_DIR)) {
  app.use(express.static(CLIENT_DIST_DIR));
  app.get('/{*splat}', (_req, res) => {
    res.sendFile(path.join(CLIENT_DIST_DIR, 'index.html'));
  });
}

// Global Error Handler
app.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error('[server error]', err);
  res.status(err.status || 500).json({
    error: err.message || 'An unexpected server error occurred.',
  });
});

app.listen(PORT, () => {
  console.log(`SleepCore server running on http://localhost:${PORT}`);
});
