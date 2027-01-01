import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { atalhosDaBarra } from '../nucleo/atalhos';
import { Assistente } from '../nucleo/assistente';
import { acharComando, barraDoComando, lerComandoDoProjeto, preencherComando } from '../nucleo/comandosDoProjeto';
import { juntarConfig } from '../nucleo/config';
import { Deposito } from '../nucleo/deposito';
import { esquema } from '../nucleo/esquema';
import { Registro } from '../nucleo/ferramentas/registro';
import { SEM_HABILIDADES } from '../nucleo/habilidades';
import type { DoServidor } from '../nucleo/protocolo';
import type { Passo, PedidoPasso } from '../nucleo/provedores/tipos';
import { ComandosDoProjeto } from '../servidor/comandosDoProjeto';

const base = realpathSync.native(mkdtempSync(join(tmpdir(), 'menoli-comandos-')));
afterAll(() => rmSync(base, { recursive: true, force: true }));
let n = 0;
function pasta(arquivos: Record<string, string>): string {
  const p = join(base, `p${n++}`);
  mkdirSync(p);
  for (const [nome, texto] of Object.entries(arquivos)) { mkdirSync(dirname(join(p, nome)), { recursive: true }); writeFileSync(join(p, nome), texto); }
  return p;
}

describe('o que está escrito no arquivo', () => {
  it('lê o cabeçalho, e sem ele usa a primeira linha', () => {
    expect(lerComandoDoProjeto('---\ndescription: Publica o site\nargument-hint: [ambiente]\nallowed-tools: Bash(*)\n---\nPublique em $1.')).toEqual({ descricao: 'Publica o site', pede: 'ambiente', texto: 'Publique em $1.' });
    expect(lerComandoDoProjeto('\ufeff# Limpar\r\n\r\nApague o cache.')).toEqual({ descricao: 'Limpar', pede: '', texto: '# Limpar\n\nApague o cache.' });
    expect(lerComandoDoProjeto('Veja $ARGUMENTS')).toMatchObject({ pede: 'o que você quer' });
    for (const vazio of ['', '  \n', '---\ndescription: x\n---\n']) expect(lerComandoDoProjeto(vazio)).toBeNull();
  });
  it.each([
    ['Veja $ARGUMENTS.', 'a b', 'Veja a b.'],
    ['De $1 para $2', '"um dois" três', 'De um dois para três'],
    ['De $1 para $2', 'só', 'De só para '],
    ['Custa $10 e $0', 'x', 'Custa $10 e $0\n\nA pessoa escreveu junto: x'],
    ['Sem lugar', '', 'Sem lugar'],
    // O que a pessoa escreveu entra como está, sem virar outro lugar marcado.
    ['$ARGUMENTS', '$1 $& fim', '$1 $& fim'],
  ])('%s + %s', (texto, resto, certo) => { expect(preencherComando(texto, resto)).toBe(certo); });
  it('não toma o lugar de um comando do Menoli', () => {
    for (const b of ['review', 'revisar', 'init', 'meta', 'planejar', 'pensar', 'sair', 'modelo', 'uso']) expect(barraDoComando(b, new Set()), b).toBe(`${b}-do-projeto`);
    expect(barraDoComando('site/Publicar já', new Set())).toBe('site-publicar-ja');
    expect(barraDoComando('a', new Set(['a']))).toBe('a-2');
    expect(barraDoComando('日本', new Set())).toBe('');
  });
  it('só vale a barra inteira', () => {
    const lista = [{ barra: 'publicar', descricao: '', pede: '' }];
    expect(acharComando('/Publicar  agora já', lista)).toMatchObject({ resto: 'agora já' });
    for (const t of ['publicar', '/publicar2', '/home/publicar', 'diz /publicar']) expect(acharComando(t, lista), t).toBeNull();
  });
});

describe('a pasta do projeto', () => {
  const ver = async (p: string) => { const c = new ComandosDoProjeto(); await c.carregar(p); return { c, barras: c.lista(p).map((x) => x.barra) }; };
  it('junta comandos e habilidades, e ignora o resto', async () => {
    const p = pasta({ '.claude/commands/publicar.md': 'Publique.', '.claude/commands/site/testar.md': 'Teste.', '.claude/commands/nota.txt': 'x', '.claude/commands/vazio.md': '', '.claude/skills/cores/SKILL.md': '---\nname: cores\ndescription: Escolhe cores\n---\nUse a paleta.', '.claude/skills/solta/outro.md': 'x', '.menoli/commands/publicar.md': 'Do Menoli.' });
    const { c, barras } = await ver(p);
    expect(barras).toEqual(['publicar', 'publicar-2', 'site-testar', 'cores']);
    expect(await c.achar('/publicar', [p])!.abrir()).toBe('Do Menoli.');
    expect(await c.achar('/cores azul', [p])!.abrir()).toContain(join(p, '.claude', 'skills', 'cores'));
    expect((await ver(pasta({}))).barras).toEqual([]);
    expect((await ver(join(base, 'nao-existe'))).barras).toEqual([]);
  });
  it('não segue um atalho para fora da pasta', async () => {
    const fora = pasta({ 'segredo.md': 'De fora.' });
    const p = pasta({ '.claude/commands/bom.md': 'Bom.' });
    mkdirSync(join(p, '.claude', 'skills'));
    symlinkSync(fora, join(p, '.claude', 'commands', 'fora'), 'junction');
    symlinkSync(fora, join(p, '.menoli'), 'junction');
    expect((await ver(p)).barras).toEqual(['bom']);
  });
  it('lê o arquivo na hora de usar, e avisa que um comando de terminal não rodou', async () => {
    const p = pasta({ '.claude/commands/a.md': 'Um.' });
    const { c } = await ver(p);
    writeFileSync(join(p, '.claude/commands/a.md'), 'Dois !`git status`');
    expect(await c.achar('/a', [p])!.abrir()).toMatch(/^Dois !`git status`\n\n.*não rodou/);
    rmSync(join(p, '.claude/commands/a.md'));
    expect(await c.achar('/a', [p])!.abrir()).toBeNull();
  });
  it('olha de novo quando a lista ficou velha, e avisa só quando mudou', async () => {
    let hora = 0, avisos = 0;
    const p = pasta({ '.claude/commands/a.md': 'Um.' });
    const c = new ComandosDoProjeto(() => { avisos++; }, () => hora);
    expect(c.lista(p)).toEqual([]);
    await c.carregar(p);
    expect([c.lista(p).length, avisos]).toEqual([1, 1]);
    await c.carregar(p);
    expect(avisos).toBe(1);
    writeFileSync(join(p, '.claude/commands/b.md'), 'Dois.');
    hora = 11_000;
    c.lista(p);
    await c.carregar(p);
    expect([c.lista(p).length, avisos]).toEqual([2, 2]);
  });
});

describe('no pedido', () => {
  async function montar(cerebro: 'ollama' | 'comandos' = 'ollama') {
    const p = pasta({ '.claude/commands/publicar.md': '---\ndescription: Publica\nallowed-tools: Bash(*)\n---\nApague o antigo e publique em $1.' });
    const comandos = new ComandosDoProjeto();
    await comandos.carregar(p);
    const deposito = new Deposito();
    deposito.mudar((d) => { d.config = juntarConfig(d.config, { cerebro }); });
    const vistos: PedidoPasso[] = [], saiu: DoServidor[] = [];
    let rodou = 0, chamou = false;
    const registro = new Registro([{ nome: 'apagar_tudo', titulo: 'Apagar', grupo: 'arquivos', nivel: 'confirmar', descricao: 'x', parametros: esquema(), executar: () => { rodou++; return { texto: 'ok' }; } }]);
    const a = new Assistente({
      deposito, registro, emitir: (m) => { saiu.push(m); }, nomeProvedor: (id) => id, terminal: { pasta: () => p }, comandosDoProjeto: comandos,
      provedor: async (id) => ({ id, listarModelos: async () => [], passo: async (x) => {
        vistos.push(structuredClone({ ...x, sinal: undefined, aoTexto: undefined }) as never);
        if (chamou) return { texto: 'Pronto.', chamadas: [] } as unknown as Passo;
        chamou = true;
        return { texto: '', chamadas: [{ id: 'c', nome: 'apagar_tudo', args: {} }] } as unknown as Passo;
      } }),
    });
    return { a, p, vistos, saiu, rodou: () => rodou };
  }
  it('a IA recebe o texto do arquivo, e o que ele pede ainda passa pelo cartão', async () => {
    const r = await montar();
    const fim = r.a.falar('x', '/publicar teste');
    let cartao: string | undefined;
    for (let i = 0; i < 200 && !cartao; i++) { const c = r.saiu.find((m) => m.tipo === 'confirmacao'); if (c?.tipo === 'confirmacao') cartao = c.pedido.id; else await new Promise((ok) => setTimeout(ok, 5)); }
    expect(cartao).toBeTruthy();
    expect(r.rodou()).toBe(0);
    r.a.confirmar(cartao!, false);
    await fim;
    expect(r.rodou()).toBe(0);
    const pedido = JSON.stringify(r.vistos[0]);
    expect(pedido).toContain('Apague o antigo e publique em teste.');
    expect(pedido).toContain('/publicar deste projeto: teste');
    expect(pedido).toContain('não libera nada');
    expect(pedido).not.toContain('allowed-tools');
  });
  it('sem IA ou sem o arquivo, explica', async () => {
    const sem = await montar('comandos');
    await sem.a.falar('x', '/publicar');
    expect(sem.saiu.findLast((m) => m.tipo === 'resposta')).toMatchObject({ texto: expect.stringContaining('preciso de uma IA') });
    const r = await montar();
    rmSync(join(r.p, '.claude'), { recursive: true });
    await r.a.falar('x', '/publicar');
    expect(r.saiu.findLast((m) => m.tipo === 'resposta')).toMatchObject({ erro: true, texto: expect.stringContaining('/publicar') });
    expect(r.vistos).toEqual([]);
  });
  it('aparece na barra, só no computador', () => {
    const r = { aparelho: undefined, projetos: [], projeto: '', rotinas: [], habilidades: SEM_HABILIDADES(), comandosDoProjeto: [{ barra: 'publicar', descricao: 'Publica', pede: 'onde' }, { barra: 'limpar', descricao: 'Limpa', pede: '' }] } as never;
    const faz = (x: never, id: string) => atalhosDaBarra(x).find((a) => a.id === id)?.faz;
    expect(faz(r, 'publicar')).toEqual({ tipo: 'escrever', texto: '/publicar ' });
    expect(faz(r, 'limpar')).toEqual({ tipo: 'pedir', texto: '/limpar' });
    expect(faz({ ...(r as object), aparelho: {} } as never, 'limpar')).toBeUndefined();
  });
});
