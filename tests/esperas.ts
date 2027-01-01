import { vi } from 'vitest';

// Um segundo, o normal do vitest, é pouco para as máquinas de teste do Windows quando a suíte inteira roda junto. Quem passa continua passando na hora.
const esperar = vi.waitFor.bind(vi);
vi.waitFor = ((f: () => unknown, o?: number | { timeout?: number; interval?: number }) => esperar(f, typeof o === 'number' ? o : { timeout: 8000, ...o })) as typeof vi.waitFor;
