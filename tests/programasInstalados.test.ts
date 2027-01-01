import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { ferramentasDoPc } from '../nucleo/ferramentas/pc';
import { interpretar } from '../nucleo/intencoes';
import { escolherPrograma } from '../servidor/ferramentas/computador';
import { lerDesktop, noLinux, noMac } from '../servidor/programasInstalados';

const raiz = mkdtempSync(join(tmpdir(), 'menoli-programas-'));
afterAll(() => rmSync(raiz, { recursive: true, force: true }));
const entrada = (campos: string) => `[Desktop Entry]\nType=Application\n${campos}\n\n[Desktop Action nova]\nName=Nova janela\n`;

describe('o que está instalado', () => {
  it('no Linux, lê o nome em português e pula o que o sistema esconde', () => {
    expect(lerDesktop(entrada('Name=Calculator\nName[pt_BR]=Calculadora\nExec=calc'), 'c')).toEqual({ nome: 'Calculadora', original: 'Calculator', id: 'c' });
    expect(lerDesktop(entrada('Name=Spotify'), 's')).toEqual({ nome: 'Spotify', id: 's' });
    for (const t of ['', 'lixo', entrada('Name=X\nNoDisplay=true'), entrada('Name=X\nHidden=true'), '[Desktop Entry]\nType=Link\nName=X\n']) expect(lerDesktop(t, 'x')).toBeNull();
  });
  it('a pasta da pessoa vale mais do que a do sistema, e pasta que não existe não atrapalha', async () => {
    const [minha, sistema] = ['minha', 'sistema'].map((n) => { const p = join(raiz, n); mkdirSync(p); return p; }) as [string, string];
    writeFileSync(join(minha, 'obs.desktop'), entrada('Name=OBS da pessoa'));
    writeFileSync(join(sistema, 'obs.desktop'), entrada('Name=OBS Studio'));
    writeFileSync(join(sistema, 'calc.desktop'), entrada('Name=Calculator\nName[pt_BR]=Calculadora'));
    writeFileSync(join(sistema, 'mimeinfo.cache'), 'x');
    const lista = await noLinux([minha, sistema, join(raiz, 'nenhuma')]);
    expect(lista.map((p) => p.nome).sort()).toEqual(['Calculadora', 'OBS da pessoa']);
    expect(escolherPrograma(lista, 'calculator').nome).toBe('Calculadora');
    expect(escolherPrograma(lista, 'calculadora').id).toBe(join(sistema, 'calc.desktop'));
  });
  it('no Mac, são os .app das pastas de aplicativos', async () => {
    const p = join(raiz, 'Aplicativos');
    for (const n of ['Google Chrome.app', 'Discord.app', 'leia.txt']) mkdirSync(join(p, n), { recursive: true });
    const lista = await noMac([p]);
    expect(escolherPrograma(lista, 'chrome')).toEqual({ nome: 'Google Chrome', id: join(p, 'Google Chrome.app') });
    expect(() => escolherPrograma(lista, 'discorde', 'neste computador')).toThrow('Não achei o programa "discorde" neste computador. Você quis dizer "Discord"?');
  });
});

describe('abrir o Spotify', () => {
  const abre = async (site: string, pedido: string, instalados: string[]) => {
    const feito: string[] = [];
    const f = ferramentasDoPc({ abrirEndereco: (u: string) => { feito.push(u); }, abrirInstalado: async (n: string) => { const p = instalados.find((x) => x.toLowerCase() === n); if (p) feito.push(p); return p ?? null; } } as never).find((x) => x.nome === 'abrir_site')!;
    await f.executar({ site }, { pedido } as never);
    return feito;
  };
  it('é o programa para quem tem, e o site para quem não tem ou pediu o site', async () => {
    expect(await abre('spotify', 'abre o Spotify', ['Spotify'])).toEqual(['Spotify']);
    expect(await abre('spotify', 'abre o Spotify', [])).toEqual(['https://open.spotify.com/']);
    for (const t of ['abre o site do Spotify', 'abre o Spotify no navegador', 'abre o Spotify no Chrome']) expect(await abre('spotify', t, ['Spotify']), t).toEqual(['https://open.spotify.com/']);
  });
  it('"no navegador" não faz parte do nome', () => { expect(interpretar('abre o Spotify no navegador', new Date())).toEqual({ acao: 'abrir_site', args: { site: 'spotify' } }); });
  it('o que é só site não procura programa', async () => { expect(await abre('agenda', 'abre a agenda', ['Agenda'])).toEqual(['https://calendar.google.com/']); });
});
