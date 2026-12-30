/** Lê um corpo text/event-stream e entrega o conteúdo de cada `data:`. */
export async function* lerSse(corpo: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const leitor = corpo.getReader();
  const decodificador = new TextDecoder();
  let sobra = '';
  let dados: string[] = [];
  try {
    for (;;) {
      const { done, value } = await leitor.read();
      sobra += done ? `${decodificador.decode()}\n\n` : decodificador.decode(value, { stream: true });
      const linhas = sobra.split(/\r\n|\n|\r(?!$)/);
      sobra = linhas.pop() ?? '';
      for (const linha of linhas) {
        if (linha === '') {
          if (dados.length) yield dados.join('\n');
          dados = [];
        } else if (linha.startsWith('data:')) dados.push(linha.slice(5).replace(/^ /, ''));
      }
      if (done) return;
    }
  } finally {
    await leitor.cancel().catch(() => undefined);
  }
}
