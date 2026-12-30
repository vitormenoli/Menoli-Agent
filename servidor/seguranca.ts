import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage } from 'node:http';

export const novoToken = (): string => randomBytes(32).toString('base64url');

const resumo = (t: string) => createHash('sha256').update(t).digest();
export function tokenCerto(esperado: string, recebido: unknown): boolean {
  return typeof recebido === 'string' && timingSafeEqual(resumo(esperado), resumo(recebido));
}

/** Host errado é sinal de DNS rebinding: um site de fora apontando para o seu PC. */
export function hostCerto(req: IncomingMessage, porta: number): boolean {
  return req.headers.host === `127.0.0.1:${porta}` || req.headers.host === `localhost:${porta}`;
}

export function origemCerta(req: IncomingMessage, porta: number, extra?: string): boolean {
  const o = req.headers.origin;
  return o === `http://127.0.0.1:${porta}` || o === `http://localhost:${porta}` || (extra !== undefined && o === extra);
}

export function cabecalhos(porta: number): Record<string, string> {
  return {
    'content-security-policy': [
      "default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:", "media-src 'self' blob:",
      "font-src 'self' data:", `connect-src 'self' ws://127.0.0.1:${porta} ws://localhost:${porta}`,
      "object-src 'none'", "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'",
    ].join('; '),
    'permissions-policy': 'microphone=(self), camera=(), geolocation=()',
    'cross-origin-opener-policy': 'same-origin',
    'cross-origin-resource-policy': 'same-origin',
    'referrer-policy': 'no-referrer',
    'x-content-type-options': 'nosniff',
    'x-frame-options': 'DENY',
  };
}
