import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { interpretarAjuste } from '../nucleo/ajustes';
import { configPadrao, juntarConfig } from '../nucleo/config';
import type { Contexto } from '../nucleo/ferramentas/registro';
import { interpretar } from '../nucleo/intencoes';
import type { DoCliente, DoServidor } from '../nucleo/protocolo';
import { acharNoRoteiro, estaNoRoteiro, interpretarTeleprompter, ordemDoTeleprompter, palavraLimpa, paragrafosDoRoteiro, pedeColadoNoTeleprompter } from '../nucleo/teleprompter';
import { ListaVista } from '../servidor/ferramentas/assunto';
import { ferramentasDeLeitura } from '../servidor/ferramentas/leitura';
import { Lugares } from '../servidor/lugares';
import { definirEnvio, useEstado } from '../src/estado';
import { abrirTeleprompter, leitor, mandarNoTeleprompter, ouvirNoTeleprompter, podeSeguir } from '../src/teleprompter';

const base = realpathSync.native(mkdtempSync(join(tmpdir(), 'menoli-tele-')));
afterAll(() => rmSync(base, { recursive: true, force: true }));

describe('abrir por frase', () => {
  it.each([
    ['abre o teleprompter com o roteiro Vídeo de Terça', { arquivo: 'Vídeo de Terça' }], ['abre o teleprompter com o arquivo roteiro.md', { arquivo: 'roteiro.md' }],
    ['coloca o roteiro.md no teleprompter', { arquivo: 'roteiro.md' }], ['abre o teleprompter com o 2', { numero: 2 }], ['abre o teleprompter', {}], ['Teleprompter', {}],
  ])('"%s"', (t, args) => expect(interpretar(t, new Date())).toEqual({ acao: 'abrir_teleprompter', args }));
  it.each(['o que é um teleprompter', 'qual o melhor teleprompter barato', 'teleprompter mais rápido'])('"%s" não abre', (t) => expect(interpretarTeleprompter(t)).toBeNull());
  it('o texto colado fica na tela', () => {
    expect(pedeColadoNoTeleprompter('abre o teleprompter com o que eu colei', false)).toBe(true);
    expect(pedeColadoNoTeleprompter('abre o teleprompter com esse texto', false)).toBe(true);
    expect(pedeColadoNoTeleprompter('abre o teleprompter', true)).toBe(true);
    expect(pedeColadoNoTeleprompter('abre o teleprompter', false)).toBe(false);
    expect(pedeColadoNoTeleprompter('abre o teleprompter com o roteiro X', true)).toBe(false);
  });
  it.each(['aumenta a letra do teleprompter', 'teleprompter mais rápido', 'espelha o teleprompter'])('"%s" é ajuste', (t) => expect(interpretarAjuste(t)).toMatchObject({ args: { opcao: 'teleprompter' } }));
});

it('o roteiro sai sem as marcas do Markdown, e a linha quebrada na margem se junta', () => {
  expect(paragrafosDoRoteiro('# Abertura\n**Oi**, pessoal\n\n---\n- primeiro [link](https://x.y)\n- segundo\n\nEsta linha é bem comprida e só foi quebrada na\nmargem do arquivo.').map((p) => p.join(' ')))
    .toEqual(['Abertura', 'Oi, pessoal', 'primeiro link', 'segundo', 'Esta linha é bem comprida e só foi quebrada na margem do arquivo.']);
});

describe('seguir a voz', () => {
  const texto = 'Oi pessoal, hoje eu vou mostrar como usar o Blender de graça. Primeiro, abre o site e baixa o programa. Depois, abre o programa e cria um projeto novo. No fim, eu vou mostrar como usar o render.';
  const r = texto.split(/\s+/).map(palavraLimpa);
  const depoisDe = (p: string, vez = 0) => { let i = -1; for (let k = 0; k <= vez; k++) i = r.indexOf(p, i + 1); return i + 1; };
  it('anda com a fala, mesmo com palavra trocada ou comida', () => {
    expect(acharNoRoteiro(r, 0, 'oi pessoal hoje eu vou mostrar')).toBe(depoisDe('mostrar'));
    expect(acharNoRoteiro(r, 0, 'oi pessoal hoje vou mostrar como usar o Blander de graça')).toBe(depoisDe('graca'));
  });
  it('uma frase repetida não faz pular para longe, e improviso não mexe', () => {
    expect(acharNoRoteiro(r, 3, 'eu vou mostrar como usar o')).toBe(depoisDe('o'));
    expect(acharNoRoteiro(r, depoisDe('projeto'), 'eu vou mostrar como usar o')).toBe(depoisDe('render') - 1);
    expect(acharNoRoteiro(r, 5, 'gente que calor está fazendo aqui hoje')).toBeNull();
  });
  it('repetir uma frase volta, e palavra solta só vale se é a próxima', () => {
    expect(acharNoRoteiro(r, depoisDe('novo'), 'primeiro abre o site e baixa')).toBe(depoisDe('baixa'));
    expect(acharNoRoteiro(r, 0, 'oi')).toBe(1);
    expect(acharNoRoteiro(r, 0, 'render')).toBeNull();
  });
  it('a ordem que está escrita ali perto é texto', () => {
    const c = ['agora', 'pausa', 'e', 'respira'];
    expect(estaNoRoteiro(c, 1, 'Pausa.')).toBe(true);
    expect(estaNoRoteiro(c, 1, 'continua')).toBe(false);
  });
});

it.each([['pausa', 'pausar'], ['continua', 'continuar'], ['pode continuar', 'continuar'], ['mais rápido', 'rapido'], ['um pouco mais devagar', 'devagar'], ['aumenta a letra', 'maior'], ['letra menor', 'menor'], ['espelha', 'espelhar'], ['tira o espelho', 'desespelhar'], ['volta pro começo', 'inicio'], ['volta um pouco', 'voltar'], ['segue a minha voz', 'seguir'], ['para de seguir a minha voz', 'nao_seguir'], ['fecha o teleprompter', 'fechar'], ['continua sendo a melhor opção', null]])('ordem "%s"', (t, o) => expect(ordemDoTeleprompter(t)).toBe(o));

describe('na tela', () => {
  let enviados: DoCliente[];
  const tele = () => useEstado.getState().teleprompter;
  beforeEach(() => {
    enviados = [];
    definirEnvio((m) => { enviados.push(m); if (m.tipo === 'configurar') useEstado.setState((s) => ({ retrato: { ...s.retrato!, config: juntarConfig(s.retrato!.config, m.config) } })); });
    useEstado.setState({ retrato: { config: juntarConfig(configPadrao(), { voz: { ouvir: 'embutido', sempreOuvindo: true } }) } as never });
    abrirTeleprompter('a', 'Um dois três quatro cinco seis sete oito nove dez.');
  });
  it('abre parado, rola, muda por voz e guarda no ajuste', () => {
    expect(tele()).toMatchObject({ rolando: false });
    ouvirNoTeleprompter('continua', false);
    expect(tele()).toMatchObject({ rolando: true });
    for (const t of ['mais rápido', 'aumenta a letra', 'espelha', 'segue a minha voz']) ouvirNoTeleprompter(t, false);
    expect(useEstado.getState().retrato!.config.teleprompter).toEqual({ velocidade: 1.15, tamanho: 1.2, espelhar: true, seguirVoz: true });
    expect(ouvirNoTeleprompter('um dois três quatro', false)).toBe(false);
    expect(leitor.ouvida).toBe(4);
    mandarNoTeleprompter('pausar');
    ouvirNoTeleprompter('cinco seis sete', false);
    expect(leitor.ouvida).not.toBe(7);
    expect(enviados.every((m) => m.tipo === 'configurar')).toBe(true);
  });
  it('só segue com a escuta deste PC', () => {
    expect(podeSeguir()).toBe(true);
    useEstado.setState((s) => ({ retrato: { ...s.retrato!, config: juntarConfig(s.retrato!.config, { voz: { ouvir: 'navegador' } }) } }));
    expect(podeSeguir()).toBe(false);
  });
});

describe('abrir_teleprompter', () => {
  const docs = join(base, 'Documents');
  mkdirSync(docs, { recursive: true });
  writeFileSync(join(docs, 'roteiro.md'), '# Oi\nEste é o texto secreto do roteiro.');
  writeFileSync(join(docs, 'senhas.txt'), 'minha senha é outra coisa');
  const enviados: DoServidor[] = [];
  const f = ferramentasDeLeitura(new Lugares(base, [], false), new ListaVista(), async () => ({ achados: [] }), (m) => enviados.push(m)).find((x) => x.nome === 'abrir_teleprompter')!;
  const config = juntarConfig(configPadrao(), { acessoArquivos: 'pc' });
  const usar = (args: Record<string, string | number>) => f.executar(args, { deposito: { ler: () => ({ config }) }, sinal: new AbortController().signal } as unknown as Contexto);
  it('manda o texto só para a tela, e a IA recebe o nome', async () => {
    const r = await usar({ arquivo: 'roteiro.md' });
    expect(enviados.at(-1)).toMatchObject({ tipo: 'teleprompter', titulo: 'roteiro.md', texto: expect.stringContaining('secreto') });
    expect(JSON.stringify(r)).not.toContain('secreto');
  });
  it('sem arquivo pede para colar, e arquivo de senha não abre', async () => {
    await usar({});
    expect(enviados.at(-1)).toEqual({ tipo: 'teleprompter', titulo: '', texto: '' });
    await expect(usar({ arquivo: 'senhas.txt' })).rejects.toThrow('senha');
  });
});
