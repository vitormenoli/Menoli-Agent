import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { interpretar } from '../nucleo/intencoes';
import { lerQualMonitor, lugarDaTela, monitorCurto, monitorDito, monitorFalado, MONITORES_FALADOS, pedeOOutro, qualTela, type QualMonitor, type TelaDoPc } from '../nucleo/monitores';
import { normalizar } from '../nucleo/texto';
import { QUAL_TELA } from '../servidor/print';

const t = (x: number, y: number, principal = false, largura = 1920, altura = 1080): TelaDoPc => ({ x, y, largura, altura, principal });
/** Sempre da esquerda para a direita, como o Windows entrega depois de ordenado. */
const UM = [t(0, 0, true)];
const LADO = [t(-1920, 0), t(0, 0, true)];
const PE = [t(0, -1080), t(0, 0, true)];
const TRES = [t(-1920, 0), t(0, 0, true), t(1920, 0)];
const EM_L = [t(0, -1080), t(0, 0, true), t(1920, 0)];

describe('qual monitor', () => {
  it.each<[string, TelaDoPc[], QualMonitor, number, number]>([
    ['o em uso', LADO, 0, 1, 1], ['por número', LADO, 1, 1, 0], ['número que não existe', LADO, 3, 0, -1],
    ['o outro, com dois', LADO, 'outro', 1, 0], ['o outro, do outro lado', LADO, 'outro', 0, 1], ['o outro, com três', TRES, 'outro', 2, 0], ['o outro, com um', UM, 'outro', 0, -1], ['trocar', LADO, 'trocar', 0, 1],
    ['o principal não é o número 1', LADO, 'principal', 0, 1], ['esquerda', LADO, 'esquerda', 1, 0], ['direita', LADO, 'direita', 0, 1],
    ['de cima', PE, 'cima', 1, 0], ['de baixo', PE, 'baixo', 0, 1], ['do meio', TRES, 'meio', 0, 1], ['meio com dois', LADO, 'meio', 0, -1],
  ])('%s', (_n, telas, qual, base, esperado) => expect(qualTela(telas, qual, base)).toBe(esperado));
  it('fala do lugar, e só quando ele diz qual é', () => {
    const de = (telas: TelaDoPc[]) => telas.map((_x, i) => lugarDaTela(telas, i));
    expect(de(UM)).toEqual(['']);
    expect(de(LADO)).toEqual(['da esquerda', 'da direita']);
    expect(de(PE)).toEqual(['de cima', 'de baixo']);
    expect(de(TRES)).toEqual(['da esquerda', 'do meio', 'da direita']);
    expect(de(EM_L)).toEqual(['', '', '']);
    // Lado a lado com um degrau, como numa mesa de verdade.
    expect(de([t(0, 0, true), t(1920, 300, false, 1280, 1024)])).toEqual(['da esquerda', 'da direita']);
    expect([monitorDito({ numero: 2, de: 2, lugar: 'da direita' }), monitorCurto({ numero: 2, de: 3, lugar: '' })]).toEqual(['o monitor 2 de 2, o da direita', 'monitor 2']);
  });
  it.each<[string, QualMonitor]>([
    ['monitor 2', 2], ['segundo monitor', 2], ['a segunda tela', 2], ['monitor três', 3], ['o outro monitor', 'outro'], ['da outra tela', 'outro'], ['do monitor do lado', 'outro'],
    ['monitor da direita', 'direita'], ['tela do lado esquerdo', 'esquerda'], ['monitor de cima', 'cima'], ['monitor principal', 'principal'], ['a tela', 0], ['a janela', 0],
  ])('"%s"', (frase, m) => expect(monitorFalado(normalizar(frase))).toBe(m));
  it.each<[unknown, QualMonitor | null]>([
    [2, 2], ['2', 2], [0, 0], [-1, null], [NaN, null], ['outro', 'outro'], ['Direita', 'direita'], ['o outro monitor', 'outro'], ['monitor da esquerda', 'esquerda'], ['o que está em uso', 0], ['atual', 0], ['azul', null], [{}, null], ['', null],
  ])('da IA ou das opções: %j', (v, m) => expect(lerQualMonitor(v)).toBe(m));
  it('"não, o outro" corrige o monitor, e o resto da conversa não', () => {
    expect(['não, o outro', 'Não, o outro!', 'o outro monitor', 'era o outro', 'errou o monitor', 'monitor errado', 'esse não, o outro monitor', 'é a outra tela'].filter((f) => !pedeOOutro(f))).toEqual([]);
    expect(['não', 'errado', 'o outro arquivo', 'abre o outro', 'coloca no outro monitor', 'e o outro vídeo?'].filter(pedeOOutro)).toEqual([]);
  });
  it('sem print antes, "o outro monitor" não vira pedido nenhum', () => expect(interpretar('não, o outro', new Date())).toBeNull());

  // A conta do print é feita no PowerShell, então tem que dar igual à daqui.
  it.runIf(process.platform === 'win32')('no Windows, a conta do print dá igual', () => {
    const casos = [UM, LADO, PE, TRES, EM_L].flatMap((telas) => [...MONITORES_FALADOS.filter((m) => m !== 'trocar'), 0, 1, 2, 3, 4, 'azul'].flatMap((qual) => telas.map((_x, base) => ({ telas, qual: qual as QualMonitor, base }))));
    const roteiro = `${QUAL_TELA}
$casos=[Console]::In.ReadToEnd()|ConvertFrom-Json
$r=@($casos|%{$c=$_;$t=@($c.telas|%{[pscustomobject]@{Bounds=[pscustomobject]@{X=$_.x;Y=$_.y};Primary=$_.principal}});Get-QualTela $t $c.qual $c.base})
[Console]::Out.Write(($r -join ','))`;
    const saida = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(roteiro, 'utf16le').toString('base64')], { input: JSON.stringify(casos), encoding: 'utf8' });
    expect(saida.split(',').map(Number)).toEqual(casos.map((c) => qualTela(c.telas, c.qual, c.base)));
  }, 60_000);
});
