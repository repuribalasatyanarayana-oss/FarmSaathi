import cors from 'cors';
import express from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import { env } from './config/env.js';
import { createAgentRouter } from './routes/agentRoutes.js';
import { createCaseRouter } from './routes/caseRoutes.js';

function sanitizeErrorLogMessage(err) {
  const raw = typeof err?.message === 'string' ? err.message : 'Unexpected server error';
  return raw
    .replace(/AIza[0-9A-Za-z_-]+/g, '[REDACTED]')
    .replace(/sb_(secret|publishable)_[A-Za-z0-9_-]+/g, '[REDACTED]')
    .replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, '[REDACTED]')
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]')
    .replace(/(api_?key|token|secret|password|authorization)=([^&\s]+)/gi, '$1=[REDACTED]')
    .replace(/[\r\n]+/g, ' ')
    .slice(0, 200);
}

export function createApp(options = {}) {
  const app = express();
  app.set('trust proxy', options.trustProxy ?? env.TRUST_PROXY);

  const defaultMax = env.AGENT_RATE_LIMIT_MAX ?? (env.NODE_ENV === 'production' ? 20 : 60);
  const agentLimiter = rateLimit({
    windowMs: options.agentRateLimitWindowMs ?? env.AGENT_RATE_LIMIT_WINDOW_MS,
    limit: options.agentRateLimitMax ?? defaultMax,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler: (_req, res) => {
      res.status(429).json({
        status: 'error',
        message: 'Too many requests to FarmSaathi assistant. Please wait and try again.',
      });
    },
  });

  app.use(helmet());
  app.use(
    cors({
      origin(origin, callback) {
        if (!origin || env.allowedOrigins.includes(origin)) {
          return callback(null, true);
        }
        const corsError = new Error(`CORS policy: origin '${origin}' is not allowed`);
        corsError.statusCode = 403;
        return callback(corsError);
      },
      allowedHeaders: ['Content-Type', 'Authorization'],
    }),
  );
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.status(200).json({
      status: 'ok',
      service: 'farmsaathi-backend',
      environment: env.NODE_ENV,
      timestamp: new Date().toISOString(),
    });
  });

  app.use(
    '/api/agent/query',
    agentLimiter,
  );
  app.use('/api/agent', createAgentRouter({
    agentRunner: options.agentRunner,
    agentTimeoutMs: options.agentTimeoutMs,
    imageAgentTimeoutMs: options.imageAgentTimeoutMs,
    authMiddleware: options.authMiddleware,
    verifyToken: options.verifyToken,
    userClientFactory: options.userClientFactory,
  }));
  app.use('/api/cases', createCaseRouter({
    authMiddleware: options.authMiddleware,
    verifyToken: options.verifyToken,
    userClientFactory: options.userClientFactory,
    caseService: options.caseService,
    rateLimits: options.caseRateLimits,
  }));

  app.use((req, res) => {
    res.status(404).json({
      status: 'error',
      message: `Route not found: ${req.method} ${req.originalUrl}`,
    });
  });

  app.use((err, _req, res, _next) => {
    const rawStatus = err?.statusCode || err?.status;
    const statusCode = Number.isInteger(rawStatus) && rawStatus >= 400 && rawStatus < 600 ? rawStatus : 500;
    const safeMessage = sanitizeErrorLogMessage(err);

    if (statusCode >= 500) {
      console.error(`[FarmSaathi API Error] status=${statusCode} message="${safeMessage}"`);
    }

    const clientMessage =
      statusCode >= 500
        ? env.NODE_ENV === 'production'
          ? 'Internal server error'
          : safeMessage
        : safeMessage;

    res.status(statusCode).json({
      status: 'error',
      message: clientMessage,
    });
  });

  return app;
}

export default createApp();
