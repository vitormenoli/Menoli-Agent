import { mkdirSync, mkdtempSync, realpathSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Assistente } from '../nucleo/assistente';
import { juntarConfig } from '../nucleo/config';
import { Deposito } from '../nucleo/deposito';
import { validar } from '../nucleo/esquema';
import { Registro, type Resultado } from '../nucleo/ferramentas/registro';
import type { DoServidor } from '../nucleo/protocolo';
import type { Passo } from '../nucleo/provedores/tipos';
import { ferramentasDeArquivos } from '../servidor/ferramentas/arquivos';
import { ferramentasDeCodigo, lerPeriodoDosArquivos, padraoParaRegex } from '../servidor/ferramentas/codigo';
import type { Administrador } from '../servidor/administrador';
import { ferramentasDeTerminal, temEComercial } from '../servidor/ferramentas/terminal';
import { soPermitido } from '../nucleo/ferramentas/ajustes';
import { Lugares } from '../servidor/lugares';
import { limparSaida, montar, Saida, Terminal } from '../servidor/terminal';

const base = realpathSync.native(mkdtempSync(join(tmpdir(), 'menoli-terminal-')));
afterAll(() => rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));
const WINDOWS = process.platform === 'win32';
/** O mesmo pedido, escrito para o terminal de cada sistema. */
const c = (windows: string, resto: string) => (WINDOWS ? windows : resto);
const DORME = c('Start-Sleep 60', 'sleep 60');

let n = 0;
let casa: string;
let terminal: Terminal;
let registro: Registro;
let deposito: Deposito;
let corte: AbortController;

beforeEach(() => {
  casa = join(base, String(++n));
  mkdirSync(join(casa, 'Documents', 'site', 'src'), { recursive: true });
  mkdirSync(join(casa, 'fechada'));
  terminal = new Terminal();
  corte = new AbortController();
  const lugares = new Lugares(casa, [join(casa, 'fechada')], false);
  registro = new Registro([...ferramentasDeTerminal(terminal, lugares), ...ferramentasDeCodigo(lugares), ...ferramentasDeArquivos(async () => undefined, lugares)]);
  deposito = new Deposito();
  deposito.mudar((d) => { d.config = juntarConfig(d.config, { acessoArquivos: 'pc' }); });
});
afterEach(async () => { await Promise.all(terminal.abertos().map((x) => terminal.parar(x.numero))); });

const fazer = async (nome: string, args: Record<string, unknown>): Promise<Resultado> => {
  const f = registro.obter(nome)!;
  const v = validar(f.parametros, args);
  if (!v.ok) throw new Error(v.erro);
  return f.executar(v.args, { deposito, agora: () => new Date(), sinal: corte.signal, origem: 'ia', pedido: '', conversa: 0 } as never);
};
const site = () => join(casa, 'Documents', 'site');

/** O PowerShell do Windows recusa os primeiros e aceita os outros: conferido com o leitor dele mesmo. */
const RECUSADOS = ['cd site && npm test', 'npm test||echo falhou', 'git commit -m "a && b" && git push', "echo 'it''s' && dir", 'echo a#b && dir', 'echo "x`"" && dir', '# primeiro\ndir && dir', 'echo “oi” && dir', 'cmd --% /c a && b'];
const ACEITOS = ['npm test; if ($?) { npm run build }', 'git commit -m "a && b"', "echo 'a || b'", 'cmd /c "npm run a && npm run b"', 'dir # um && dois', '<# a && b #> dir', 'echo "x`" && y"', 'echo `&`&', "@'\na && b\n'@", '@"\na || b\n"@', 'echo “a && b”', 'dir | sort'];

describe('o && no PowerShell do Windows', () => {
  it.each(RECUSADOS)('recusa: %s', (x) => expect(temEComercial(x)).toBe(true));
  it.each(ACEITOS)('deixa passar: %s', (x) => expect(temEComercial(x)).toBe(false));

  it.runIf(WINDOWS)('fala com a IA antes do cartão, e o cmd continua aceitando', async () => {
    const f = registro.obter('rodar_comando')!;
    await expect(f.detalhe!({ comando: 'cd site && npm test' }, deposito.ler().config)).rejects.toThrow('não aceita &&');
    await expect(fazer('rodar_comando', { comando: 'echo um && echo dois' })).rejects.toThrow('Nada rodou');
    expect((await fazer('rodar_comando', { comando: 'echo um && echo dois', terminal: 'cmd' })).texto).toContain('dois');
  });
});

describe('rodar comando', () => {
  it('devolve o que saiu, com acento e aspas, na pasta pedida', async () => {
    const r = await fazer('rodar_comando', { comando: c('Write-Output "olá, ação"; (Get-Location).Path', 'echo "olá, ação"; pwd'), pasta: site() });
    expect(r.texto).toContain('olá, ação');
    expect(r.texto).toContain(site());
    expect(r.texto).toContain('código 0');
    expect(r.externo).toBe(true);
  }, 30_000);

  it('conta o código de erro do programa e o que saiu como erro', async () => {
    const r = await fazer('rodar_comando', { comando: 'node -e "console.error(\'quebrou\');process.exit(7)"' });
    expect(r.texto).toContain('quebrou');
    expect(r.texto).toContain('código 7');
    const s = await fazer('rodar_comando', { comando: c('Get-Item naoexiste-xyz', 'ls naoexiste-xyz') });
    expect(s.texto).not.toContain('código 0');
    expect(s.texto).toContain('naoexiste-xyz');
    expect(s.texto).not.toContain('CLIXML');
  }, 30_000);

  it.runIf(WINDOWS)('roda no cmd, com acento', async () => {
    const r = await fazer('rodar_comando', { terminal: 'cmd', comando: 'echo "olá" !x! & echo a^&b & exit /b 3', pasta: site() });
    expect(r.texto).toContain('"olá"');
    expect(r.texto).toContain('!x!');
    expect(r.texto).toContain('a&b');
    expect(r.texto).toContain('código 3');
    await expect(fazer('rodar_comando', { terminal: 'cmd', comando: 'echo a\necho b' })).rejects.toThrow('uma linha');
  }, 30_000);

  it('não entrega as chaves do aplicativo nem as que aparecem na saída', async () => {
    process.env.MENOLI_CHAVE_TESTE = 'valor-secreto-do-app';
    try {
      const r = await fazer('rodar_comando', { comando: 'node -e "console.log(JSON.stringify(process.env));console.log(\'sk-\'+\'a\'.repeat(40))"' });
      expect(r.texto).not.toContain('valor-secreto-do-app');
      expect(r.texto).not.toContain('a'.repeat(40));
    } finally { delete process.env.MENOLI_CHAVE_TESTE; }
  }, 30_000);

  it('para no prazo, com os filhos dele', async () => {
    const filho = join(casa, 'filho.txt');
    writeFileSync(join(site(), 'pai.cjs'), `const p=require('child_process').spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:'inherit'});require('fs').writeFileSync(${JSON.stringify(filho)},String(p.pid));setInterval(()=>{},1000)`);
    const r = await fazer('rodar_comando', { comando: 'node pai.cjs', pasta: site(), prazo: 4 });
    expect(r.texto).toContain('parei no prazo');
    const { readFileSync } = await import('node:fs');
    const pid = Number(readFileSync(filho, 'utf8'));
    await expect.poll(() => { try { process.kill(pid, 0); return 'vivo'; } catch { return 'parou'; } }, { timeout: 5000 }).toBe('parou');
  }, 30_000);

  it('o Parar da pessoa interrompe na hora', async () => {
    const vai = fazer('rodar_comando', { comando: DORME });
    setTimeout(() => corte.abort(), 800);
    const antes = Date.now();
    await expect(vai).rejects.toThrow('Parei');
    expect(Date.now() - antes).toBeLessThan(8000);
    expect(terminal.abertos()).toHaveLength(0);
  }, 30_000);

  it('deixa rodando, mostra a saída e para', async () => {
    const r = await fazer('rodar_comando', { comando: 'node -e "console.log(\'no ar\');setInterval(()=>{},1000)"', deixar_rodando: true });
    expect(r.texto).toContain('rodando há');
    expect((await fazer('ver_saida', {})).texto).toContain('1. node');
    await expect.poll(async () => (await fazer('ver_saida', { numero: 1 })).texto, { timeout: 8000 }).toContain('no ar');
    expect((await fazer('parar_comando', {})).texto).toContain('Parei');
    expect(terminal.abertos()).toHaveLength(0);
    expect((await fazer('parar_comando', { numero: 1 })).texto).toContain('já tinha terminado');
    await expect(fazer('ver_saida', { numero: 9 })).rejects.toThrow('número 9');
  }, 30_000);

  it('recusa letra invisível, pasta do sistema e pasta que não existe, antes de perguntar', async () => {
    const f = registro.obter('rodar_comando')!;
    const detalhe = (a: Record<string, string>) => f.detalhe!(a, deposito.ler().config);
    await expect(detalhe({ comando: 'echo a\u202eb' })).rejects.toThrow('invisíveis');
    await expect(detalhe({ comando: 'ls', pasta: join(casa, 'fechada') })).rejects.toThrow('sistema');
    await expect(detalhe({ comando: 'ls', pasta: join(casa, 'nada') })).rejects.toThrow('Não achei');
    const longo = `echo ${'x'.repeat(5000)}FIM`;
    expect(await detalhe({ comando: longo, pasta: site() })).toContain('FIM');
  });
});

describe('o comando como administrador', () => {
  const montarCom = (ligado: boolean, abrir: () => Promise<void> = async () => undefined, existe = true) => {
    let vezes = 0;
    const ajudante = { existe, aberto: false, abrir: async () => { vezes++; await abrir(); } } as unknown as Administrador;
    const f = ferramentasDeTerminal(terminal, new Lugares(casa, [join(casa, 'fechada')], false), { ligado: () => ligado, ajudante })[0]!;
    const rodar = (pedido: string, args: Record<string, unknown> = {}) => f.executar({ comando: 'echo oi', administrador: true, pasta: site(), ...args }, { deposito, agora: () => new Date(), sinal: corte.signal, origem: 'ia', pedido, conversa: 0 } as never);
    return { f, rodar, vezes: () => vezes };
  };

  it('desligado, recusa antes do cartão e não chama o Windows', async () => {
    const m = montarCom(false);
    await expect((async () => m.f.detalhe!({ comando: 'echo oi', administrador: true, pasta: site() }, deposito.ler().config))()).rejects.toThrow('Permissões');
    await expect(m.rodar('x')).rejects.toThrow('desligados');
    await expect(montarCom(true, undefined, false).rodar('x')).rejects.toThrow('só existe no Windows');
    expect(m.vezes()).toBe(0);
    expect(terminal.todos()).toHaveLength(0);
  });

  it.runIf(WINDOWS)('o cartão diz que é administrador, e recusar o aviso não faz ele voltar no mesmo pedido', async () => {
    const m = montarCom(true, async () => { throw new Error('A pessoa não aceitou'); });
    expect(await m.f.detalhe!({ comando: 'echo oi', administrador: true, pasta: site() }, deposito.ler().config)).toContain('COMO ADMINISTRADOR. O Windows vai perguntar');
    expect(await m.f.detalhe!({ comando: 'echo oi', pasta: site() }, deposito.ler().config)).not.toContain('ADMINISTRADOR');
    await expect(m.rodar('faz isso')).rejects.toThrow('não aceitou');
    await expect(m.rodar('faz isso')).rejects.toThrow('já recusou');
    expect(m.vezes()).toBe(1);
    await expect(m.rodar('tenta de novo')).rejects.toThrow('não aceitou');
    expect(m.vezes()).toBe(2);
    await expect(m.rodar('outro', { terminal: 'bash' })).rejects.toThrow('PowerShell ou no cmd');
    expect(terminal.todos()).toHaveLength(0);
  });

  it('vem desligado, e falando só dá para desligar', () => {
    expect(new Deposito().ler().config.administrador).toBe(false);
    expect(juntarConfig(deposito.ler().config, { administrador: 'sim' }).administrador).toBe(false);
    expect(() => soPermitido({ administrador: true })).toThrow();
    expect(() => soPermitido({ administrador: false })).not.toThrow();
  });
});

describe('a permissão do terminal', () => {
  const rodar = async (autonomo: string, aceita: boolean, extra: Record<string, unknown> = {}, comando = 'echo oi') => {
    deposito.mudar((d) => { d.config = juntarConfig(d.config, { autonomo, cerebro: 'ollama', ...extra }); });
    const saidas: DoServidor[] = [];
    let i = 0;
    const passos: Passo[] = [{ texto: '', chamadas: [{ id: 'c1', nome: 'rodar_comando', args: { comando } }] }, { texto: 'Pronto.', chamadas: [] }];
    const a: Assistente = new Assistente({
      deposito, registro, nomeProvedor: (id) => id, prazoConfirmacaoMs: 2000,
      emitir: (m) => { saidas.push(m); if (m.tipo === 'confirmacao') queueMicrotask(() => a.confirmar(m.pedido.id, aceita)); },
      provedor: async (id) => ({ id, listarModelos: async () => [], passo: async () => passos[i++] ?? { texto: 'Fim.', chamadas: [] } }),
    });
    await a.falar('t1', 'roda echo oi no terminal');
    return saidas.flatMap((s) => (s.tipo === 'confirmacao' ? [s.pedido] : []));
  };

  // Os dois comandos só escrevem na tela: se o freio falhar, nada se perde.
  it('com o Acesso total roda direto, e o freio ainda pergunta', async () => {
    const antes = terminal.todos().length;
    expect(await rodar('total', false)).toHaveLength(0);
    expect(terminal.todos()).toHaveLength(antes + 1);
    const cartoes = await rodar('total', false, {}, 'echo format-volume');
    expect(cartoes.map((x) => x.motivo)).toEqual([expect.stringContaining('disco inteiro')]);
    expect(terminal.todos()).toHaveLength(antes + 1);
  }, 30_000);

  it.each(['', 'sempre', 'tudo'])('pergunta sempre, com o comando inteiro (modo "%s")', async (modo) => {
    const cartoes = await rodar(modo, false);
    expect(cartoes).toHaveLength(1);
    expect(cartoes[0]!.detalhe).toContain('echo oi');
    expect(terminal.todos()).toHaveLength(0);
  });

  it('roda depois do sim, e nunca fica livre', async () => {
    const cartoes = await rodar('', true, { niveis: { rodar_comando: 'livre' } });
    expect(cartoes).toHaveLength(1);
    expect(terminal.todos()).toHaveLength(1);
  }, 30_000);
});

describe('a saída', () => {
  it('tira cores, barra de progresso, controle e chave', () => {
    expect(limparSaida('\u001b[31mvermelho\u001b[0m\r\n10%\r50%\r100%\r\nfim\u0007')).toBe('vermelho\n100%\nfim');
    expect(limparSaida('ghp_' + 'a'.repeat(36))).toBe('[chave]');
  });

  it('guarda o começo e o fim de uma saída enorme', () => {
    const s = new Saida();
    s.por('COMECO\n');
    for (let i = 0; i < 5000; i++) s.por(`linha ${i}\n`);
    s.por('FIM');
    expect(s.texto()).toMatch(/^COMECO[\s\S]*ficou de fora[\s\S]*FIM$/);
    expect(s.texto().length).toBeLessThan(11_000);
    const curta = new Saida();
    curta.por('a'); curta.por('b');
    expect(curta.texto()).toBe('ab');
  });

  it('o comando vai em um argumento só', () => {
    const { args } = montar(WINDOWS ? 'powershell' : 'sh', 'echo "a" & b | c');
    expect(args.filter((x) => x.includes('echo') || x.length > 60)).toHaveLength(1);
  });
});

describe('ferramentas de código', () => {
  beforeEach(() => {
    writeFileSync(join(site(), 'src', 'a.ts'), 'const um = 1;\nexport function somar() {}\n');
    writeFileSync(join(site(), 'src', 'b.css'), '.x { color: red }');
    writeFileSync(join(site(), 'package.json'), '{ "name": "SOMAR" }');
    writeFileSync(join(site(), '.env'), 'CHAVE=somar');
    writeFileSync(join(site(), 'Dockerfile'), 'FROM node\n');
    writeFileSync(join(site(), 'foto.dat'), Buffer.from([1, 0, 2, 0]));
    mkdirSync(join(site(), 'node_modules'));
    writeFileSync(join(site(), 'node_modules', 'x.ts'), 'somar');
  });

  it('conta o que mudou hoje, ontem e na semana, sem o que guarda senha', async () => {
    const antes = (nome: string, dias: number) => utimesSync(join(site(), nome), new Date(), new Date(Date.now() - dias * 86_400_000));
    const r = await fazer('arquivos_recentes', { pasta: site() });
    expect(r.texto).toContain('src/a.ts'); expect(r.texto).not.toMatch(/\.env|node_modules/);
    antes(join('src', 'a.ts'), 40);
    // Acabou de chegar aqui, mesmo com a data antiga.
    if (process.platform === 'win32') expect((await fazer('arquivos_recentes', { pasta: site(), periodo: 'semana' })).texto).toContain('src/a.ts');
    expect((await fazer('arquivos_recentes', { pasta: site(), periodo: 'ontem' })).texto).toMatch(/^Nenhum arquivo mudou ontem/);
    const [de, ate] = lerPeriodoDosArquivos('ontem', new Date(2026, 0, 1, 10)); expect([new Date(de).getDate(), new Date(ate).getDate()]).toEqual([31, 1]);
  });

  it('acha por padrão', async () => {
    const r = await fazer('achar_por_padrao', { padrao: '*.ts', pasta: site() });
    expect(r.texto).toBe(`Em ${site()}:\nsrc/a.ts`);
    expect((await fazer('achar_por_padrao', { padrao: 'src/**/*.{ts,css}', pasta: site() })).texto).toContain('src/b.css');
    expect((await fazer('achar_por_padrao', { padrao: '*', pasta: site() })).texto).not.toContain('.env');
    const casa1 = (p: string, x: string) => padraoParaRegex(p).test(x);
    expect(casa1('src/*.ts', 'src/a/b.ts')).toBe(false);
    expect(casa1('src/**/*.ts', 'src/a/b.ts')).toBe(true);
    expect(casa1('a.b', 'aXb')).toBe(false);
    expect(() => padraoParaRegex('*a'.repeat(20))).toThrow('demais');
  });

  it('procura o texto e diz a linha, sem abrir arquivo de senha', async () => {
    const r = await fazer('procurar_texto', { texto: 'somar', pasta: site() });
    expect(r.texto).toContain('src/a.ts:2: export function somar() {}');
    expect(r.texto).toContain('package.json:1:');
    expect(r.texto).not.toMatch(/\.env|node_modules/);
    expect(r.externo).toBe(true);
    expect((await fazer('procurar_texto', { texto: 'somar', pasta: site(), arquivos: '*.json' })).texto).not.toContain('a.ts');
    await expect(fazer('procurar_texto', { texto: 'x', pasta: join(casa, 'fechada') })).rejects.toThrow('sistema');
  });

  it('lê um pedaço com as linhas numeradas, e código sem extensão conhecida', async () => {
    writeFileSync(join(site(), 'longo.ts'), Array.from({ length: 500 }, (_, i) => `linha${i + 1}`).join('\n'));
    const r = await fazer('ler_arquivo', { caminho: join(site(), 'longo.ts'), linha: 100, quantas: 3 });
    expect(r.texto).toBe('100: linha100\n101: linha101\n102: linha102\n(continua na linha 103)');
    await expect(fazer('ler_arquivo', { caminho: join(site(), 'longo.ts'), linha: 900 })).rejects.toThrow('500 linhas');
    expect((await fazer('ler_arquivo', { caminho: join(site(), 'Dockerfile') })).texto).toContain('FROM node');
    await expect(fazer('ler_arquivo', { caminho: join(site(), 'foto.dat') })).rejects.toThrow('Esse tipo de arquivo, não');
    await expect(fazer('ler_arquivo', { caminho: join(site(), '.env') })).rejects.toThrow('senha');
  });
});
