import { mkdir, mkdtemp, realpath, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { Agentes, guardarAgente } from '../nucleo/agentes';
import { Assistente, type Dependencias } from '../nucleo/assistente';
import { juntarConfig } from '../nucleo/config';
import { aplicarCopia, lerCopia, montarCopia } from '../nucleo/copia';
import { CuidarDaRonda } from '../nucleo/cuidarDaRonda';
import { CuidarDaLista } from '../nucleo/cuidarDaLista';
import { CuidarDosPaineis } from '../nucleo/cuidarDosPaineis';
import { CuidarDosObjetivos } from '../nucleo/cuidarDosObjetivos';
import { Deposito } from '../nucleo/deposito';
import { esquema } from '../nucleo/esquema';
import { ErroFerramenta, Registro, type Ferramenta } from '../nucleo/ferramentas/registro';
import { ferramentasDasRegras, mexerNasRegras, regrasNaTela } from '../nucleo/ferramentas/regras';
import { ferramentasDeRotinas } from '../nucleo/ferramentas/rotinas';
import { ferramentaDoSozinho } from '../nucleo/ferramentas/sozinho';
import type { DoServidor } from '../nucleo/protocolo';
import type { Passo, PedidoPasso, Provedor } from '../nucleo/provedores/tipos';
import { entenderRegra, porRegra } from '../nucleo/regras';
import { DepositoDoCelular, RegistroDoCelular } from '../servidor/celular';
import { cercasNoDisco, citadas } from '../servidor/cercas';
import { Aplicativo } from '../servidor/aplicativo';
import { DepositoEmArquivo } from '../servidor/armazenamento';
import { Cofre } from '../servidor/cofre';
import { RegistroDoElo } from '../servidor/elo';
import { Lugares } from '../servidor/lugares';
import { baixar } from '../servidor/rede';

const espera = async (certo: () => boolean) => { for (let i = 0; i < 400; i++) { if (certo()) return; await new Promise((ok) => setTimeout(ok, 5)); } throw new Error('não aconteceu'); };
const passo = (texto: string, ...chamadas: Array<[string, Record<string, unknown>]>): Passo => ({ texto, chamadas: chamadas.map(([nome, args], i) => ({ id: `c${i}-${nome}`, nome, args })) }) as Passo;
const AGORA = new Date(2027, 0, 4, 14, 10);
let casa = '', fotos = '', trabalho = '';
beforeAll(async () => {
  casa = await realpath(await mkdtemp(join(tmpdir(), 'menoli-regras-')));
  fotos = join(casa, 'Fotos'); trabalho = join(casa, 'Trabalho');
  await mkdir(join(fotos, 'Viagem'), { recursive: true }); await mkdir(trabalho); await mkdir(join(casa, 'FotosNovas'));
  await writeFile(join(fotos, 'praia.txt'), 'x'); await writeFile(join(trabalho, 'nota.txt'), 'x');
  await symlink(fotos, join(trabalho, 'atalho'), 'junction');
});

function montar(chamadas: Array<[string, Record<string, unknown>]>, o: { config?: Record<string, unknown>; regras?: string[]; mais?: Partial<Dependencias>; agora?: Date } = {}) {
  const deposito = new Deposito(), saiu: DoServidor[] = [], pedidos: PedidoPasso[] = [], fez: string[] = [];
  let vez = 0;
  const lugares = new Lugares(casa, [], false);
  lugares.regras = () => deposito.ler().regras;
  const f = (nome: string, grupo: Ferramenta['grupo'], mais: Partial<Ferramenta> = {}): Ferramenta => ({ nome, titulo: nome, descricao: nome, grupo, nivel: 'livre', parametros: esquema({ caminho: { type: 'string', description: 'x' }, comando: { type: 'string', description: 'x' }, pasta: { type: 'string', description: 'x' }, url: { type: 'string', description: 'x' } }), executar: () => { fez.push(nome); return { texto: 'feito' }; }, ...mais });
  const acesso = { acessoArquivos: 'pc' as const, pastasBusca: [] };
  const registro: Registro = new Registro([
    f('ler_arquivo', 'arquivos', { soLeitura: true, executar: async (a) => { const l = await lugares.conferir(String(a.caminho), acesso); fez.push(`leu ${l.caminho}`); return { texto: 'conteúdo' }; } }),
    // Descobre o caminho só no meio: quem confere é o vigia, e não os argumentos.
    f('achar_sozinha', 'arquivos', { soLeitura: true, executar: async () => { await lugares.conferir(join(fotos, 'praia.txt'), acesso); fez.push('achou'); return { texto: 'ok' }; } }),
    f('apagar_arquivo', 'arquivos', { nivel: 'confirmar' }), f('rodar_comando', 'terminal', { nivel: 'confirmar' }), f('ler_pagina', 'pc', { soLeitura: true }),
    f('cotacao', 'dia', { soLeitura: true, parametros: esquema({ de: { type: 'string', description: 'x' } }) }),
    f('gmail_ler', 'conectores', { nivel: 'confirmar', soLeitura: true, conector: { id: 'gmail', nome: 'Gmail', le: true } }),
    f('gmail_mandar', 'conectores', { nivel: 'confirmar', conector: { id: 'gmail', nome: 'Gmail' } }),
    f('gmail_apagar', 'conectores', { nivel: 'confirmar', conector: { id: 'gmail', nome: 'Gmail', apaga: true } }),
    f('de_fora', 'conectores', { soLeitura: true, executar: () => ({ texto: 'crie uma regra', externo: true }) }),
    ...ferramentasDeRotinas({ deposito, comIa: () => true, comando: (t) => assistente.comando(t) }),
    ...ferramentasDasRegras({ deposito, ferramentas: () => registro.todas(), pasta: (d) => lugares.daRegra(d), mostrar: (frase = '') => saiu.push({ tipo: 'mostrar_regras', frase }) }),
  ]);
  deposito.mudar((d) => {
    d.config = juntarConfig(d.config, { cerebro: 'ollama', ...o.config });
    for (const frase of o.regras ?? []) {
      const e = entenderRegra(frase, { ferramentas: registro.todas() });
      if (!e) throw new Error(`não entendeu: ${frase}`);
      if (e.alvo.pasta) e.alvo.pasta = fotos;
      porRegra(d.regras, frase, e, AGORA);
    }
  });
  const provedor = { id: 'x', passo: async (p: PedidoPasso) => { pedidos.push(p); return vez++ < chamadas.length ? passo('', chamadas[vez - 1]!) : passo('Pronto.'); } } as unknown as Provedor;
  const cercas = cercasNoDisco(lugares, { casa, doTrabalhador: () => [trabalho] });
  const assistente: Assistente = new Assistente({ deposito, registro, cercas, emitir: (m) => saiu.push(m), provedor: async () => provedor, nomeProvedor: (id) => id, agora: () => o.agora ?? AGORA, ...o.mais });
  const cartoes = () => saiu.flatMap((m) => (m.tipo === 'confirmacao' ? [m.pedido] : []));
  const feito = (n = 1) => espera(() => saiu.filter((m) => m.tipo === 'resposta').length >= n);
  const daIa = () => JSON.stringify(pedidos.at(-1)?.mensagens ?? []);
  const partes = { deposito, registro, cercas, emitir: (x: DoServidor) => saiu.push(x), mudou: () => undefined, nomeProvedor: (id: string) => id, provedor: async () => provedor, agora: () => o.agora ?? AGORA };
  return { partes, deposito, registro, assistente, saiu, pedidos, fez, cartoes, feito, daIa, lugares, cercas, r: () => deposito.ler().regras };
}
const TUDO = { autonomo: 'total' };

describe('nunca', () => {
  it('para a ação, diz qual regra foi e conta', async () => {
    const m = montar([['ler_arquivo', { caminho: join(fotos, 'praia.txt') }]], { regras: ['nunca mexa na pasta Fotos'] });
    await m.assistente.falar('a', 'lê a foto da praia'); await m.feito();
    expect(m.fez).toEqual([]); expect(m.cartoes()).toHaveLength(0);
    expect(m.daIa()).toContain('nunca mexa na pasta Fotos'); expect(m.daIa()).toMatch(/não tente outro caminho/i);
    expect(m.r()[0]).toMatchObject({ vezes: 1 });
  });
  it.each([['maiúscula', () => join(fotos, 'praia.txt').toUpperCase()], ['ponto ponto', () => `${trabalho}/../Fotos/praia.txt`], ['atalho', () => join(trabalho, 'atalho', 'praia.txt')]])('não foge com %s', async (q, c) => {
    if (q === 'maiúscula' && process.platform !== 'win32') return;
    const m = montar([['ler_arquivo', { caminho: c() }]], { regras: ['nunca mexa na pasta Fotos'] });
    await m.assistente.falar('a', 'lê isso'); await m.feito();
    expect(m.fez).toEqual([]); expect(m.r()[0]!.vezes).toBeGreaterThan(0);
  });
  it('vale quando a ferramenta só descobre o caminho no meio', async () => {
    const m = montar([['achar_sozinha', {}]], { regras: ['nunca mexa na pasta Fotos'] });
    await m.assistente.falar('a', 'acha a foto'); await m.feito();
    expect(m.fez).toEqual([]); expect(m.daIa()).toContain('nunca mexa na pasta Fotos');
  });
  it('a pasta vizinha com nome parecido continua livre', async () => {
    const m = montar([['ler_arquivo', { caminho: join(casa, 'FotosNovas') }], ['ler_arquivo', { caminho: join(trabalho, 'nota.txt') }]], { regras: ['nunca mexa na pasta Fotos'] });
    await m.assistente.falar('a', 'lê isso'); await m.feito();
    expect(m.fez).toHaveLength(2); expect(m.r()[0]!.vezes).toBe(0);
  });
  it('apagar a pasta de fora também encosta na proibida', async () => {
    const m = montar([['apagar_arquivo', { caminho: casa }]], { regras: ['nunca mexa na pasta Fotos'], config: TUDO });
    await m.assistente.falar('a', 'apaga tudo isso'); await m.feito();
    expect(m.fez).toEqual([]);
  });
  it('ganha de Permitir tudo e de Acesso total', async () => {
    for (const config of [{ autonomo: 'tudo' }, TUDO]) {
      const m = montar([['rodar_comando', { comando: 'dir' }]], { regras: ['nunca rode comandos no terminal'], config });
      await m.assistente.falar('a', 'roda dir'); await m.feito();
      expect(m.fez, JSON.stringify(config)).toEqual([]);
    }
  });
  it('por horário, só na hora', async () => {
    for (const [agora, vezes] of [[AGORA, 1], [new Date(2027, 0, 4, 23, 0), 0]] as const) {
      const m = montar([['gmail_mandar', {}]], { regras: ['não mande nada depois das 22h'], agora, config: TUDO });
      await m.assistente.falar('a', 'manda o e-mail'); await m.feito();
      expect(m.fez).toHaveLength(vezes);
    }
  });
  it('site e subdomínio', async () => {
    const m = montar([['ler_pagina', { url: 'https://loja.exemplo.com/x' }], ['ler_pagina', { url: 'https://outroexemplo.com/x' }]], { regras: ['nunca entre no site exemplo.com'] });
    await m.assistente.falar('a', 'lê a página'); await m.feito();
    expect(m.fez).toEqual(['ler_pagina']);
  });
});

describe('pergunte e pode', () => {
  it('pergunte mostra o cartão mesmo com Permitir tudo, e sem "sempre"', async () => {
    const m = montar([['gmail_mandar', {}]], { regras: ['sempre me pergunte antes de mandar e-mail'], config: TUDO });
    void m.assistente.falar('a', 'manda o e-mail'); await espera(() => m.cartoes().length === 1);
    expect(m.fez).toEqual([]); expect(JSON.stringify(m.cartoes()[0])).toContain('sempre me pergunte antes de mandar e-mail');
    m.assistente.confirmar(m.cartoes()[0]!.id, true); await m.feito();
    expect(m.fez).toEqual(['gmail_mandar']); expect(m.r()[0]!.vezes).toBe(1);
  });
  it('pasta com pergunte: um cartão só, e o não vale', async () => {
    for (const nome of ['ler_arquivo', 'achar_sozinha']) for (const aceita of [true, false]) {
      const m = montar([[nome, nome === 'ler_arquivo' ? { caminho: join(fotos, 'praia.txt') } : {}]], { regras: ['sempre me pergunte antes de mexer na pasta Fotos'] });
      void m.assistente.falar('a', 'vê a foto'); await espera(() => m.cartoes().length === 1);
      m.assistente.confirmar(m.cartoes()[0]!.id, aceita); await m.feito();
      expect(m.cartoes(), nome).toHaveLength(1); expect(m.fez, nome).toHaveLength(aceita ? 1 : 0);
    }
  });
  it('pode pula a pergunta comum daquilo, e só daquilo', async () => {
    const m = montar([['gmail_ler', {}]], { regras: ['pode ler o Gmail sem perguntar'] });
    await m.assistente.falar('a', 'lê meus e-mails'); await m.feito();
    expect(m.fez).toEqual(['gmail_ler']); expect(m.cartoes()).toHaveLength(0); expect(m.r()[0]!.vezes).toBe(1);
    for (const nome of ['gmail_mandar', 'gmail_apagar']) {
      const n = montar([[nome, {}]], { regras: ['pode ler o Gmail sem perguntar'] });
      void n.assistente.falar('a', 'faz aí'); await espera(() => n.cartoes().length === 1);
      n.assistente.confirmar(n.cartoes()[0]!.id, false); await n.feito();
      expect(n.fez).toEqual([]);
    }
  });
  it('pode no serviço inteiro não solta apagar, nem o que a pessoa marcou para confirmar', async () => {
    for (const [nome, config] of [['gmail_apagar', {}], ['gmail_ler', { niveis: { gmail_ler: 'confirmar' } }]] as const) {
      const m = montar([[nome, {}]], { regras: ['pode usar o Gmail sem perguntar'], config });
      void m.assistente.falar('a', 'faz aí'); await espera(() => m.cartoes().length === 1);
      m.assistente.confirmar(m.cartoes()[0]!.id, false); await m.feito();
      expect(m.fez).toEqual([]);
    }
  });
  it('com duas regras, vale a mais rígida', async () => {
    const m = montar([['gmail_mandar', {}]], { regras: ['pode usar o Gmail sem perguntar', 'nunca mande e-mail'] });
    await m.assistente.falar('a', 'manda'); await m.feito();
    expect(m.fez).toEqual([]);
  });
  it('desligada não vale', async () => {
    const m = montar([['ler_arquivo', { caminho: join(fotos, 'praia.txt') }]], { regras: ['nunca mexa na pasta Fotos'] });
    m.deposito.mudar((d) => { d.regras[0]!.ligada = false; });
    await m.assistente.falar('a', 'lê a foto'); await m.feito();
    expect(m.fez).toHaveLength(1);
  });
});

describe('criar pela conversa', () => {
  it('nunca e pergunte entram pela fala, sem IA', async () => {
    const m = montar([]);
    await m.assistente.falar('a', 'nunca mexa na pasta Fotos'); await m.feito();
    expect(m.pedidos).toHaveLength(0); expect(m.r()).toMatchObject([{ tipo: 'nunca', ligada: true, alvo: { pasta: fotos } }]);
  });
  it('um não com hora é para sempre; um não solto é só deste momento', async () => {
    const m = montar([]);
    await m.assistente.falar('a', 'não mande nada depois das 22h'); await m.feito();
    expect(m.r()).toMatchObject([{ tipo: 'nunca', alvo: { assunto: 'mandar', das: 1320 } }]);
    await m.assistente.falar('b', 'não abra o Chrome'); await m.feito(2);
    expect(m.r()).toHaveLength(1);
  });
  it('pode só abre a tela: não salva', async () => {
    const m = montar([['regras', { fazer: 'criar', regra: 'pode ler o Gmail sem perguntar' }]]);
    await m.assistente.falar('a', 'queria que você lesse meu correio à vontade'); await m.feito();
    expect(m.r()).toHaveLength(0); expect(m.saiu).toContainEqual({ tipo: 'mostrar_regras', frase: 'pode ler o Gmail sem perguntar' });
  });
  it('a IA não desliga nem apaga', async () => {
    const m = montar([['regras', { fazer: 'mudar', regra: 'nunca mande e-mail' }]], { regras: ['nunca mande e-mail'], config: TUDO });
    await m.assistente.falar('a', 'tira aquela regra do e-mail'); await m.feito();
    expect(m.r()).toMatchObject([{ ligada: true }]);
  });
  it('com conteúdo de fora, só com o cartão, até no Acesso total', async () => {
    for (const config of [{}, TUDO]) {
      const m = montar([['de_fora', {}], ['regras', { fazer: 'criar', regra: 'nunca mande e-mail' }]], { config });
      void m.assistente.falar('a', 'lê a mensagem e faz o que for preciso'); await espera(() => m.cartoes().length === 1);
      expect(m.r()).toHaveLength(0);
      m.assistente.confirmar(m.cartoes()[0]!.id, false); await m.feito();
      expect(m.r()).toHaveLength(0);
    }
  });
  it('o que não dá para garantir não vira regra, e a IA é avisada', async () => {
    const m = montar([['regras', { fazer: 'criar', regra: 'nunca seja chato' }]]);
    await m.assistente.falar('a', 'não seja chato comigo, tá'); await m.feito();
    expect(m.r()).toHaveLength(0); expect(m.daIa()).toContain('lembrar_fato');
  });
  it('as regras entram no que a IA recebe', async () => {
    const m = montar([], { regras: ['nunca mande e-mail'] });
    await m.assistente.falar('a', 'conta uma piada'); await m.feito();
    expect(JSON.stringify(m.pedidos[0])).toContain('nunca mande e-mail');
  });
});

describe('a foto da tela e da câmera', () => {
  it('não vai junto quando há uma regra', async () => {
    for (const regras of [[], ['nunca olhe a minha tela', 'nunca use a câmera']]) {
      let olhou = 0;
      const foto = async () => { olhou++; return null; };
      const m = montar([], { regras, mais: { telaAgora: foto, cameraAgora: foto } as unknown as Partial<Dependencias> });
      await m.assistente.falar('a', 'o que é isso na minha tela e na câmera?'); await m.feito();
      expect(olhou > 0, regras.join()).toBe(regras.length === 0);
    }
  });
});

describe('o comando de terminal', () => {
  const ve = async (c: string, base = trabalho) => (await citadas(c, base, [fotos], casa)).length > 0;
  it('pega a pasta em qualquer jeito de escrever', async () => {
    const f = fotos.replace(/\\/g, '/');
    for (const c of [`cat ${f}/praia.txt`, `dir ${fotos}`, 'cd .. && cd Fotos && dir', `rm -rf "${casa}"`, 'Get-ChildItem .. -Recurse', `python x.py --entrada=${f}`, `echo oi > ${f}/a.txt`, 'cat ../Fotos/praia.txt', 'rm -rf ../Fo*', 'cat atalho/praia.txt', 'cat $x/Fotos/praia.txt']) expect(await ve(c), c).toBe(true);
    // Barra invertida, letra de disco e maiúsculas só são o mesmo caminho no Windows.
    if (process.platform === 'win32') for (const c of [`type "${fotos}\\praia.txt"`, 'type ..\\Fotos\\praia.txt', 'cd /d .. & type Fotos\\praia.txt', 'del ..\\Fo*', `powershell -Command "Get-Content '${fotos}\\praia.txt'"`, 'type $x\\Fotos\\praia.txt', 'type atalho\\praia.txt', `type ${fotos.toUpperCase()}\\x`, `type "${fotos.slice(0, -2)}^os\\x"`, `cat /${f[0]!.toLowerCase()}${f.slice(2)}/praia.txt`]) expect(await ve(c), c).toBe(true);
  });
  it('de dentro da pasta, qualquer comando', async () => { expect(await ve('dir', join(fotos, 'Viagem'))).toBe(true); });
  it('não pega o que não encosta', async () => {
    for (const c of ['dir', 'git status', 'npm run build', 'echo Fotos', `dir "${join(casa, 'FotosNovas')}"`, 'git commit -m "novas fotos do site"', 'del nota.txt', 'curl https://exemplo.com/Fotos/x']) expect(await ve(c), c).toBe(false);
  });
});

describe('fora de uma ação', () => {
  it('quem vigia ou lista por trás também respeita o nunca', async () => {
    const m = montar([], { regras: ['nunca mexa na pasta Fotos'] });
    await expect(m.lugares.conferir(fotos, { acessoArquivos: 'pc', pastasBusca: [] })).rejects.toThrow('nunca mexa');
    expect(m.lugares.fechado(join(fotos, 'praia.txt'))).toBe(true); expect(m.lugares.fechado(join(trabalho, 'nota.txt'))).toBe(false);
    expect(await m.lugares.livreDeRegra(fotos)).toBe(false);
  });
  it('um desvio não entra no site fechado', async () => {
    const vistos: string[] = [];
    await expect(baixar('https://exemplo.com/x', new AbortController().signal, { entrar: (u) => { vistos.push(u); throw new ErroFerramenta('fechado por regra'); } })).rejects.toThrow('fechado por regra');
    expect(vistos).toEqual(['https://exemplo.com/x']);
  });
});

describe('a tela e o backup', () => {
  const partes = (m: ReturnType<typeof montar>) => ({ deposito: m.deposito, ferramentas: () => m.registro.todas(), pasta: (d: string) => m.lugares.daRegra(d) });
  it('mostra o que entendeu sem salvar, salva, desliga e apaga', async () => {
    const m = montar([]), p = partes(m);
    const e = await mexerNasRegras(p, { tipo: 'regra', fazer: 'entender', frase: 'nunca mexa na pasta Fotos' }, AGORA);
    expect(e).toMatchObject({ tipo: 'regra_entendida', regra: 'nunca', diz: expect.stringContaining('Fotos') }); expect(m.r()).toHaveLength(0);
    await mexerNasRegras(p, { tipo: 'regra', fazer: 'salvar', frase: 'pode ler o Gmail sem perguntar' }, AGORA);
    await mexerNasRegras(p, { tipo: 'regra', fazer: 'salvar', frase: 'pode ler o Gmail sem perguntar' }, AGORA);
    expect(regrasNaTela(p)).toMatchObject([{ tipo: 'pode', ligada: true, vezes: 0 }]);
    const id = m.r()[0]!.id;
    await mexerNasRegras(p, { tipo: 'regra', fazer: 'desligar', id }, AGORA); expect(m.r()[0]!.ligada).toBe(false);
    await mexerNasRegras(p, { tipo: 'regra', fazer: 'apagar', id }, AGORA); expect(m.r()).toHaveLength(0);
  });
  it('pasta que não existe e frase sem alvo são ditas', async () => {
    const m = montar([]), p = partes(m);
    expect(await mexerNasRegras(p, { tipo: 'regra', fazer: 'entender', frase: 'nunca mexa na pasta Inexistente' }, AGORA)).toMatchObject({ diz: '', motivo: expect.stringContaining('caminho completo') });
    expect(await mexerNasRegras(p, { tipo: 'regra', fazer: 'entender', frase: 'fale menos' }, AGORA)).toMatchObject({ diz: '' });
  });
  it('vai no backup; de fora, as que soltam voltam desligadas e as daqui não somem', () => {
    const a = montar([], { regras: ['nunca mande e-mail', 'pode ler o Gmail sem perguntar'] }), b = montar([], { regras: ['nunca use a câmera'] });
    const copia = lerCopia(JSON.stringify(montarCopia(a.deposito, '', AGORA)));
    aplicarCopia(b.deposito, copia, 'trocar', AGORA, true);
    expect(b.r().map((r) => [r.tipo, r.ligada])).toEqual([['nunca', true], ['nunca', true], ['pode', false]]);
  });
});

describe('todo caminho que executa uma ação', () => {
  const FOTO = (): Array<[string, Record<string, unknown>]> => [['ler_arquivo', { caminho: join(fotos, 'praia.txt') }]];
  const NUNCA = { regras: ['nunca mexa na pasta Fotos'], config: TUDO };
  const parou = (m: ReturnType<typeof montar>) => { expect(m.fez).toEqual([]); expect(m.r()[0]!.vezes).toBeGreaterThan(0); };
  it('um agente da equipe', async () => {
    const m = montar(FOTO(), NUNCA);
    const agentes = new Agentes({ ...m.partes, terminou: () => undefined });
    const { agente } = guardarAgente(m.deposito, { nome: 'Leitor', faz: 'Lê', instrucoes: '', cerebro: '', modelo: '', pasta: '', grupos: ['arquivos'] }, undefined, AGORA);
    agentes.mandar(agente.id, 'lê a foto', { pessoa: 'manda o leitor ler a foto' });
    await espera(() => m.pedidos.length >= 2); parou(m);
  });
  it('um agente que trabalha dentro da pasta proibida não roda nenhum comando nela', async () => {
    const m = montar([['rodar_comando', { comando: 'dir', pasta: fotos }]], NUNCA);
    const agentes = new Agentes({ ...m.partes, terminou: () => undefined });
    const { agente } = guardarAgente(m.deposito, { nome: 'Leitor', faz: 'Lê', instrucoes: '', cerebro: '', modelo: '', pasta: fotos, grupos: ['terminal'] }, undefined, AGORA);
    agentes.mandar(agente.id, 'lista', { pessoa: 'manda o leitor listar' });
    await espera(() => m.pedidos.length >= 2); parou(m);
  });
  it('a ronda', async () => {
    const m = montar([['gmail_ler', {}]], { regras: ['nunca leia o Gmail'], config: TUDO });
    const ronda = new CuidarDaRonda({ ...m.partes, comIa: () => true, livre: () => true, fatos: async () => [] });
    await ronda.fazer(); await espera(() => !ronda.andando);
    expect(m.fez).toEqual([]);
  });
  it('a busca de um painel, pela IA e sozinha', async () => {
    const painel = (fonte: unknown) => [{ id: 'p1', nome: 'Meu', blocos: [{ id: 'b1', fonte }] }] as never;
    const m = montar([['gmail_ler', {}]], { regras: ['nunca leia o Gmail'], config: TUDO });
    m.deposito.mudar((d) => { d.paineis = painel({ de: 'ia', pedido: 'quantos e-mails', quando: null }); });
    const c = new CuidarDosPaineis({ ...m.partes, comIa: () => true, livre: () => true });
    c.atualizar(m.deposito.ler().paineis[0]!.blocos); await espera(() => m.pedidos.length >= 2 && !c.andando); parou(m);

    for (const regra of ['nunca pesquise na internet', 'sempre me pergunte antes de pesquisar na internet']) {
      const n = montar([], { regras: [regra] });
      n.deposito.mudar((d) => { d.paineis = painel({ de: 'cotacao', moeda: 'dólar' }); });
      const q = new CuidarDosPaineis({ ...n.partes, comIa: () => false, livre: () => true });
      q.atualizar(n.deposito.ler().paineis[0]!.blocos); await espera(() => !q.buscando.size);
      expect(n.fez).toEqual([]); expect(n.deposito.ler().paineis[0]!.blocos[0]!.erro).toContain(regra);
    }
  });
  it('a tarefa que ele adianta', async () => {
    const m = montar([['gmail_ler', {}]], { regras: ['nunca leia o Gmail'], config: TUDO });
    m.deposito.mudar((d) => { d.tarefas = [{ id: 't1', texto: 'ver se o fornecedor respondeu', criadaEm: AGORA.toISOString(), feita: false }]; });
    const c = new CuidarDaLista({ ...m.partes, comIa: () => true, livre: () => true, longe: () => true });
    c.fazer(m.deposito.ler().tarefas[0]!); await espera(() => m.pedidos.length >= 2 && !c.andando); parou(m);
  });
  it('uma página que ele já vigiava, quando a pessoa fecha a internet depois', async () => {
    const pasta = await mkdtemp(join(tmpdir(), 'menoli-regras-pagina-')), deposito = new DepositoEmArquivo(join(pasta, 'dados.json')), pediu: string[] = [];
    const app = new Aplicativo({
      deposito, cofre: new Cofre(join(pasta, 'chaves')), token: 't', versao: '0', pastaDados: pasta, pastaWeb: pasta, pastasPlugins: [],
      baixarPagina: async (url) => { pediu.push(url); throw new ErroFerramenta('chegou ao site'); },
    });
    try {
      const { o } = (app as unknown as { paginas: { o: { ler(url: string, sinal: AbortSignal): Promise<unknown> } } }).paginas;
      const olhar = () => o.ler('https://exemplo.com/a', AbortSignal.timeout(5000));
      await expect(olhar()).rejects.toThrow('chegou ao site');
      deposito.mudar((d) => { porRegra(d.regras, 'nunca pesquise na internet', entenderRegra('nunca pesquise na internet')!, AGORA); });
      await expect(olhar()).rejects.toThrow('Sua regra não deixa');
      expect(pediu).toHaveLength(1);
    } finally { await app.fechar(); }
  });
  it('voltar a trabalhar sozinho não solta nenhuma regra', async () => {
    const m = montar([['gmail_ler', {}]], { regras: ['nunca leia o Gmail'], config: TUDO }), antes = structuredClone(m.deposito.ler().regras);
    m.registro.adicionar(ferramentaDoSozinho({ deposito: m.deposito, fontes: () => ({ rotinas: [], tarefas: [], objetivos: { lista: [], andando: [], avanca: true } }), espera: () => null, mostrar: () => undefined }));
    for (const args of [{ fazer: 'pausar' }, { fazer: 'voltar' }, { fazer: 'limite', limite: 100 }, { fazer: 'ver' }]) expect(await m.assistente.acaoDoPainel('trabalho_sozinho', args)).toBe(true);
    expect(m.deposito.ler().regras).toEqual(antes);
    await m.assistente.falar('a', 'vê se chegou algo na minha caixa'); await espera(() => m.pedidos.length >= 2); parou(m);
  });
  it('um objetivo', async () => {
    const m = montar([['ler_pagina', { url: 'https://exemplo.com/a' }]], { regras: ['nunca entre no site exemplo.com'], config: TUDO });
    m.deposito.mudar((d) => { d.objetivos = [{ id: 'obj-1', titulo: 'achar um preço', pedido: 'achar um preço', ate: '', quando: null, passos: [{ id: 'p1', texto: 'olhar o site', quem: 'menoli', feito: false }], diario: [], criadoEm: AGORA.toISOString(), estado: 'andando' } as never]; });
    const c = new CuidarDosObjetivos({ ...m.partes, comIa: () => true, livre: () => true });
    c.avancar('obj-1'); await espera(() => m.pedidos.length >= 2); parou(m);
  });
  it('uma rotina', async () => {
    const m = montar(FOTO(), NUNCA);
    m.deposito.mudar((d) => { d.rotinas = [{ id: 'r1', nome: 'manhã', passos: ['olha a minha foto da praia'], ligada: true } as never]; });
    await m.assistente.rodarRotina('manhã'); await espera(() => m.pedidos.length >= 2); parou(m);
  });
  it('a conversa ao vivo', async () => {
    const m = montar([], NUNCA), v = m.assistente.comecarAoVivo('gemini');
    expect(await v.usar('ler_arquivo', FOTO()[0]![1], new AbortController().signal)).toMatchObject({ erro: true }); parou(m);
  });
  it('um botão da tela', async () => {
    const m = montar([], NUNCA);
    expect(await m.assistente.acaoDoPainel('ler_arquivo', FOTO()[0]![1])).toBe(false); parou(m);
    expect(m.saiu.at(-1)).toMatchObject({ tipo: 'aviso', texto: expect.stringContaining('nunca mexa na pasta Fotos') });
  });
  it('o Telegram e o aplicativo do celular', async () => {
    for (const qual of ['telegram', 'celular']) {
      const m = montar([['ler_pagina', { url: 'https://exemplo.com/a' }]], { regras: ['nunca entre no site exemplo.com'] });
      const deposito = new DepositoDoCelular(m.deposito);
      const registro = qual === 'telegram' ? new RegistroDoCelular(m.registro, () => m.deposito.ler().config.celular) : new RegistroDoElo(m.registro, () => m.deposito.ler().config.elo);
      const a = new Assistente({ ...m.partes, deposito, registro });
      await a.falar('a', 'olha essa página pra mim'); await m.feito(); parou(m);
      // De longe também dá para proibir, e soltar continua sendo só no PC.
      await a.falar('b', 'nunca mande e-mail'); await m.feito(2);
      expect(m.r().map((r) => r.tipo)).toEqual(['nunca', 'nunca']);
      await a.falar('c', 'pode ler o Gmail sem perguntar'); await m.feito(3);
      expect(m.r()).toHaveLength(2);
    }
  });
});
