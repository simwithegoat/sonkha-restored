import express, { type Request, type Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { eventsRouter } from './server/routes/events.ts';
import { guestsRouter } from './server/routes/guests.ts';
import { contributionsRouter, serveMediaById } from './server/routes/contributions.ts';
import { capacityRouter } from './server/routes/capacity.ts';
import { albumRouter } from './server/routes/album.ts';
import { hostRouter } from './server/routes/host.ts';
import { isSupabaseConfigured, inMemoryStore } from './server/db.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT ? parseInt(process.env.PORT, 10) : 3000;

// High body limit to support base64 photo transfers from camera/picker
app.use(express.json({ limit: '35mb' }));
app.use(express.urlencoded({ extended: true, limit: '35mb' }));

// Enable CORS for AI Studio preview iframes and external clients
app.use((req: Request, res: Response, next) => {
  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.header('Access-Control-Allow-Headers', 'Origin, X-Requested-With, Content-Type, Accept, Authorization');
  if (req.method === 'OPTIONS') {
    return res.sendStatus(200);
  }
  next();
});

// Health and System Diagnostics
app.get('/api/status', (req: Request, res: Response) => {
  res.json({
    status: 'online',
    appName: 'Sonkha',
    tagline: 'Gather every moment',
    environment: process.env.NODE_ENV || 'development',
    supabaseConfigured: isSupabaseConfigured,
    eventsCount: inMemoryStore.events.size,
    contributionsCount: inMemoryStore.contributions.size,
    timestamp: new Date().toISOString(),
  });
});

// Mount API routes
app.use('/api/events', eventsRouter);
app.use('/api/guest', guestsRouter);
app.use('/api/host', hostRouter);
app.use('/api/contributions', contributionsRouter);
app.use('/api/capacity', capacityRouter);
app.use('/api/album', albumRouter);

// Forward /api/media to the shared media handler (Phase A.3: both media
// endpoints run the SAME handler — identical fallback and headers).
app.get('/api/media/:id', serveMediaById);

async function startServer() {
  if (process.env.NODE_ENV === 'production') {
    // In production, serve built static files from dist
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    // In development, mount Vite dev server as middleware
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[Sonkha Server] Running on http://0.0.0.0:${PORT}`);
    console.log(`[Sonkha Database] Supabase configured: ${isSupabaseConfigured}`);
  });
}

startServer().catch(err => {
  console.error('[Sonkha Server] Fatal startup error:', err);
  process.exit(1);
});
