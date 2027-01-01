import { Hono } from 'hono';
import type { AppEnv } from './env';
import { requireAuth } from './auth';
import { getSupabase } from './db';
import authRoutes from './routes/auth';
import staffRoutes from './routes/staff';
import orderRoutes from './routes/orders';
import adminStaffRoutes from './routes/adminStaff';
import financeRoutes from './routes/finance';
import catalogRoutes from './routes/catalog';
import reportRoutes from './routes/reports';

const app = new Hono<AppEnv>();

// Health & config diagnostics (never exposes secrets!)
app.get('/api/health', async (c) => {
  const configured = {
    supabase_url: Boolean(c.env.SUPABASE_URL),
    supabase_service_key: Boolean(c.env.SUPABASE_SERVICE_ROLE_KEY),
    jwt_secret: Boolean(c.env.JWT_SECRET && c.env.JWT_SECRET.length >= 16),
  };

  let db_ok = false;
  let user_count: number | null = null;
  let db_error: string | null = null;

  if (configured.supabase_url && configured.supabase_service_key) {
    try {
      const sb = getSupabase(c.env);
      const { count, error } = await sb
        .from('users')
        .select('id', { count: 'exact', head: true });
      if (error) {
        db_error = error.message;
      } else {
        db_ok = true;
        user_count = count ?? 0;
      }
    } catch (err: any) {
      db_error = err?.message || 'Unknown database error';
    }
  }

  return c.json({
    status: db_ok ? 'ok' : 'needs_setup',
    runtime: 'cloudflare-workers',
    configured,
    db_ok,
    user_count,
    db_error,
    time: new Date().toISOString(),
  });
});

// Lightweight change-version endpoint for universal real-time sync across portals
app.get('/api/sync/version', requireAuth, async (c) => {
  const user = c.get('user')!;
  const sb = getSupabase(c.env);
  const { data } = await sb
    .from('audit_logs')
    .select('id, action, entity_type, summary, created_at')
    .order('id', { ascending: false })
    .limit(1)
    .maybeSingle();
  return c.json({
    version: data ? Number(data.id) : 0,
    latest: data
      ? {
          action: data.action,
          entity_type: data.entity_type,
          // Never expose admin-only audit summary text to staff clients
          summary: user.role === 'admin' ? data.summary : undefined,
          created_at: data.created_at,
        }
      : null,
  });
});

// API Routes
app.route('/api/auth', authRoutes);
app.route('/api/staff', staffRoutes);
app.route('/api/orders', orderRoutes);
app.route('/api/catalog', catalogRoutes);
app.route('/api/admin', adminStaffRoutes);
app.route('/api/admin', financeRoutes);
app.route('/api/admin', reportRoutes);

app.all('/api/*', (c) => c.json({ error: 'API endpoint not found' }, 404));

// Error handler
app.onError((err, c) => {
  console.error('[worker error]', err);
  return c.json(
    { error: err.message || 'Internal server error' },
    500
  );
});

// Serve static SPA assets for non-API requests when ASSETS binding is present
app.all('*', async (c) => {
  if (c.env.ASSETS) {
    return c.env.ASSETS.fetch(c.req.raw);
  }
  return c.text('Not Found', 404);
});

export default app;
