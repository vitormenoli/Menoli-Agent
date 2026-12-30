/** O texto de um erro pode repetir um pedido ou uma resposta. Aqui fica só o tipo, o código e onde aconteceu. */
export function semConversa(e: unknown): string {
  if (!(e instanceof Error)) return 'erro desconhecido';
  const { code, status } = e as { code?: unknown; status?: unknown };
  const detalhe = [code, status].filter((x) => typeof x === 'number' || (typeof x === 'string' && /^\w{1,40}$/.test(x))).join(' ');
  const onde = (e.stack ?? '').split('\n').filter((l) => /^\s+at .+:\d+:\d+\)?$/.test(l)).slice(0, 6).map((l) => l.trim());
  return [`${/^\w{1,60}$/.test(e.name) ? e.name : 'Error'}${detalhe ? ` ${detalhe}` : ''}`, ...onde].join(' | ');
}
