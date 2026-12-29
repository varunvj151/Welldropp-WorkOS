import type { RequestHandler } from 'express';
// The edge checks the trusted connecting IP in a persistent Budget before
// handing requests to Express. Avoid Node's process-local timer-based store.
export const apiRateLimiter: RequestHandler = (_req, _res, next) => next();
export const authRateLimiter = apiRateLimiter;
export const refreshRateLimiter = apiRateLimiter;
