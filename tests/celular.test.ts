import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import WebSocket from 'ws';
import { interpretarCelular, MAX_MENSAGEM, pareceToken, partirTexto, podeNoCelular } from '../nucleo/celular';
import { juntarConfig, configPadrao } from '../nucleo/config';
import { interpretarVarios } from '../nucleo/intencoes';
import type { DoCliente, DoServidor, Retrato } from '../nucleo/protocolo';
import { Aplicativo } from '../servidor/aplicativo';
import { DepositoEmArquivo } from '../servidor/armazenamento';
import { DepositoDoCelular } from '../servidor/celular';
import { Cofre } from '../servidor/cofre';
import { Lugares } from '../servidor/lugares';
import { PcDeVerdade } from '../servidor/ferramentas/computador';
import { acharFfmpeg } from '../servidor/silencios';
import { abrirRecado, ouvirRecado } from '../servidor/voz/recado';

const BOT = `123456789:${'A'.repeat(35)}`;
const EU = { id: 42, is_bot: false, first_name: 'Dono', last_name: 'Teste' };
const OUTRO = { id: 99, is_bot: false, first_name: 'Curioso' };

describe('regras do celular', () => {
  it('o código do bot tem um formato certo', () => {
    expect(pareceToken(BOT)).toBe(true);
    for (const t of ['', 'oi', '123:abc', `${BOT}\n`, `${BOT}/../x`, `x${BOT}`]) expect(pareceToken(t)).toBe(false);
  });

  it('só entra o que está na lista, e arquivo só com a chave ligada', () => {
    for (const n of ['criar_lembrete', 'estado_pc', 'pesquisar_na_web', 'segunda_opiniao', 'vigiar']) expect(podeNoCelular(n, { arquivos: false })).toBe(true);
    for (const n of ['abrir_programa', 'ajustar', 'mudar_pastas', 'mudar_alcance', 'ver_tela', 'apagar_arquivo', 'criar_arquivo', 'mandar_servico', 'rodar_rotina', 'pegar_copiado', 'restaurar_backup', 'perguntar_agente', 'plugin_qualquer']) {
      expect(podeNoCelular(n, { arquivos: true })).toBe(false);
    }
    expect(podeNoCelular('mandar_para_o_celular', { arquivos: false })).toBe(false);
    expect(podeNoCelular('mandar_para_o_celular', { arquivos: true })).toBe(true);
  });

  it('corta texto comprido sem perder pedaço nem passar do limite', () => {
    expect(partirTexto('oi')).toEqual(['oi']);
    expect(partirTexto('  ')).toEqual([]);
    const frases = Array.from({ length: 300 }, (_, i) => `Frase número ${i} do texto.`).join(' ');
    const partes = partirTexto(frases);
    expect(partes.length).toBeGreaterThan(1);
    expect(partes.every((p) => p.length <= MAX_MENSAGEM)).toBe(true);
    expect(partes.join(' ')).toBe(frases);
    const enorme = partirTexto('a'.repeat(50_000));
    expect(enorme).toHaveLength(4);
    expect(enorme.every((p) => p.length <= MAX_MENSAGEM)).toBe(true);
    expect(enorme.at(-1)).toContain('cortei aqui');
    expect(partirTexto('😀'.repeat(3000)).every((p) => !/[\ud800-\udbff]$|^[\udc00-\udfff]/.test(p))).toBe(true);
  });

  it.each([
    ['liga o celular', 'celular', 'sim'], ['desliga o telegram', 'celular', 'não'], ['desconecta o meu celular', 'celular', 'não'],
    ['me avisa no celular', 'avisos_no_celular', 'sim'], ['para de me avisar no telegram', 'avisos_no_celular', 'não'], ['manda os lembretes pro meu celular', 'avisos_no_celular', 'sim'],
    ['desliga os avisos no celular', 'avisos_no_celular', 'não'], ['liga os arquivos no celular', 'arquivos_no_celular', 'sim'],
    ['deixa ver a tela do pc pelo celular', 'tela_pelo_celular', 'sim'], ['libera a tela do meu computador no celular', 'tela_pelo_celular', 'sim'], ['bloqueia a tela do pc pelo celular', 'tela_pelo_celular', 'não'],
  ])('%s', (frase, opcao, valor) => { expect(interpretarVarios(frase, new Date())).toEqual([{ acao: 'ajustar', args: { opcao, valor } }]); });

  it('pede um arquivo com o nome do jeito que foi escrito', () => {
    expect(interpretarCelular('manda o arquivo Orçamento Final.pdf pro meu celular')).toEqual({ acao: 'mandar_para_o_celular', args: { arquivo: 'Orçamento Final.pdf' } });
    expect(interpretarCelular('Me envia a foto Praia.JPG para o telegram!')).toEqual({ acao: 'mandar_para_o_celular', args: { arquivo: 'Praia.JPG' } });
    for (const f of ['manda isso pro meu celular', 'comprar um celular novo', 'liga pro celular da minha mãe', 'qual celular eu compro?', 'me avisa quando o celular carregar']) expect(interpretarCelular(f)).toBeNull();
    expect(interpretarVarios('me lembra de carregar o celular às 10', new Date())?.[0]?.acao).toBe('criar_lembrete');
  });

  it('a configuração só aceita sim ou não', () => {
    const c = juntarConfig(configPadrao(), { celular: { ligado: 'sim', avisos: 0, arquivos: true, dono: 7 } });
    expect(c.celular).toEqual({ ligado: false, avisos: true, arquivos: true });
  });
});

const ffmpeg = acharFfmpeg();
describe.skipIf(!ffmpeg)('áudio do Telegram, com o ffmpeg de verdade', () => {
  const sinal = () => new AbortController().signal;
  it('abre, entrega em pedaços de até 30 s e junta as falas', async () => {
    const wav = execFileSync(ffmpeg!, ['-v', 'error', '-f', 'lavfi', '-i', 'sine=f=300:r=48000:d=65', '-c:a', 'flac', '-f', 'ogg', 'pipe:1'], { maxBuffer: 20_000_000 });
    const pedacos: Array<[number, boolean]> = [];
    let fechou = 0;
    const texto = await ouvirRecado(wav, () => ({ ouvir: async (pcm, fim) => { pedacos.push([pcm.byteLength, fim]); return [{ texto: ` parte ${pedacos.length} ` }] as never; }, fechar: () => { fechou++; } }), sinal());
    expect(texto).toBe('parte 1 parte 2 parte 3');
    expect(pedacos.map(([n]) => n / 32_000)).toEqual([30, 30, 5]);
    expect(pedacos.map(([, f]) => f)).toEqual([false, false, true]);
    expect(fechou).toBe(1);
  });
  it('recusa o que não é áudio, e uma lista de reprodução não abre arquivo nem endereço', async () => {
    await expect(abrirRecado(Buffer.from('não sou um áudio'), sinal())).rejects.toThrow('Não consegui abrir');
    await expect(abrirRecado(Buffer.from('#EXTM3U\n#EXTINF:1,\nfile:///etc/hosts\n'), sinal())).rejects.toThrow('Não consegui abrir');
  });
});

/** Um Telegram de mentira, em um servidor deste PC. */
class TelegramFalso {
  servidor!: Server;
  endereco = '';
  mandadas: Array<{ metodo: string; corpo: Record<string, any> }> = [];
  arquivos: string[] = [];
  baixaveis = new Map<string, Buffer>();
  recusar = 0;
  private fila: object[] = [];
  private solta: (() => void) | null = null;
  private n = 100;

  async abrir(): Promise<void> {
    this.servidor = createServer((req, res) => {
      const partes: Buffer[] = [];
      req.on('data', (b: Buffer) => partes.push(b)).on('end', () => void this.responder(req.url!, Buffer.concat(partes), res));
    });
    await new Promise<void>((ok) => this.servidor.listen(0, '127.0.0.1', ok));
    this.endereco = `http://127.0.0.1:${(this.servidor.address() as AddressInfo).port}`;
  }
  private async responder(url: string, corpo: Buffer, res: import('node:http').ServerResponse): Promise<void> {
    const json = (status: number, v: unknown) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(v)); };
    if (this.recusar) return json(this.recusar, { ok: false, error_code: this.recusar });
    const baixar = new RegExp(`^/file/bot${BOT}/(.+)$`).exec(url)?.[1];
    if (baixar) { const b = this.baixaveis.get(baixar); if (!b) return json(404, {}); res.writeHead(200); return void res.end(b); }
    const metodo = new RegExp(`^/bot${BOT}/(\\w+)$`).exec(url)?.[1];
    if (!metodo) return json(401, { ok: false, error_code: 401 });
    if (metodo === 'sendDocument') { this.arquivos.push(corpo.toString('latin1')); return json(200, { ok: true, result: { message_id: ++this.n } }); }
    const c = JSON.parse(corpo.toString('utf8')) as Record<string, any>;
    if (metodo === 'getMe') return json(200, { ok: true, result: { username: 'teste_bot' } });
    if (metodo === 'getFile') return json(200, { ok: true, result: { file_path: c.file_id, file_size: this.baixaveis.get(c.file_id)?.length ?? 0 } });
    if (metodo === 'getUpdates') {
      if (!this.fila.length) await new Promise<void>((ok) => { this.solta = ok; setTimeout(ok, 1000); });
      return json(200, { ok: true, result: this.fila.splice(0) });
    }
    if (metodo !== 'sendChatAction') this.mandadas.push({ metodo, corpo: c });
    json(200, { ok: true, result: { message_id: ++this.n } });
  }
  chega(x: object): void { this.fila.push({ update_id: ++this.n, ...x }); this.solta?.(); }
  diz(texto: string, de: { id: number } = EU, extra: object = {}): void { this.chega({ message: { message_id: ++this.n, date: Math.floor(Date.now() / 1000), from: de, chat: { id: de.id, type: 'private' }, text: texto, ...extra } }); }
  toca(data: string, de: { id: number } = EU): void { this.chega({ callback_query: { id: `q${++this.n}`, from: de, data, message: { message_id: 1, chat: { id: de.id, type: 'private' } } } }); }
  textos(para = EU.id): string[] { return this.mandadas.filter((m) => m.metodo === 'sendMessage' && m.corpo.chat_id === para).map((m) => m.corpo.text as string); }
}

describe('pelo servidor, com um Telegram simulado', { timeout: 30_000 }, () => {
  let pasta: string;
  let tg: TelegramFalso;
  let app: Aplicativo;
  let deposito: DepositoEmArquivo;
  let cofre: Cofre;
  let ws: WebSocket;
  let chegou: DoServidor[];
  const abertos: string[] = [];
  class PcFalso extends PcDeVerdade {
    override async abrirEndereco(u: string) { abertos.push(u); }
    override async abrirPrograma(n: string) { abertos.push(n); return n; }
    override async estado() { return { cpu: 7, ramUsada: 1, ramTotal: 2, discos: [], gpu: null, ligadoHa: 1 }; }
  }
  const mandar = (m: DoCliente) => ws.send(JSON.stringify(m));
  const retrato = (): Retrato => (chegou.filter((m) => m.tipo === 'retrato').at(-1) as Extract<DoServidor, { tipo: 'retrato' }>).retrato;
  const ate = (f: () => unknown) => vi.waitFor(() => { expect(f()).toBeTruthy(); }, { timeout: 15_000 });
  const subir = async () => {
    app = new Aplicativo({
      jogoAberto: () => false, areaDeCopia: { vigia: () => ({ existe: false, ligar() {}, fechar() {} }), copiar: async () => undefined }, deposito, cofre, token: 't', versao: 'teste', pastaDados: pasta, pastaWeb: join(pasta, 'web'), pastasPlugins: [], pc: new PcFalso(async () => []), enderecoTelegram: tg.endereco, lugares: new Lugares(pasta, [join(pasta, 'fechada')], false),
    });
    const porta = await app.iniciar(0);
    ws = new WebSocket(`ws://127.0.0.1:${porta}/ws`, { origin: `http://127.0.0.1:${porta}` });
    chegou = [];
    ws.on('message', (m) => chegou.push(JSON.parse(String(m)) as DoServidor));
    await new Promise((ok) => ws.on('open', ok));
    mandar({ tipo: 'entrar', token: 't' });
    await ate(() => chegou.some((m) => m.tipo === 'retrato'));
  };
  const conectar = async () => {
    mandar({ tipo: 'celular', fazer: 'bot', codigo: BOT });
    await ate(() => retrato().celular.codigo);
    tg.diz(retrato().celular.codigo);
    await ate(() => retrato().celular.pedido);
    mandar({ tipo: 'celular', fazer: 'aceitar' });
    await ate(() => retrato().celular.dono && tg.textos().some((t) => t.startsWith('Pronto, este celular')));
  };

  beforeEach(async () => {
    pasta = mkdtempSync(join(tmpdir(), 'menoli-celular-'));
    mkdirSync(join(pasta, 'web'));
    abertos.length = 0;
    tg = new TelegramFalso();
    await tg.abrir();
    deposito = new DepositoEmArquivo(join(pasta, 'dados.json'));
    cofre = new Cofre(join(pasta, 'chaves'));
    await subir();
  });
  afterEach(async () => {
    ws.terminate();
    await app.fechar();
    tg.servidor.closeAllConnections();
    await new Promise((ok) => tg.servidor.close(ok));
    rmSync(pasta, { recursive: true, force: true });
  });

  it('conecta com o código certo e o clique no PC, e a chave nunca chega à tela', async () => {
    expect(retrato().celular.situacao).toBe('sem_bot');
    mandar({ tipo: 'celular', fazer: 'bot', codigo: BOT });
    await ate(() => retrato().celular.codigo);
    expect(retrato().celular).toMatchObject({ bot: 'teste_bot', dono: '' });
    // Quem não tem o código não entra, e quem erra demais cancela o código.
    tg.diz('oi', OUTRO);
    await ate(() => tg.textos(OUTRO.id).some((t) => t.includes('código de 8 números')));
    tg.diz(retrato().celular.codigo.replace(' ', ''));
    await ate(() => retrato().celular.pedido === 'Dono Teste');
    // Antes do clique, nada funciona.
    tg.diz('cria a tarefa cedo demais');
    await new Promise((ok) => setTimeout(ok, 200));
    expect(deposito.ler().tarefas).toEqual([]);
    mandar({ tipo: 'celular', fazer: 'aceitar' });
    await ate(() => retrato().celular.dono === 'Dono Teste');
    expect(retrato().config.celular.ligado).toBe(true);
    await ate(() => tg.textos().some((t) => t.startsWith('Pronto, este celular')));
    expect(deposito.ler().tarefas).toEqual([]);
    expect(JSON.stringify(chegou)).not.toContain(BOT);
    expect(JSON.stringify(deposito.ler())).not.toMatch(/AAAAAAAA|"id":42/);
  });

  it('cinco códigos errados cancelam, e recusar não conecta ninguém', async () => {
    mandar({ tipo: 'celular', fazer: 'bot', codigo: BOT });
    await ate(() => retrato().celular.codigo);
    const certo = retrato().celular.codigo.replace(' ', '');
    const errado = certo === '00000000' ? '11111111' : '00000000';
    for (let i = 0; i < 5; i++) tg.diz(errado, OUTRO);
    await ate(() => retrato().celular.erro.includes('tentativas erradas'));
    expect(retrato().celular).toMatchObject({ codigo: '', situacao: 'sem_celular' });
    mandar({ tipo: 'celular', fazer: 'comecar' });
    await ate(() => retrato().celular.codigo);
    tg.diz(retrato().celular.codigo, OUTRO);
    await ate(() => retrato().celular.pedido === 'Curioso');
    mandar({ tipo: 'celular', fazer: 'recusar' });
    await ate(() => !retrato().celular.pedido);
    expect(retrato().celular.dono).toBe('');
    expect(cofre.obter('telegram-dono', '')).toBeFalsy();
  });

  it('atende só quem está conectado, em conversa particular, e separado da conversa do PC', async () => {
    await conectar();
    tg.mandadas.length = 0;
    tg.diz('cria a tarefa comprar pão', OUTRO);
    tg.chega({ message: { message_id: 1, date: Math.floor(Date.now() / 1000), from: EU, chat: { id: -5, type: 'group' }, text: 'cria a tarefa do grupo' } });
    tg.diz('cria a tarefa levar o cachorro');
    await ate(() => tg.textos().some((t) => t.includes('levar o cachorro')));
    expect(deposito.ler().tarefas.map((t) => t.texto)).toEqual(['levar o cachorro']);
    expect(tg.textos(OUTRO.id)).toEqual([]);
    expect(deposito.ler().atividades[0]).toMatchObject({ ferramenta: 'criar_tarefa', celular: true });
    // A resposta não aparece nem é falada no PC.
    expect(chegou.some((m) => m.tipo === 'resposta')).toBe(false);
    // Mas dá para desfazer com o botão de lá.
    await ate(() => retrato().atividades[0]?.podeDesfazer);
    mandar({ tipo: 'desfazer', id: retrato().atividades[0]!.id });
    await ate(() => deposito.ler().tarefas.length === 0);
  });

  it('não abre programa, não muda ajuste e não herda o "Permitir tudo"', async () => {
    deposito.mudar((d) => { d.config.autonomo = 'tudo'; });
    await conectar();
    for (const t of ['abre o youtube', 'volume 40%', 'liga o permitir tudo', 'libera a pasta downloads']) {
      tg.mandadas.length = 0;
      tg.diz(t);
      await ate(() => tg.textos().length);
      expect(tg.textos()[0]).toContain('com você no PC');
    }
    expect(abertos).toEqual([]);
    expect(deposito.ler().config.voz.volume).toBe(1);
    expect(new DepositoDoCelular(deposito).ler().config.autonomo).toBe('');
    expect(deposito.ler().config.autonomo).toBe('tudo');
  });

  it('arquivo: fechado por padrão, e com a chave ligada só sai depois do toque', async () => {
    const livre = join(pasta, 'livre');
    mkdirSync(livre);
    writeFileSync(join(livre, 'Contrato.txt'), 'conteudo do contrato');
    writeFileSync(join(livre, 'senhas.env'), 'segredo');
    writeFileSync(join(pasta, 'fora.txt'), 'nada de fora');
    deposito.mudar((d) => { d.config.pastasBusca = [livre]; });
    await conectar();
    tg.mandadas.length = 0;
    tg.diz('manda o Contrato.txt pro meu celular');
    await ate(() => tg.textos().some((t) => t.includes('está desligado')));
    mandar({ tipo: 'configurar', config: { celular: { arquivos: true } } });
    await ate(() => retrato().config.celular.arquivos);

    const cartao = () => tg.mandadas.filter((m) => m.corpo.reply_markup).at(-1);
    tg.diz('manda o Contrato.txt pro meu celular');
    await ate(cartao);
    expect(cartao()!.corpo.text).toContain('Contrato.txt');
    const [nao, sim] = cartao()!.corpo.reply_markup.inline_keyboard[0] as Array<{ text: string; callback_data: string }>;
    expect(nao!.text).toBe('Não');
    // O toque de outra pessoa não vale.
    tg.toca(sim!.callback_data, OUTRO);
    tg.toca('s:inventado');
    await ate(() => tg.mandadas.some((m) => m.metodo === 'answerCallbackQuery'));
    expect(tg.arquivos).toEqual([]);
    tg.toca(sim!.callback_data);
    await ate(() => tg.textos().some((t) => t.startsWith('Mandei Contrato.txt')));
    expect(tg.arquivos[0]).toContain('conteudo do contrato');
    await ate(() => tg.mandadas.some((m) => m.metodo === 'editMessageText' && m.corpo.text.endsWith('Autorizado.')));

    // "Não" não manda, e o que está fora da cerca ou parece senha nem pergunta.
    const antes = tg.mandadas.filter((m) => m.corpo.reply_markup).length;
    tg.diz('manda o Contrato.txt pro meu celular');
    await ate(() => tg.mandadas.filter((m) => m.corpo.reply_markup).length > antes);
    tg.toca((cartao()!.corpo.reply_markup.inline_keyboard[0] as Array<{ callback_data: string }>)[0]!.callback_data);
    await ate(() => tg.textos().some((t) => t.includes('não fiz')));
    tg.diz('manda o senhas.env pro meu celular');
    await ate(() => tg.textos().some((t) => t.includes('senha ou chave')));
    tg.diz(`manda o ${join(pasta, 'fora.txt')} pro meu celular`);
    await ate(() => tg.textos().some((t) => t.includes('fora das pastas')));
    expect(tg.arquivos).toHaveLength(1);
  });

  it('uma pergunta com opções vira botões, e escrever também responde', async () => {
    const lidas: string[] = [];
    const ia = createServer((q, r) => {
      const partes: Buffer[] = [];
      q.on('data', (b: Buffer) => partes.push(b)).on('end', () => {
        if (q.url !== '/api/chat') { r.statusCode = 404; return void r.end('{}'); }
        const ultima = (JSON.parse(Buffer.concat(partes).toString('utf8')) as { messages: Array<{ role: string; content: string }> }).messages.at(-1)!;
        if (ultima.role === 'tool') lidas.push(ultima.content);
        const message = ultima.role === 'tool' ? { content: 'Certo, entendi.' } : { content: '', tool_calls: [{ function: { name: 'perguntar_com_opcoes', arguments: { pergunta: 'Qual cor?', opcoes: 'Azul: combina\nVerde\nRoxo' } } }] };
        r.end(`${JSON.stringify({ message, done: true })}\n`);
      });
    });
    await new Promise<void>((ok) => { ia.listen(0, '127.0.0.1', ok); });
    deposito.mudar((d) => { d.config = juntarConfig(d.config, { cerebro: 'ollama', provedores: { ollama: { modelo: 'falso', url: `http://127.0.0.1:${(ia.address() as AddressInfo).port}` } } }); });
    await conectar();
    const cartoes = () => tg.mandadas.filter((m) => m.metodo === 'sendMessage' && m.corpo.reply_markup);
    tg.diz('me pergunta a cor do site');
    await ate(() => cartoes().length === 1);
    expect(cartoes()[0]!.corpo.text).toContain('Qual cor?\n\n1. Azul: combina\n2. Verde\n3. Roxo');
    const linhas = cartoes()[0]!.corpo.reply_markup.inline_keyboard as Array<Array<{ text: string; callback_data: string }>>;
    expect(linhas.map((l) => l.map((b) => b.text))).toEqual([['Azul'], ['Verde'], ['Roxo'], ['Decide você']]);
    tg.toca(linhas[1]![0]!.callback_data.replace(/^1/, '7'));
    tg.toca(linhas[1]![0]!.callback_data);
    await ate(() => lidas.length === 1);
    expect(lidas[0]).toBe('A pessoa escolheu: Verde.');
    await ate(() => tg.mandadas.some((m) => m.metodo === 'editMessageText' && m.corpo.text.endsWith('Você escolheu: Verde.')));
    await ate(() => tg.textos().some((t) => t === 'Certo, entendi.'));
    tg.diz('me pergunta a cor do site de novo');
    await ate(() => cartoes().length === 2);
    tg.diz('a terceira');
    await ate(() => lidas.length === 2);
    expect(lidas[1]).toBe('A pessoa escolheu: Roxo.');
    ia.close();
  });

  it('avisos do PC vão junto, e param quando a pessoa desliga', async () => {
    await conectar();
    const emitir = (m: DoServidor) => (app as unknown as { emitir(m: DoServidor): void }).emitir(m);
    emitir({ tipo: 'aviso', titulo: 'Render', texto: 'terminou', falar: true, tom: 'ok' });
    emitir({ tipo: 'aviso', titulo: 'Silencioso', texto: 'só na tela', falar: false, tom: 'info' });
    await ate(() => tg.textos().includes('Render: terminou'));
    mandar({ tipo: 'configurar', config: { celular: { avisos: false } } });
    await ate(() => !retrato().config.celular.avisos);
    emitir({ tipo: 'aviso', titulo: 'Render', texto: 'de novo', falar: true, tom: 'ok' });
    tg.diz('/ajuda');
    await ate(() => tg.textos().filter((t) => t.startsWith('Daqui do celular')).length);
    expect(tg.textos().some((t) => t.includes('de novo') || t.includes('Silencioso'))).toBe(false);
  });

  it('foto vai para a IA, que só recebe as ferramentas do celular', async () => {
    const pedidos: any[] = [];
    const ia = createServer((req, res) => {
      let c = '';
      req.on('data', (b) => { c += b; }).on('end', () => {
        pedidos.push(JSON.parse(c));
        // Mesmo se a IA inventar uma ferramenta que não recebeu, ela não roda.
        const delta = pedidos.length === 1 ? { tool_calls: [{ index: 0, id: 'c1', function: { name: 'abrir_programa', arguments: '{"nome":"calculadora"}' } }] } : { content: 'É um gato.' };
        res.writeHead(200, { 'content-type': 'text/event-stream' });
        res.end(`data: ${JSON.stringify({ choices: [{ delta, finish_reason: pedidos.length === 1 ? 'tool_calls' : 'stop' }] })}\n\ndata: [DONE]\n\n`);
      });
    });
    await new Promise<void>((ok) => ia.listen(0, '127.0.0.1', ok));
    try {
      mandar({ tipo: 'configurar', config: { cerebro: 'personalizado', provedores: { personalizado: { modelo: 'teste', url: `http://127.0.0.1:${(ia.address() as AddressInfo).port}/v1` } } } } as DoCliente);
      await conectar();
      tg.baixaveis.set('foto1', Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 1)]));
      tg.chega({ message: { message_id: 5, date: Math.floor(Date.now() / 1000), from: EU, chat: { id: EU.id, type: 'private' }, caption: 'o que é isso na foto?', photo: [{ file_id: 'foto1', width: 90, height: 90, file_size: 204 }] } });
      await ate(() => tg.textos().includes('É um gato.'));
      const nomes = pedidos[0].tools.map((t: { function: { name: string } }) => t.function.name) as string[];
      expect(nomes).toContain('criar_lembrete');
      for (const n of ['abrir_programa', 'ajustar', 'ver_tela', 'ler_arquivo', 'mandar_para_o_celular', 'perguntar_agente']) expect(nomes).not.toContain(n);
      expect(JSON.stringify(pedidos[0].messages)).toContain('data:image/jpeg;base64,/9j/');
      expect(pedidos[0].messages[0].content).toContain('pelo Telegram');
      expect(abertos).toEqual([]);
    } finally { ia.closeAllConnections(); await new Promise((ok) => ia.close(ok)); }
  });

  it('"aliás" no meio do trabalho entra no mesmo pedido', async () => {
    const pedidos: any[] = [];
    let soltar = (): void => undefined;
    const ia = createServer((req, res) => {
      let c = '';
      req.on('data', (b) => { c += b; }).on('end', () => {
        const n = pedidos.push(JSON.parse(c));
        const fim = (): void => { res.writeHead(200, { 'content-type': 'text/event-stream' }); res.end(`data: ${JSON.stringify({ choices: [{ delta: { content: n === 1 ? 'Notas.' : 'Em inglês: notes.' }, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`); };
        if (n === 1) soltar = fim; else fim();
      });
    });
    await new Promise<void>((ok) => ia.listen(0, '127.0.0.1', ok));
    try {
      mandar({ tipo: 'configurar', config: { cerebro: 'personalizado', provedores: { personalizado: { modelo: 'teste', url: `http://127.0.0.1:${(ia.address() as AddressInfo).port}/v1` } } } } as DoCliente);
      await conectar();
      tg.diz('como se diz notas em espanhol');
      await ate(() => pedidos.length === 1);
      tg.diz('aliás, em inglês também');
      await ate(() => tg.textos().some((t) => t.startsWith('Certo. Levo isso em conta')));
      expect(pedidos).toHaveLength(1);
      soltar();
      await ate(() => tg.textos().some((t) => t.includes('Em inglês: notes.')));
      expect(JSON.stringify(pedidos[1].messages.at(-1))).toContain('aliás, em inglês também');
    } finally { ia.closeAllConnections(); await new Promise((ok) => ia.close(ok)); }
  });

  it('mensagem velha não vira ação, encaminhada não vira ordem, e o que não entende ele diz', async () => {
    await conectar();
    tg.mandadas.length = 0;
    const velha = { date: Math.floor(Date.now() / 1000) - 3600 };
    tg.diz('cria a tarefa antiga', EU, velha);
    tg.diz('cria a tarefa antiga dois', EU, velha);
    await ate(() => tg.textos().some((t) => t.includes('2 mensagens')));
    tg.diz('cria a tarefa mandar dinheiro', EU, { forward_origin: { type: 'user' } });
    await ate(() => tg.textos().some((t) => t.includes('escolha uma IA')));
    tg.chega({ message: { message_id: 1, date: Math.floor(Date.now() / 1000), from: EU, chat: { id: EU.id, type: 'private' }, sticker: {} } });
    await ate(() => tg.textos().some((t) => t.includes('texto, áudio e foto')));
    expect(deposito.ler().tarefas).toEqual([]);
  });

  it('desligar para de ler, e abrir de novo volta com o mesmo celular', async () => {
    await conectar();
    await app.fechar();
    ws.terminate();
    cofre = new Cofre(join(pasta, 'chaves'));
    await cofre.abrir();
    deposito = new DepositoEmArquivo(join(pasta, 'dados.json'));
    await subir();
    await ate(() => retrato().celular.situacao === 'ligado');
    expect(retrato().celular.dono).toBe('Dono Teste');
    tg.diz('cria a tarefa de volta');
    await ate(() => deposito.ler().tarefas.length === 1);
    mandar({ tipo: 'falar', id: 'a1', texto: 'desliga o celular' });
    await ate(() => retrato().celular.situacao === 'desligado');
    tg.diz('cria a tarefa que não pode');
    await new Promise((ok) => setTimeout(ok, 300));
    expect(deposito.ler().tarefas).toHaveLength(1);
    // Ligar de novo por voz mostra o cartão no PC.
    mandar({ tipo: 'falar', id: 'a2', texto: 'liga o celular' });
    await ate(() => chegou.some((m) => m.tipo === 'confirmacao' && m.pedido.titulo === 'Responder pelo celular'));
    mandar({ tipo: 'celular', fazer: 'apagar_bot' });
    await ate(() => retrato().celular.situacao === 'sem_bot');
    expect(cofre.obter('telegram', '')).toBeFalsy();
  });

  it('bot recusado e código errado explicam, sem vazar a chave no registro', async () => {
    const erros = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const aviso = () => chegou.flatMap((m) => (m.tipo === 'aviso' && m.titulo === 'Celular' ? [m.texto] : [])).at(-1) ?? '';
    mandar({ tipo: 'celular', fazer: 'bot', codigo: 'qualquer coisa' });
    await ate(() => aviso().includes('não parece o código'));
    tg.recusar = 401;
    mandar({ tipo: 'celular', fazer: 'bot', codigo: BOT });
    await ate(() => aviso().includes('não aceitou'));
    expect(cofre.obter('telegram', '')).toBeFalsy();
    tg.recusar = 0;
    await conectar();
    tg.recusar = 401;
    tg.chega({});
    await ate(() => retrato().celular.situacao === 'recusado');
    expect(erros.mock.calls.flat().join(' ')).not.toContain('AAAAAAAA');
    erros.mockRestore();
  });
});
