import { createHash, createVerify, X509Certificate } from 'node:crypto';
import { describe, expect, it } from 'vitest';
// @ts-expect-error é um programa solto, sem tipos
import { assinar, criarChave } from '../scripts/assinar-apk.mjs';

const u32 = (n: number): Buffer => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
/** Um zip mínimo por fora: o conteúdo, um índice e o fim que aponta para ele. */
function zip(conteudo: Buffer): Buffer {
  const indice = Buffer.from('PK\x01\x02 indice de mentira');
  return Buffer.concat([conteudo, indice, Buffer.from('PK\x05\x06'), Buffer.from([0, 0, 0, 0, 1, 0, 1, 0]), u32(indice.length), u32(conteudo.length), Buffer.from([0, 0])]);
}
const sha = (...p: Buffer[]): Buffer => p.reduce((h, x) => h.update(x), createHash('sha256')).digest();

/** Lê o que foi assinado do jeito que o Android lê, sem usar nada do programa que assina. */
function ler(apk: Buffer) {
  const fim = apk.length - 22, indice = apk.readUInt32LE(fim + 16);
  expect(apk.subarray(indice - 16, indice).toString()).toBe('APK Sig Block 42');
  const comeco = indice - 8 - Number(apk.readBigUInt64LE(indice - 24));
  expect(apk.readBigUInt64LE(comeco)).toBe(apk.readBigUInt64LE(indice - 24));
  expect(apk.readUInt32LE(comeco + 16)).toBe(0x7109871a);
  let em = comeco + 20;
  const pedaco = (b: Buffer, i: number): Buffer => b.subarray(i + 4, i + 4 + b.readUInt32LE(i));
  const assinante = pedaco(pedaco(apk, em), 0);
  em = 0;
  const assinado = pedaco(assinante, em); em += 4 + assinado.length;
  const assinaturas = pedaco(assinante, em); em += 4 + assinaturas.length;
  const publica = pedaco(assinante, em);
  const resumos = pedaco(assinado, 0), certificados = pedaco(assinado, 4 + resumos.length);
  return { conteudo: apk.subarray(0, comeco), indice: apk.subarray(indice, fim), fim: apk.subarray(fim), assinado, assinatura: pedaco(pedaco(assinaturas, 0), 4), publica, resumo: pedaco(pedaco(resumos, 0), 4), certificado: new X509Certificate(pedaco(certificados, 0)) };
}

describe('a assinatura do APK', () => {
  const chave = criarChave() as string;
  const cru = zip(Buffer.alloc(2_500_000, 7));
  const pronto = assinar(cru, chave) as Buffer;

  it('cobre o arquivo inteiro, com a chave do certificado', () => {
    const l = ler(pronto);
    expect(createVerify('sha256').update(l.assinado).verify(l.certificado.publicKey, l.assinatura)).toBe(true);
    expect(l.certificado.publicKey.export({ type: 'spki', format: 'der' }).equals(l.publica)).toBe(true);
    expect(l.certificado.subject).toBe('CN=Menoli');
    const fim = Buffer.from(l.fim); fim.writeUInt32LE(l.conteudo.length, 16);
    const pedacos = [l.conteudo.subarray(0, 1048576), l.conteudo.subarray(1048576, 2097152), l.conteudo.subarray(2097152), l.indice, fim];
    expect(l.resumo.equals(sha(Buffer.from([0x5a]), u32(5), ...pedacos.map((p) => sha(Buffer.from([0xa5]), u32(p.length), p))))).toBe(true);
  });
  it('assinar de novo troca a assinatura antiga, e não empilha', () => {
    expect((assinar(pronto, chave) as Buffer).equals(pronto)).toBe(true);
    const outro = ler(assinar(pronto, criarChave()) as Buffer);
    expect(outro.conteudo.equals(cru.subarray(0, 2_500_000))).toBe(true);
    expect(outro.publica.equals(ler(pronto).publica)).toBe(false);
  });
  it('recusa o que não é um APK inteiro e uma chave com o certificado de outra', () => {
    expect(() => assinar(cru.subarray(0, 2_000_000), chave)).toThrow('não é um APK inteiro');
    const par = (criarChave() as string).replace(/-----BEGIN CERTIFICATE-----[\s\S]+/, '') + /-----BEGIN CERTIFICATE-----[\s\S]+/.exec(chave)![0];
    expect(() => assinar(cru, par)).toThrow('não são do mesmo par');
  });
});
