import { verifySupabaseAccessToken } from '../config/supabase.js';

export function extractBearerToken(authorizationHeader) {
  if (typeof authorizationHeader !== 'string') {
    return null;
  }

  const trimmed = authorizationHeader.trim();
  const match = /^Bearer\s+(\S+)$/i.exec(trimmed);
  if (!match) {
    return null;
  }

  return match[1];
}

export function createAuthMiddleware({ verifyToken = verifySupabaseAccessToken } = {}) {
  return async function requireAuthMiddleware(req, res, next) {
    const token = extractBearerToken(req.headers?.authorization);

    if (!token) {
      return res.status(401).json({
        status: 'error',
        message: 'Authentication required. Provide a single Bearer token.',
      });
    }

    try {
      const user = await verifyToken(token);
      if (!user || !user.id) {
        return res.status(401).json({
          status: 'error',
          message: 'Invalid or expired authentication token.',
        });
      }

      req.user = user;
      req.accessToken = token;
      return next();
    } catch (error) {
      if (error?.statusCode === 503) {
        return res.status(503).json({
          status: 'error',
          message: 'Authentication service is not configured.',
        });
      }
      return res.status(401).json({
        status: 'error',
        message: 'Invalid or expired authentication token.',
      });
    }
  };
}

export const requireAuth = createAuthMiddleware();
