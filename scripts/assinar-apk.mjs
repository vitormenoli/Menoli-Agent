/**
 * Assina o APK que vai para as pessoas, sem precisar do Android SDK.
 *   node scripts/assinar-apk.mjs criar <pasta>                        cria a chave, uma vez só
 *   node scripts/assinar-apk.mjs assinar <chave.pem> <de.apk> <para.apk>
 * A chave fica só com o dono do projeto. Quem tem ela publica uma versão no lugar da verdadeira, e sem ela ninguém que
 * instalou recebe atualização: guarde uma cópia fora do computador, e nunca no repositório.
 * O formato é o esquema v2: https://source.android.com/docs/security/features/apksigning/v2
 */
import { createHash, createPrivateKey, createPublicKey, createSign, generateKeyPairSync, randomBytes, X509Certificate } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const RSA_SHA256 = 0x0103;
const BLOCO_V2 = 0x7109871a;
const MARCA = 'APK Sig Block 42';
const PEDACO = 1024 * 1024;

const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
const u64 = (n) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b; };
/** O tamanho e depois o conteúdo. */
const com = (...partes) => { const b = Buffer.concat(partes); return Buffer.concat([u32(b.length), b]); };
const sha256 = (...partes) => { const h = createHash('sha256'); for (const p of partes) h.update(p); return h.digest(); };

/** Um pedaço de DER: o tipo, o tamanho e o conteúdo. */
function der(tipo, ...partes) {
  const b = Buffer.concat(partes);
  if (b.length < 128) return Buffer.concat([Buffer.from([tipo, b.length]), b]);
  const t = Buffer.from(b.length.toString(16).padStart(b.length > 0xffff ? 6 : b.length > 0xff ? 4 : 2, '0'), 'hex');
  return Buffer.concat([Buffer.from([tipo, 0x80 | t.length]), t, b]);
}
const SHA256_COM_RSA = der(0x30, Buffer.from('06092a864886f70d01010b', 'hex'), Buffer.from('0500', 'hex'));
const nomeComum = (nome) => der(0x30, der(0x31, der(0x30, Buffer.from('0603550403', 'hex'), der(0x0c, Buffer.from(nome)))));

/** O certificado que o Android compara em cada atualização. É assinado por ele mesmo, como em todo aplicativo. */
function certificado(privada, nome, agora = new Date()) {
  // Até 2049 o ano vai com dois algarismos.
  const data = (d) => { const t = d.toISOString().replace(/[-:T]|\.\d+/g, ''); return d.getUTCFullYear() < 2050 ? der(0x17, Buffer.from(t.slice(2))) : der(0x18, Buffer.from(t)); };
  const fim = new Date(agora); fim.setFullYear(fim.getFullYear() + 50);
  const serie = randomBytes(16); serie[0] = (serie[0] & 0x7f) | 0x40;
  const corpo = der(0x30, der(0xa0, der(0x02, Buffer.from([2]))), der(0x02, serie), SHA256_COM_RSA, nomeComum(nome), der(0x30, data(agora), data(fim)), nomeComum(nome), createPublicKey(privada).export({ type: 'spki', format: 'der' }));
  return der(0x30, corpo, SHA256_COM_RSA, der(0x03, Buffer.from([0]), createSign('sha256').update(corpo).sign(privada)));
}

export function criarChave(nome = 'Menoli') {
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 3072 });
  const b64 = certificado(privateKey, nome).toString('base64').replace(/.{1,64}/g, '$&\n');
  return `${privateKey.export({ type: 'pkcs8', format: 'pem' })}-----BEGIN CERTIFICATE-----\n${b64}-----END CERTIFICATE-----\n`;
}

/** Onde cada parte do zip começa. A assinatura antiga, se tiver, fica de fora. */
function partes(apk) {
  let fim = -1;
  for (let i = apk.length - 22; i >= Math.max(0, apk.length - 22 - 0xffff); i--) if (apk.readUInt32LE(i) === 0x06054b50 && i + 22 + apk.readUInt16LE(i + 20) === apk.length) { fim = i; break; }
  if (fim < 0) throw new Error('Esse arquivo não é um APK inteiro.');
  const indice = apk.readUInt32LE(fim + 16);
  if (indice + apk.readUInt32LE(fim + 12) !== fim) throw new Error('O índice desse APK não está onde deveria.');
  let conteudo = indice;
  if (apk.subarray(indice - 16, indice).toString('latin1') === MARCA) conteudo = indice - Number(apk.readBigUInt64LE(indice - 24)) - 8;
  return { conteudo: apk.subarray(0, conteudo), indice: apk.subarray(indice, fim), fim: Buffer.from(apk.subarray(fim)) };
}

function resumo(...secoes) {
  const todos = [];
  for (const s of secoes) for (let i = 0; i < s.length; i += PEDACO) { const p = s.subarray(i, i + PEDACO); todos.push(sha256(Buffer.from([0xa5]), u32(p.length), p)); }
  return sha256(Buffer.from([0x5a]), u32(todos.length), ...todos);
}

export function assinar(apk, pem) {
  const privada = createPrivateKey(pem), cert = new X509Certificate(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/.exec(pem)?.[0] ?? '');
  if (!cert.checkPrivateKey(privada)) throw new Error('A chave e o certificado desse arquivo não são do mesmo par.');
  const { conteudo, indice, fim } = partes(apk);
  // Para o resumo, o índice começa onde a assinatura começa.
  fim.writeUInt32LE(conteudo.length, 16);
  const assinado = Buffer.concat([com(com(u32(RSA_SHA256), com(resumo(conteudo, indice, fim)))), com(com(cert.raw)), com()]);
  const assinatura = createSign('sha256').update(assinado).sign(privada);
  const v2 = com(com(com(assinado), com(com(u32(RSA_SHA256), com(assinatura))), com(createPublicKey(privada).export({ type: 'spki', format: 'der' }))));
  const par = Buffer.concat([u64(v2.length + 4), u32(BLOCO_V2), v2]);
  const tamanho = u64(par.length + 24);
  const bloco = Buffer.concat([tamanho, par, tamanho, Buffer.from(MARCA, 'latin1')]);
  fim.writeUInt32LE(conteudo.length + bloco.length, 16);
  return Buffer.concat([conteudo, bloco, indice, fim]);
}

const digital = (pem) => new X509Certificate(/-----BEGIN CERTIFICATE-----[\s\S]+/.exec(pem)[0]).fingerprint256;

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [fazer, a, b, c] = process.argv.slice(2);
  if (fazer === 'criar' && a) {
    const onde = join(resolve(a), 'menoli-android.pem');
    // Trocar a chave deixaria sem atualização quem já instalou.
    if (existsSync(onde)) { console.error(`Já existe uma chave em ${onde}, e eu não troco.`); process.exit(1); }
    mkdirSync(resolve(a), { recursive: true });
    const pem = criarChave();
    writeFileSync(onde, pem, { mode: 0o600, flag: 'wx' });
    console.log(`Chave criada em ${onde}.\nDigital: ${digital(pem)}\nGuarde uma cópia fora deste computador. Sem ela, quem instalou não recebe mais atualização.`);
  } else if (fazer === 'assinar' && a && b && c) {
    const pem = readFileSync(a, 'utf8');
    writeFileSync(c, assinar(readFileSync(b), pem));
    console.log(`Assinado: ${c}\nDigital: ${digital(pem)}`);
  } else {
    console.error('Use: assinar-apk.mjs criar <pasta>, ou assinar-apk.mjs assinar <chave.pem> <de.apk> <para.apk>');
    process.exit(1);
  }
}
