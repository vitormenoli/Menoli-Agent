import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { configPadrao, juntarConfig } from '../nucleo/config';
import { ehEstudio, VOZ_LEVE_PADRAO, VOZES } from '../nucleo/vozes';
import { Som } from '../src/voz/fala';
import { InstaladorDeVozes } from '../servidor/voz/modelos';
import { emWav, MotorDeVoz } from '../servidor/voz/motor';

let pasta: string;
let http: Server;
let url: string;
const conteudo = Buffer.from('modelo de mentira');
const sha256 = createHash('sha256').update(conteudo).digest('hex');
beforeEach(async () => {
  pasta = mkdtempSync(join(tmpdir(), 'menoli-voz-'));
  http = createServer((_q, r) => r.end(conteudo));
  await new Promise<void>((ok) => http.listen(0, '127.0.0.1', ok));
  url = `http://127.0.0.1:${(http.address() as AddressInfo).port}/a.onnx`;
});
afterEach(() => { http.close(); rmSync(pasta, { recursive: true, force: true }); });

describe('baixar os modelos de voz', () => {
  const um = (extra = {}) => [{ pasta: '', url, bytes: conteudo.length, sha256, precisa: ['a.onnx'], ...extra }];
  it('guarda o arquivo só quando ele é o esperado', async () => {
    const i = new InstaladorDeVozes(() => pasta, () => undefined, um());
    expect(i.estado().instaladas).toBe(false);
    expect(await i.instalar()).toBe(true);
    expect(i.estado()).toMatchObject({ instaladas: true, etapa: 'parado' });
    expect(readFileSync(join(pasta, 'a.onnx'))).toEqual(conteudo);
  });
  it.each([{ sha256: '0'.repeat(64) }, { bytes: 5 }, { bytes: 500 }])('recusa arquivo trocado e não deixa sobra: %o', async (extra) => {
    const i = new InstaladorDeVozes(() => pasta, () => undefined, um(extra));
    expect(await i.instalar()).toBe(false);
    expect(i.estado()).toMatchObject({ instaladas: false, erro: expect.stringMatching(/não usei/) });
    expect(readdirSync(pasta)).toEqual([]);
  });
  it('remover apaga só o que ele baixa', async () => {
    writeFileSync(join(pasta, 'outro.txt'), 'meu');
    const i = new InstaladorDeVozes(() => pasta, () => undefined, um());
    await i.instalar();
    i.remover();
    expect(i.estado().instaladas).toBe(false);
    expect(readdirSync(pasta)).toEqual(['outro.txt']);
  });
  it('sem pacote para o sistema, nunca diz que está instalado', () => {
    expect(new InstaladorDeVozes(() => pasta, () => undefined, []).estado()).toMatchObject({ instaladas: false, total: 0 });
  });
  it('não baixa de novo o que já está lá', async () => {
    writeFileSync(join(pasta, 'a.onnx'), 'meu');
    expect(await new InstaladorDeVozes(() => pasta, () => undefined, um({ url: 'http://127.0.0.1:1/' })).instalar()).toBe(true);
    expect(readFileSync(join(pasta, 'a.onnx'), 'utf8')).toBe('meu');
  });
});

describe('catálogo de vozes', () => {
  it('toda voz tem prévia, e toda voz de estúdio tem referência', () => {
    for (const v of VOZES) {
      expect(existsSync(`public/previas/${v.id}.mp3`)).toBe(true);
      expect(existsSync(`vozes/${v.id}.wav`)).toBe(v.estudio);
    }
    expect(ehEstudio(VOZ_LEVE_PADRAO)).toBe(false);
  });
  it('som que chega em pedaços fica inteiro e na ordem', () => {
    const s = new Som(1);
    let avisos = 0;
    s.aoChegar = () => { avisos++; };
    for (let i = 0; i < 5; i++) s.juntar(new Int16Array(7).fill(i * 1000));
    s.acabar();
    expect([s.n, s.completo, avisos]).toEqual([35, true, 6]);
    expect(Math.round(s.dados[34]! * 32768)).toBe(4000);
    expect(Math.round(s.dados[7]! * 32768)).toBe(1000);
  });
});

describe('motor de voz', () => {
  it('sem os modelos, explica o que fazer', () => {
    const m = new MotorDeVoz(() => pasta, () => 'Menoli', new URL('file:///nada.js'));
    expect(() => m.ouvir(() => undefined, () => undefined)).toThrow(/ainda não foram baixadas/);
    expect(() => m.prepararFala()).toThrow(/ainda não foram baixadas/);
  });
  it('monta um WAV válido', () => {
    const w = emWav(new Int16Array([1, -1, 2]).buffer, 44_100);
    expect([w.toString('latin1', 0, 4), w.readUInt32LE(4), w.readUInt32LE(24), w.readUInt32LE(40), w.length]).toEqual(['RIFF', 42, 44_100, 6, 50]);
  });
});

describe('configuração da voz embutida', () => {
  const c = configPadrao();
  it('aceita só valores conhecidos', () => {
    const v = juntarConfig(c, { voz: { ouvir: 'embutido', falar: 'embutido', vozEmbutida: 99, grafias: ['Minoli', 3], pastaModelos: '\\\\servidor\\x' } }).voz;
    expect(v).toMatchObject({ ouvir: 'embutido', falar: 'embutido', vozEmbutida: 16, grafias: ['Minoli'], pastaModelos: '' });
  });
  it('trocar o nome esquece o que foi aprendido', () => {
    const antes = juntarConfig(c, { voz: { grafias: ['Minoli'] } });
    expect(juntarConfig(antes, { tema: 'claro' }).voz.grafias).toEqual(['Minoli']);
    expect(juntarConfig(antes, { nome: 'Aurora' }).voz.grafias).toEqual([]);
  });
});
