import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { interpretarAjuste } from '../nucleo/ajustes';
import { configPadrao, juntarConfig } from '../nucleo/config';
import { soPermitido } from '../nucleo/ferramentas/ajustes';
import { enderecoGuardado, GUIA_DA_NUVEM, INSTALAR_NA_NUVEM, lerEnderecoDaNuvem } from '../nucleo/hospedar';

const raiz = join(import.meta.dirname, '..');
const ler = (...p: string[]): string => readFileSync(join(raiz, ...p), 'utf8').replace(/\r\n/g, '\n');
const guia = ler('docs', 'NUVEM.md');

describe('o passo a passo da nuvem', () => {
  it('o comando da tela é o do guia, e os arquivos dele existem', () => {
    expect(guia).toContain(`\n${INSTALAR_NA_NUVEM}\n`);
    expect(existsSync(join(raiz, /main\/(\S+\.sh)/.exec(INSTALAR_NA_NUVEM)![1]!))).toBe(true);
    expect(existsSync(join(raiz, /main\/(\S+)$/.exec(GUIA_DA_NUVEM)![1]!))).toBe(true);
  });
  it('o que a tela diz da Oracle bate com o guia', () => {
    const tela = ler('src', 'tela', 'OndeRoda.tsx');
    for (const t of ['VM.Standard.A1.Flex', 'Security List', '2 processadores Arm', '12 GB de memória', '7 dias', 'Render']) { expect(guia).toContain(t); expect(tela).toContain(t); }
  });
  it('a configuração só muda no último botão e na volta para o PC', () => {
    expect(ler('src', 'tela', 'OndeRoda.tsx').match(/configurar\(\{[^}]*\}\)/g)).toEqual(['configurar({ enderecoNuvem: url })', "configurar({ enderecoNuvem: '' })"]);
  });
});

describe('o endereço do servidor', () => {
  it('aceita https e guarda só a origem', () => {
    expect(lerEnderecoDaNuvem(' https://ia.meusite.com.br/porta?codigo=ABC#x ')).toEqual({ url: 'https://ia.meusite.com.br', casa: false });
    expect(lerEnderecoDaNuvem('203.0.113.9')).toEqual({ url: 'https://203.0.113.9', casa: false });
    expect(lerEnderecoDaNuvem('https://ia.meusite.com.br:8443')).toEqual({ url: 'https://ia.meusite.com.br:8443', casa: false });
  });
  it.each(['', 'http://ia.meusite.com.br', 'HTTP://203.0.113.9', 'https://eu:senha@ia.meusite.com.br', 'https://eu@ia.meusite.com.br', 'ftp://ia.meusite.com.br', 'file:///c:/x', 'javascript://ia.com/%0aalert(1)', 'https://', 'meu servidor', 'https://localhost', 'https://127.0.0.1:4720', 'https://[::1]', 'https://ia.meusite.com.br:4730'])('recusa %j', (t) => {
    expect(lerEnderecoDaNuvem(t)).toHaveProperty('erro');
  });
  it.each(['https://192.168.0.10', '10.0.0.5', 'https://172.20.1.1', 'https://100.100.1.1', 'https://servidor.local', 'https://[fd00::1]'])('avisa que %s é da rede da pessoa', (t) => {
    expect(lerEnderecoDaNuvem(t)).toMatchObject({ casa: true });
  });
  it('a configuração recusa o que não serve e fica com o de antes', () => {
    const c = juntarConfig(configPadrao(), { enderecoNuvem: 'https://ia.meusite.com.br/x' });
    expect(c.enderecoNuvem).toBe('https://ia.meusite.com.br');
    for (const ruim of ['http://ia.meusite.com.br', 'https://a:b@c.com', 7, null]) expect(juntarConfig(c, { enderecoNuvem: ruim }).enderecoNuvem).toBe('https://ia.meusite.com.br');
    expect(juntarConfig(c, { enderecoNuvem: '' }).enderecoNuvem).toBe('');
    expect(configPadrao().enderecoNuvem).toBe('');
    expect(enderecoGuardado(undefined)).toBeNull();
  });
});

describe('por voz', () => {
  it('volta para o PC, mas nunca liga a nuvem nem muda o endereço', () => {
    expect(soPermitido({ enderecoNuvem: '' })).toEqual({ enderecoNuvem: '' });
    expect(() => soPermitido({ enderecoNuvem: 'https://ia.meusite.com.br' })).toThrow('clique');
  });
  it.each(['volta para este pc', 'usa neste PC', 'roda só neste computador', 'usar localmente', 'desliga a nuvem', 'para de usar o Menoli da nuvem'])('"%s" volta', (t) => {
    expect(interpretarAjuste(t)).toEqual({ acao: 'ajustar', args: { opcao: 'onde_roda', valor: 'neste PC' } });
  });
  it.each(['quero usar na nuvem', 'como te hospedo de graça', 'te coloca na nuvem', 'abre o Menoli da nuvem', 'usar na nuvem'])('"%s" abre a tela', (t) => {
    expect(interpretarAjuste(t)).toEqual({ acao: 'ajustar', args: { opcao: 'onde_roda', valor: 'nuvem' } });
  });
  it.each(['salva o arquivo na nuvem', 'o que é computação em nuvem', 'fica de olho neste pc', 'roda o teste neste pc', 'volta a música'])('"%s" é outra coisa', (t) => {
    expect(interpretarAjuste(t)?.args).not.toMatchObject({ opcao: 'onde_roda' });
  });
});

describe('a janela da nuvem', () => {
  const codigo = ler('app', 'nuvem.ts');
  it('não tem ponte com o PC', () => {
    expect(codigo).not.toMatch(/preload\s*:|ipcMain|ipcRenderer|executeJavaScript|nodeIntegration: true|certificate/i);
    expect(codigo).toMatch(/contextIsolation: true, nodeIntegration: false, sandbox: true, webviewTag: false/);
    expect(codigo).toMatch(/session: this\.s/);
  });
  it('as regras dela valem para qualquer página da sessão', () => {
    expect(ler('app', 'principal.ts')).toContain('if (nuvem?.ehPagina(c)) return nuvem.guardar(c);');
  });
});
