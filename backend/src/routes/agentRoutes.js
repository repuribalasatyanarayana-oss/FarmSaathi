import express from 'express';
import { env } from '../config/env.js';
import { createUserSupabaseClient } from '../config/supabase.js';
import { createAuthMiddleware, requireAuth } from '../middleware/auth.js';
import { agentQuerySchema } from '../schemas/agentSchemas.js';
import { runFarmingAgent } from '../services/geminiAgent.js';

export function createAgentRouter({
  agentRunner = runFarmingAgent,
  agentTimeoutMs,
  imageAgentTimeoutMs,
  authMiddleware,
  verifyToken,
  userClientFactory = createUserSupabaseClient,
} = {}) {
  const router = express.Router();
  const textTimeoutMs = agentTimeoutMs ?? env.AGENT_TIMEOUT_MS;
  const imageTimeoutMs = imageAgentTimeoutMs ?? env.IMAGE_AGENT_TIMEOUT_MS;
  const effectiveAuth =
    authMiddleware ?? (verifyToken ? createAuthMiddleware({ verifyToken }) : requireAuth);

  router.post('/query', effectiveAuth, async (req, res, next) => {
    const parsed = agentQuerySchema.safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json({
        status: 'error',
        message: 'Invalid request payload.',
        details: parsed.error.flatten().fieldErrors,
      });
    }

    const hasImage = Boolean(parsed.data.image);
    const timeoutMs = hasImage ? imageTimeoutMs : textTimeoutMs;
    const controller = new AbortController();
    let cancelReason = null;
    let currentOperation = 'agentRunner';
    let timeoutLogged = false;

    const logTimeoutWarning = () => {
      if (timeoutLogged) {
        return;
      }
      timeoutLogged = true;
      console.warn(
        '[FarmSaathi Agent Timeout]',
        JSON.stringify({
          operation: currentOperation,
          hasImage,
          timeoutMs,
          cancelReason: 'timeout',
        }),
      );
    };

    const timeoutId = setTimeout(() => {
      if (!cancelReason) {
        cancelReason = 'timeout';
        controller.abort(new DOMException('Agent request timed out', 'AbortError'));
      }
    }, timeoutMs);

    const onResponseClose = () => {
      if (!res.writableEnded && !cancelReason) {
        cancelReason = 'client_disconnected';
        controller.abort(new DOMException('Client disconnected', 'AbortError'));
      }
    };

    res.on('close', onResponseClose);

    try {
      let userClient = req.userClient ?? null;
      if (!userClient && req.accessToken) {
        try {
          userClient = userClientFactory(req.accessToken);
        } catch (err) {
          if (err?.statusCode !== 503) {
            throw err;
          }
        }
      }

      const userContext = req.user?.id
        ? { userId: req.user.id, userClient }
        : undefined;

      const result = await agentRunner(parsed.data, {
        signal: controller.signal,
        timeoutMs,
        userContext,
        onOperation: (op) => {
          if (typeof op === 'string' && op) {
            currentOperation = op;
          }
        },
      });

      if (cancelReason === 'client_disconnected' || res.writableEnded || res.destroyed) {
        return undefined;
      }

      if (cancelReason === 'timeout' || controller.signal.aborted) {
        logTimeoutWarning();
        return res.status(504).json({
          status: 'error',
          message: 'FarmSaathi assistant request timed out. Please try again.',
        });
      }

      return res.status(200).json({
        status: 'ok',
        ...result,
      });
    } catch (error) {
      if (cancelReason === 'client_disconnected' || res.writableEnded || res.destroyed) {
        return undefined;
      }

      if (
        cancelReason === 'timeout' ||
        (controller.signal.aborted && error?.name === 'AbortError')
      ) {
        logTimeoutWarning();
        return res.status(504).json({
          status: 'error',
          message: 'FarmSaathi assistant request timed out. Please try again.',
        });
      }

      return next(error);
    } finally {
      clearTimeout(timeoutId);
      res.off('close', onResponseClose);
    }
  });

  return router;
}

export default createAgentRouter();
