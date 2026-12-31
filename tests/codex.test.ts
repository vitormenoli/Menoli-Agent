import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { acharCerebro } from '../nucleo/ajustes';
import { lerEvento, travarCodex } from '../servidor/provedores/agentes';

const RECURSOS = `apps                 stable             true
apply_patch_freeform removed            false
browser_use_external stable             true
code_mode_host       stable             true
shell_tool           stable             true
unified_exec         stable             true
web_search_request   deprecated         false`;
const AJUDA = '      --web-search <MODE>\n      --no-subagents\n      --effort <LEVEL>\n';

describe('travas do Codex', () => {
  it('desliga tudo que age sozinho, com as opções que a versão tem', () => {
    const a = travarCodex(RECURSOS, AJUDA).join(' ');
    expect(a).toMatch(/^--sandbox read-only --web-search disabled --no-subagents --effort low /);
    for (const n of ['apps', 'browser_use_external', 'code_mode_host', 'shell_tool', 'unified_exec']) expect(a).toContain(`-c features.${n}=false`);
    expect(a).toContain('approval_policy=never');
    expect(a).not.toMatch(/apply_patch|no-read-memories|web_search_request/);
  });
  it('versão sem a opção nova usa a configuração antiga', () => expect(travarCodex(RECURSOS, '')).toContain('web_search=disabled'));
  it('sem como desligar os comandos, não usa', () => expect(() => travarCodex('apps stable true', AJUDA)).toThrow('Atualize'));
  it('uma opção que a versão não conhece sai sozinha', () => expect(travarCodex(RECURSOS, AJUDA, ['project_doc_max_bytes']).join(' ')).not.toContain('project_doc'));
  it('todo argumento passa pelo .cmd do Windows', () => expect(travarCodex(RECURSOS, AJUDA).every((x) => /^[\w.,:/@#+=-]*$/.test(x))).toBe(true));
});

describe('eventos do Codex 0.180', () => {
  const ler = (o: unknown) => lerEvento('codex', JSON.stringify(o));
  it('texto, uso e erro', () => {
    expect(ler({ type: 'item.completed', item: { type: 'agent_message', text: 'Oi' } })).toEqual({ texto: 'Oi' });
    expect(ler({ type: 'turn.completed', usage: { input_tokens: 5, output_tokens: 2 } })).toEqual({ uso: { entrada: 5, saida: 2 } });
    expect(ler({ type: 'turn.failed', error: { message: 'limit' } })?.final).toMatchObject({ erro: true, texto: 'limit' });
  });
  it('aviso não vira erro', () => expect(ler({ type: 'item.completed', item: { type: 'error', message: 'Code Mode', severity: 'warning' } })).toBeNull());
});

it('"usa o ChatGPT" escolhe a conta, e não a API paga', () => expect(acharCerebro('ChatGPT')).toBe('codex'));

describe('imagem no Codex', () => {
  const pasta = realpathSync.native(mkdtempSync(join(tmpdir(), 'menoli-codex-')));
  afterEach(() => { vi.unstubAllEnvs(); vi.resetModules(); });
  afterAll(() => rmSync(pasta, { recursive: true, force: true }));
  /** Um codex de mentira: conta o que recebeu e se a imagem estava lá na hora. */
  const montar = async (nome: string, ajuda: string) => {
    const p = join(pasta, nome);
    mkdirSync(p);
    const js = join(p, 'codex.mjs');
    writeFileSync(js, `import fs from 'node:fs';const a=process.argv.slice(2);
if(a[0]==='login')process.exit(0);
if(a[0]==='features'){console.log(${JSON.stringify(RECURSOS)});process.exit(0)}
if(a.includes('--help')){console.log(${JSON.stringify(ajuda)});process.exit(0)}
process.stdin.resume().on('end',()=>{const f=a.filter(x=>x.startsWith('--image=')).map(x=>x.slice(8));
console.log(JSON.stringify({type:'item.completed',item:{type:'agent_message',text:f.map(x=>fs.readFileSync(x,'utf8')).join('+')+' '+f.join(' ')}}));console.log(JSON.stringify({type:'turn.completed',usage:{input_tokens:1,output_tokens:1}}))});`);
    if (process.platform === 'win32') writeFileSync(join(p, 'codex.cmd'), `@"${process.execPath}" "%~dp0codex.mjs" %*\r\n`);
    else { writeFileSync(join(p, 'codex'), `#!/bin/sh\nexec "${process.execPath}" "${js}" "$@"\n`); chmodSync(join(p, 'codex'), 0o755); }
    vi.stubEnv('PATH', process.platform === 'win32' ? p : `${p}${delimiter}${process.env.PATH}`);
    vi.stubEnv('MENOLI_DADOS', join(p, 'dados'));
    vi.resetModules();
    const { prepararPastas, PASTA_VAZIA } = await import('../servidor/caminhos');
    prepararPastas();
    const { ProvedorAgente } = await import('../servidor/provedores/agentes');
    const ver = () => new ProvedorAgente('codex', '').passo({ sistema: 's', ferramentas: [], sinal: new AbortController().signal, aoTexto: () => undefined,
      mensagens: [{ papel: 'usuario', texto: 'olha', imagens: ['UM', 'DOIS'].map((t) => ({ tipo: 'image/jpeg', dados: Buffer.from(t).toString('base64') })) }] });
    return { ver, prepararPastas, PASTA_VAZIA };
  };
  it('entrega por arquivo, e ele some depois', async () => {
    const { ver, PASTA_VAZIA } = await montar('novo', `${AJUDA}  -i, --image <FILE>...\n`);
    expect((await ver()).texto).toMatch(/^UM\+DOIS imagem-[\w-]+\.jpg imagem-[\w-]+\.jpg$/);
    expect(readdirSync(PASTA_VAZIA).filter((n) => n.startsWith('imagem-'))).toEqual([]);
  }, 20_000);
  it('versão antiga avisa, e o que sobrou de um fechamento sai ao abrir', async () => {
    const { ver, prepararPastas, PASTA_VAZIA } = await montar('antigo', AJUDA);
    await expect(ver()).rejects.toThrow('não recebe imagens');
    writeFileSync(join(PASTA_VAZIA, 'imagem-abc.jpg'), 'x');
    writeFileSync(join(PASTA_VAZIA, 'outra.txt'), 'x');
    prepararPastas();
    expect(readdirSync(PASTA_VAZIA)).toContain('outra.txt');
    expect(readdirSync(PASTA_VAZIA)).not.toContain('imagem-abc.jpg');
  }, 20_000);
});

describe('Claude Code e quanto pensar', () => {
  afterEach(() => vi.unstubAllEnvs());
  it('pede mais ou menos esforço, e uma versão antiga responde sem a opção', async () => {
    const p = realpathSync.native(mkdtempSync(join(tmpdir(), 'menoli-claude-')));
    const js = join(p, 'claude.mjs');
    writeFileSync(js, `import fs from 'node:fs';
const a=process.argv.slice(2),e=a.indexOf('--effort');
fs.appendFileSync(${JSON.stringify(join(p, 'pedidos.txt'))},(e<0?'nada':a[e+1])+'\\n');
if(e>=0&&a[e+1]==='low'){console.error("error: unknown option '--effort'");process.exit(1)}
process.stdin.resume().on('end',()=>console.log(JSON.stringify({type:'result',result:'oi',is_error:false})));`);
    if (process.platform === 'win32') writeFileSync(join(p, 'claude.cmd'), `@"${process.execPath}" "%~dp0claude.mjs" %*\r\n`);
    else { writeFileSync(join(p, 'claude'), `#!/bin/sh\nexec "${process.execPath}" "${js}" "$@"\n`); chmodSync(join(p, 'claude'), 0o755); }
    // Só o de mentira: com o PATH do PC, um claude.exe de verdade ganhava do .cmd e gastava o plano da pessoa.
    vi.stubEnv('PATH', process.platform === 'win32' ? p : `${p}${delimiter}${process.env.PATH}`);
    vi.stubEnv('MENOLI_DADOS', join(p, 'dados'));
    vi.resetModules();
    (await import('../servidor/caminhos')).prepararPastas();
    const { ProvedorAgente } = await import('../servidor/provedores/agentes');
    const falar = async (pensar?: 'rapido' | 'muito') => (await new ProvedorAgente('claude-code', '').passo({ sistema: 's', ferramentas: [], mensagens: [{ papel: 'usuario', texto: 'oi' }], sinal: new AbortController().signal, aoTexto: () => undefined, ...(pensar ? { pensar } : {}) })).texto;
    expect([await falar(), await falar('muito'), await falar('rapido'), await falar('rapido')]).toEqual(['oi', 'oi', 'oi', 'oi']);
    expect(readFileSync(join(p, 'pedidos.txt'), 'utf8').trim().split('\n')).toEqual(['nada', 'xhigh', 'low', 'nada', 'nada']);
    rmSync(p, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }, 30_000);
  it('o Codex também', () => expect(travarCodex(RECURSOS, AJUDA, [], 'high').join(' ')).toContain('--effort high'));
});
