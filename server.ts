import express from 'express';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = 3000;
const isProd = process.env.NODE_ENV === 'production';

// Load Firebase project ID for JWT audience verification (public metadata only)
let firebaseProjectId = '';
try {
  const cfgPath = path.resolve(__dirname, 'firebase-applet-config.json');
  if (fs.existsSync(cfgPath)) {
    const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf-8'));
    firebaseProjectId = parsed.projectId || '';
  }
} catch {
  // Ignore if config not present during initial setup
}

// Cached Google public X.509 certificates for verifying Firebase ID tokens
let cachedCerts: Record<string, string> = {};
let certsExpiresAt = 0;

async function getFirebasePublicCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (now < certsExpiresAt && Object.keys(cachedCerts).length > 0) {
    return cachedCerts;
  }
  const resp = await fetch(
    'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com'
  );
  if (!resp.ok) {
    throw new Error(`Unable to fetch Firebase public certs (HTTP ${resp.status})`);
  }
  const cacheControl = resp.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/);
  const maxAgeSec = maxAgeMatch ? Number(maxAgeMatch[1]) : 3600;
  cachedCerts = (await resp.json()) as Record<string, string>;
  certsExpiresAt = now + maxAgeSec * 1000;
  return cachedCerts;
}

interface VerifiedFirebaseUser {
  uid: string;
  email: string;
  emailVerified: boolean;
}

async function verifyFirebaseIdToken(authHeader?: string): Promise<VerifiedFirebaseUser | null> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  const parts = token.split('.');
  if (parts.length !== 3) return null;

  try {
    const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf-8')) as {
      alg?: string;
      kid?: string;
    };
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf-8')) as {
      aud?: string;
      iss?: string;
      sub?: string;
      exp?: number;
      iat?: number;
      email?: string;
      email_verified?: boolean;
    };

    if (header.alg !== 'RS256' || !header.kid) return null;
    if (!firebaseProjectId) return null;
    if (payload.aud !== firebaseProjectId) return null;
    if (payload.iss !== `https://securetoken.google.com/${firebaseProjectId}`) return null;
    const nowSec = Math.floor(Date.now() / 1000);
    if (!payload.exp || payload.exp <= nowSec) return null;
    if (!payload.sub || typeof payload.sub !== 'string') return null;

    const certs = await getFirebasePublicCerts();
    const cert = certs[header.kid];
    if (!cert) return null;

    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(`${parts[0]}.${parts[1]}`);
    verifier.end();
    const sig = Buffer.from(parts[2], 'base64url');
    const valid = verifier.verify(cert, sig);
    if (!valid) return null;

    return {
      uid: payload.sub,
      email: payload.email || '',
      emailVerified: Boolean(payload.email_verified),
    };
  } catch {
    return null;
  }
}

// Strict SSRF hostname validator for external integration endpoints
function isAllowedExternalUrl(rawUrl: string, allowedHosts: string[]): URL | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase();
    // Block loopback, private, and metadata hosts explicitly
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host === '169.254.169.254' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    ) {
      return null;
    }
    const allowed = allowedHosts.some(
      (suffix) => host === suffix || host.endsWith(`.${suffix}`)
    );
    return allowed ? parsed : null;
  } catch {
    return null;
  }
}

async function createServer() {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  // Public health check (no sensitive details)
  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'StockFlow WMS API',
      organization: 'Global Waves Limited (New Zealand)',
      timezone: 'Pacific/Auckland',
      timestampUtc: new Date().toISOString(),
    });
  });

  // Auth middleware for privileged API routes
  const requireAuth: express.RequestHandler = async (req, res, next) => {
    const user = await verifyFirebaseIdToken(req.headers.authorization);
    if (!user || !user.emailVerified) {
      res.status(401).json({ error: 'Authentication required with a verified account.' });
      return;
    }
    (req as express.Request & { authUser?: VerifiedFirebaseUser }).authUser = user;
    next();
  };

  // Report server-side integration credential configuration status (booleans only, never secrets)
  app.get('/api/integrations/status', requireAuth, (_req, res) => {
    res.json({
      supplyflow: {
        configured: Boolean(process.env.SUPPLYFLOW_API_URL && process.env.SUPPLYFLOW_API_KEY),
        mode: 'csv_ready',
      },
      tradevine: {
        configured: Boolean(
          process.env.TRADEVINE_API_URL &&
            process.env.TRADEVINE_API_KEY &&
            process.env.TRADEVINE_API_SECRET
        ),
        mode: 'csv_ready',
      },
      shopify: {
        configured: Boolean(process.env.SHOPIFY_STORE_DOMAIN && process.env.SHOPIFY_ACCESS_TOKEN),
        mode: 'csv_ready',
      },
      starshipit: {
        configured: Boolean(
          process.env.STARSHIPIT_API_KEY && process.env.STARSHIPIT_SUBSCRIPTION_KEY
        ),
        mode: 'csv_ready',
      },
    });
  });

  // Live integration connectivity test — NEVER simulates success; verifies real API credentials
  app.post('/api/integrations/test', requireAuth, async (req, res) => {
    const { provider } = req.body as { provider?: string };
    if (!provider || !['supplyflow', 'tradevine', 'shopify', 'starshipit'].includes(provider)) {
      res.status(400).json({ ok: false, message: 'Invalid integration provider specified.' });
      return;
    }

    try {
      if (provider === 'shopify') {
        const domain = (process.env.SHOPIFY_STORE_DOMAIN || '').trim();
        const token = (process.env.SHOPIFY_ACCESS_TOKEN || '').trim();
        if (!domain || !token) {
          res.status(400).json({
            ok: false,
            configured: false,
            message:
              'SHOPIFY_STORE_DOMAIN and SHOPIFY_ACCESS_TOKEN must be configured in server environment secrets before testing.',
          });
          return;
        }
        const safeUrl = isAllowedExternalUrl(
          `https://${domain.replace(/^https?:\/\//, '')}/admin/api/2024-10/shop.json`,
          ['myshopify.com']
        );
        if (!safeUrl) {
          res.status(400).json({
            ok: false,
            message: 'SHOPIFY_STORE_DOMAIN must be a valid *.myshopify.com domain.',
          });
          return;
        }
        const r = await fetch(safeUrl.toString(), {
          headers: { 'X-Shopify-Access-Token': token, Accept: 'application/json' },
          redirect: 'error',
          signal: AbortSignal.timeout(8000),
        });
        if (!r.ok) {
          res.status(502).json({
            ok: false,
            httpStatus: r.status,
            message: `Shopify API rejected credentials (HTTP ${r.status}). Live sync remains disabled.`,
          });
          return;
        }
        const data = (await r.json()) as { shop?: { name?: string } };
        res.json({
          ok: true,
          configured: true,
          message: `Connected to Shopify store: ${data.shop?.name || domain}`,
        });
        return;
      }

      if (provider === 'starshipit') {
        const apiKey = (process.env.STARSHIPIT_API_KEY || '').trim();
        const subKey = (process.env.STARSHIPIT_SUBSCRIPTION_KEY || '').trim();
        if (!apiKey || !subKey) {
          res.status(400).json({
            ok: false,
            configured: false,
            message:
              'STARSHIPIT_API_KEY and STARSHIPIT_SUBSCRIPTION_KEY must be configured in server environment secrets before testing.',
          });
          return;
        }
        const r = await fetch('https://api.starshipit.com/api/orders/unshipped?limit=1', {
          headers: {
            'StarShipIT-Api-Key': apiKey,
            'Ocp-Apim-Subscription-Key': subKey,
            Accept: 'application/json',
          },
          redirect: 'error',
          signal: AbortSignal.timeout(8000),
        });
        if (!r.ok) {
          res.status(502).json({
            ok: false,
            httpStatus: r.status,
            message: `Starshipit API returned HTTP ${r.status}. Verify API and Subscription keys.`,
          });
          return;
        }
        res.json({
          ok: true,
          configured: true,
          message: 'Starshipit API credentials verified successfully.',
        });
        return;
      }

      if (provider === 'tradevine') {
        const baseUrl = (process.env.TRADEVINE_API_URL || '').trim();
        const apiKey = (process.env.TRADEVINE_API_KEY || '').trim();
        const apiSecret = (process.env.TRADEVINE_API_SECRET || '').trim();
        if (!baseUrl || !apiKey || !apiSecret) {
          res.status(400).json({
            ok: false,
            configured: false,
            message:
              'TRADEVINE_API_URL, TRADEVINE_API_KEY, and TRADEVINE_API_SECRET must be set in server secrets before testing.',
          });
          return;
        }
        const safeUrl = isAllowedExternalUrl(baseUrl, ['tradevine.com', 'tradevine.co.nz']);
        if (!safeUrl) {
          res.status(400).json({
            ok: false,
            message: 'TRADEVINE_API_URL must use HTTPS on an approved tradevine.com/.co.nz host.',
          });
          return;
        }
        const r = await fetch(safeUrl.toString(), {
          headers: { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' },
          redirect: 'error',
          signal: AbortSignal.timeout(8000),
        });
        if (!r.ok) {
          res.status(502).json({
            ok: false,
            httpStatus: r.status,
            message: `Tradevine API check failed (HTTP ${r.status}). Live sync remains disabled.`,
          });
          return;
        }
        res.json({
          ok: true,
          configured: true,
          message: 'Tradevine API endpoint verified.',
        });
        return;
      }

      if (provider === 'supplyflow') {
        const baseUrl = (process.env.SUPPLYFLOW_API_URL || '').trim();
        const apiKey = (process.env.SUPPLYFLOW_API_KEY || '').trim();
        if (!baseUrl || !apiKey) {
          res.status(400).json({
            ok: false,
            configured: false,
            message:
              'SUPPLYFLOW_API_URL and SUPPLYFLOW_API_KEY must be configured in server environment secrets before testing.',
          });
          return;
        }
        const safeUrl = isAllowedExternalUrl(baseUrl, [
          'supplyflow.co.nz',
          'supplyflow.com',
          'globalwaves.co.nz',
          'run.app',
        ]);
        if (!safeUrl) {
          res.status(400).json({
            ok: false,
            message:
              'SUPPLYFLOW_API_URL must be an HTTPS URL on an approved SupplyFlow / Global Waves host.',
          });
          return;
        }
        const r = await fetch(safeUrl.toString(), {
          headers: { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' },
          redirect: 'error',
          signal: AbortSignal.timeout(8000),
        });
        if (!r.ok) {
          res.status(502).json({
            ok: false,
            httpStatus: r.status,
            message: `SupplyFlow API returned HTTP ${r.status}. Live sync remains disabled.`,
          });
          return;
        }
        res.json({
          ok: true,
          configured: true,
          message: 'SupplyFlow API connection verified.',
        });
        return;
      }
    } catch (err) {
      res.status(502).json({
        ok: false,
        message:
          err instanceof Error
            ? `Connection test failed: ${err.message}`
            : 'Connection test failed.',
      });
    }
  });

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`StockFlow WMS server running on http://0.0.0.0:${PORT}`);
  });
}

createServer().catch((err) => {
  console.error('Failed to start StockFlow server:', err);
  process.exit(1);
});
