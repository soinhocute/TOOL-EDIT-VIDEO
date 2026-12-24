import { handleApiRequest } from '../../deploy/worker-proxy.js';

/**
 * Cloudflare Pages Functions catch-all handler for /api/*
 * Reuses the exact same proxy logic as the standalone Cloudflare Worker.
 */
export function onRequest(context) {
  return handleApiRequest(context.request, context.env);
}
