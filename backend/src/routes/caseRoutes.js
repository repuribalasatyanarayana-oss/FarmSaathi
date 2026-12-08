import express from 'express';
import rateLimit, { ipKeyGenerator } from 'express-rate-limit';
import { createUserSupabaseClient } from '../config/supabase.js';
import { createAuthMiddleware, requireAuth } from '../middleware/auth.js';

// Note: express-rate-limit uses an in-memory MemoryStore by default, which is suitable
// for a single backend instance. Distributed multi-instance deployments require a shared store.
export const DEFAULT_CASE_RATE_LIMITS = Object.freeze({
  windowMs: 15 * 60 * 1000,
  ip: Object.freeze({
    get: 120,
    post: 30,
    delete: 30,
  }),
  user: Object.freeze({
    get: 60,
    post: 10,
    delete: 10,
  }),
});

function createCaseLimiter({ windowMs, limit, keyGenerator }) {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    ...(keyGenerator ? { keyGenerator } : {}),
    handler: (_req, res) => {
      res.status(429).json({
        status: 'error',
        message: 'Too many case-history requests. Please wait and try again.',
      });
    },
  });
}
import {
  caseCreateSchema,
  caseIdParamSchema,
  caseListQuerySchema,
} from '../schemas/agentSchemas.js';
import {
  deleteFarmerCase,
  getFarmerCases,
  saveFarmerCase,
} from '../services/caseHistoryService.js';

function createRequestAbortGuard(res) {
  const controller = new AbortController();
  let disconnected = false;

  const onClose = () => {
    if (!res.writableEnded && !disconnected) {
      disconnected = true;
      controller.abort(new DOMException('Client disconnected', 'AbortError'));
    }
  };

  res.on('close', onClose);

  return {
    signal: controller.signal,
    isDisconnected: () => disconnected || res.writableEnded || res.destroyed,
    cleanup: () => res.off('close', onClose),
  };
}

export function createCaseRouter({
  authMiddleware,
  verifyToken,
  userClientFactory = createUserSupabaseClient,
  caseService = {
    getFarmerCases,
    saveFarmerCase,
    deleteFarmerCase,
  },
  rateLimits = {},
} = {}) {
  const router = express.Router();
  const effectiveAuth =
    authMiddleware ?? (verifyToken ? createAuthMiddleware({ verifyToken }) : requireAuth);

  const windowMs = rateLimits.windowMs ?? DEFAULT_CASE_RATE_LIMITS.windowMs;
  const userKeyGenerator = (req) =>
    req.user?.id ? `user:${req.user.id}` : `ip:${ipKeyGenerator(req.ip || '127.0.0.1')}`;

  const ipLimiters = {
    get: createCaseLimiter({
      windowMs,
      limit: rateLimits.ip?.get ?? DEFAULT_CASE_RATE_LIMITS.ip.get,
    }),
    post: createCaseLimiter({
      windowMs,
      limit: rateLimits.ip?.post ?? DEFAULT_CASE_RATE_LIMITS.ip.post,
    }),
    delete: createCaseLimiter({
      windowMs,
      limit: rateLimits.ip?.delete ?? DEFAULT_CASE_RATE_LIMITS.ip.delete,
    }),
  };

  const userLimiters = {
    get: createCaseLimiter({
      windowMs,
      limit: rateLimits.user?.get ?? DEFAULT_CASE_RATE_LIMITS.user.get,
      keyGenerator: userKeyGenerator,
    }),
    post: createCaseLimiter({
      windowMs,
      limit: rateLimits.user?.post ?? DEFAULT_CASE_RATE_LIMITS.user.post,
      keyGenerator: userKeyGenerator,
    }),
    delete: createCaseLimiter({
      windowMs,
      limit: rateLimits.user?.delete ?? DEFAULT_CASE_RATE_LIMITS.user.delete,
      keyGenerator: userKeyGenerator,
    }),
  };

  function resolveUserClient(req) {
    if (req.userClient) {
      return req.userClient;
    }
    return userClientFactory(req.accessToken);
  }

  router.get('/', ipLimiters.get, effectiveAuth, userLimiters.get, async (req, res, next) => {
    const parsed = caseListQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({
        status: 'error',
        message: 'Invalid query parameters.',
        details: parsed.error.flatten().fieldErrors,
      });
    }

    const abortGuard = createRequestAbortGuard(res);
    try {
      const userClient = resolveUserClient(req);
      const cases = await caseService.getFarmerCases({
        userClient,
        userId: req.user?.id,
        limit: parsed.data.limit,
        signal: abortGuard.signal,
      });

      if (abortGuard.isDisconnected()) {
        return undefined;
      }

      return res.status(200).json({
        status: 'ok',
        cases,
      });
    } catch (error) {
      if (abortGuard.isDisconnected()) {
        return undefined;
      }
      return next(error);
    } finally {
      abortGuard.cleanup();
    }
  });

  router.post('/', ipLimiters.post, effectiveAuth, userLimiters.post, async (req, res, next) => {
    const parsed = caseCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        status: 'error',
        message: 'Invalid case payload.',
        details: parsed.error.flatten().fieldErrors,
      });
    }

    const abortGuard = createRequestAbortGuard(res);
    try {
      const userClient = resolveUserClient(req);
      const savedCase = await caseService.saveFarmerCase({
        userClient,
        userId: req.user?.id,
        caseInput: parsed.data,
        signal: abortGuard.signal,
      });

      if (abortGuard.isDisconnected()) {
        return undefined;
      }

      return res.status(201).json({
        status: 'ok',
        case: savedCase,
      });
    } catch (error) {
      if (abortGuard.isDisconnected()) {
        return undefined;
      }
      return next(error);
    } finally {
      abortGuard.cleanup();
    }
  });

  router.delete('/:id', ipLimiters.delete, effectiveAuth, userLimiters.delete, async (req, res, next) => {
    const parsed = caseIdParamSchema.safeParse(req.params);
    if (!parsed.success) {
      return res.status(400).json({
        status: 'error',
        message: 'Invalid case ID.',
        details: parsed.error.flatten().fieldErrors,
      });
    }

    const abortGuard = createRequestAbortGuard(res);
    try {
      const userClient = resolveUserClient(req);
      const result = await caseService.deleteFarmerCase({
        userClient,
        userId: req.user?.id,
        caseId: parsed.data.id,
        signal: abortGuard.signal,
      });

      if (abortGuard.isDisconnected()) {
        return undefined;
      }

      if (!result?.deleted) {
        return res.status(404).json({
          status: 'error',
          message: 'Case not found.',
        });
      }

      return res.status(200).json({
        status: 'ok',
        deletedId: result.id,
      });
    } catch (error) {
      if (abortGuard.isDisconnected()) {
        return undefined;
      }
      return next(error);
    } finally {
      abortGuard.cleanup();
    }
  });

  return router;
}

export default createCaseRouter();
