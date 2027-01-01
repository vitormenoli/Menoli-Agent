import type { Args } from './esquema';

/** Algo que a pessoa não costuma querer fora do PC. `pista` ajuda a reconhecer, sem repetir o valor inteiro. */
export interface Achado { tipo: 'cartao' | 'cpf' | 'chave' | 'senha'; valor: string; pista: string }

const CHAVE = /\b(?:sk|pk|rk|gsk|xai|nvapi|tvly)[-_][A-Za-z0-9_-]{16,300}|\bgh[pousr]_[A-Za-z0-9]{20,255}|\bgithub_pat_\w{20,255}|\bglpat-[\w-]{16,100}|\bAIza[\w-]{30,60}|\bA(?:KIA|SIA)[A-Z0-9]{16}\b|\bxox[a-z]-[\w-]{10,200}|\bhf_[A-Za-z0-9]{20,100}|\beyJ[\w-]{10,2000}\.[\w-]{10,4000}(?:\.[\w-]{1,1000})?|-----BEGIN [A-Z ]{0,30}PRIVATE KEY-----/g;
const NUMERO_DE_CARTAO = /(?<![\d.,-])\d(?:[ -]?\d){14,15}(?![\d-]|[.,]\d)/g;
/** Visa, Mastercard, Amex, Elo e Hipercard. Sem isto, um número de pedido com 16 dígitos viraria cartão. */
const BANDEIRA = /^(?:4\d{15}|5[1-5]\d{14}|2(?:2[2-9]|[3-6]\d|7[01])\d{13}|2720\d{12}|3[47]\d{13}|(?:606282|636368|636297|627780|504175|65\d{4}|50[69]\d{3})\d{10})$/;
const CPF = /(?<![\d.-])(?:\d{3}\.\d{3}\.\d{3}-\d{2}|\d{11})(?![\d-]|\.\d)/g;
const FALA_CPF = /\bcpf\b[^\d\n]{0,20}$/i;
const ROTULO_DE_SENHA = /(?<![\p{L}\d])(?:senha|password|passwd|pwd|passphrase|client[ _-]?secret|api[ _-]?key|secret[ _-]?key|access[ _-]?token|chave (?:de |da )?(?:api|acesso))["']?\s{0,3}(?:[:=]|(?:é|e|is)\s)\s{0,3}["'`]?([^\s"'`,;<>{}()]{4,200})/giu;
const CAMPO_DE_SENHA = /^(?:senha|password|passwd|pwd|passphrase|(?:client|app)?[ _-]?secret|api[ _-]?key|secret[ _-]?key|access[ _-]?token|private[ _-]?key)$/i;
/** Um exemplo, uma variável ou um valor já escondido não é segredo. */
const DE_EXEMPLO = /^(?:\$|%|process\.|env\.|os\.|import\.)|^[*•x.…_-]+$|\[chave\]|(?:sua|your|minha|my)[-_ ]?(?:senha|chave|key|password|token|secret)|(?:example|exemplo|placeholder|changeme)/i;

const digitos = (t: string): string => t.replace(/\D/g, '');

function fechaLuhn(d: string): boolean {
  let soma = 0;
  for (let i = 0; i < d.length; i++) { let x = Number(d[d.length - 1 - i]); if (i % 2) { x *= 2; if (x > 9) x -= 9; } soma += x; }
  return soma % 10 === 0;
}

function cpfCerto(d: string): boolean {
  if (/^(\d)\1+$/.test(d)) return false;
  const conta = (n: number): number => { let s = 0; for (let i = 0; i < n; i++) s += Number(d[i]) * (n + 1 - i); return ((s * 10) % 11) % 10; };
  return conta(9) === Number(d[9]) && conta(10) === Number(d[10]);
}

/** Uma palavra comum depois de "senha:" é conversa: "senha: esqueci de novo". */
const pareceValor = (v: string): boolean => !DE_EXEMPLO.test(v) && !/^https?:\/\//i.test(v) && /[\d!@#$%&*+=?^~]/.test(v.replace(/[.!?]+$/, ''));

/** Cartão, CPF, chave e senha que aparecem em um texto. */
export function acharSigilo(texto: string): Achado[] {
  const saida: Achado[] = [];
  for (const [v] of texto.matchAll(CHAVE)) if (!DE_EXEMPLO.test(v) && (/\d/.test(v) || v.startsWith('-----'))) saida.push({ tipo: 'chave', valor: v, pista: v.startsWith('-----') ? '' : `começa com ${v.slice(0, 4)}` });
  for (const [v] of texto.matchAll(NUMERO_DE_CARTAO)) { const d = digitos(v); if (BANDEIRA.test(d) && fechaLuhn(d)) saida.push({ tipo: 'cartao', valor: v, pista: `final ${d.slice(-4)}` }); }
  for (const m of texto.matchAll(CPF)) {
    // Onze dígitos seguidos também são um telefone com DDD: só conta se o texto disser que é CPF.
    if (!m[0].includes('.') && !FALA_CPF.test(texto.slice(Math.max(0, m.index - 30), m.index))) continue;
    const d = digitos(m[0]);
    if (cpfCerto(d)) saida.push({ tipo: 'cpf', valor: m[0], pista: `final ${d.slice(-2)}` });
  }
  for (const m of texto.matchAll(ROTULO_DE_SENHA)) if (pareceValor(m[1]!) && !saida.some((x) => x.valor.includes(m[1]!) || m[1]!.includes(x.valor))) saida.push({ tipo: 'senha', valor: m[1]!, pista: '' });
  return saida;
}

const MAX_FUNDO = 12;

/** O mesmo, em tudo que vai em um pedido, até dentro de listas e campos. */
export function sigiloNosDados(dados: unknown, campo = '', fundo = 0): Achado[] {
  if (typeof dados === 'number') return acharSigilo(`${campo} ${dados}`);
  if (typeof dados === 'string') {
    const achou = acharSigilo(/^cpf$/i.test(campo) ? `cpf ${dados}` : dados);
    return achou.length || !CAMPO_DE_SENHA.test(campo) || dados.length < 4 || DE_EXEMPLO.test(dados) ? achou : [{ tipo: 'senha', valor: dados, pista: '' }];
  }
  if (!dados || typeof dados !== 'object' || fundo > MAX_FUNDO) return [];
  return Array.isArray(dados) ? dados.flatMap((x) => sigiloNosDados(x, campo, fundo + 1)) : Object.entries(dados).flatMap(([n, v]) => sigiloNosDados(v, n, fundo + 1));
}

/** Os argumentos de um conector chegam como um JSON em `dados`. */
export function sigiloNosArgs(args: Args): Achado[] {
  if (typeof args.dados !== 'string') return sigiloNosDados(args);
  const { dados, ...resto } = args;
  let de: unknown = dados;
  try { de = JSON.parse(dados); } catch { /* Não era JSON: vale como texto. */ }
  return [...sigiloNosDados(de), ...sigiloNosDados(resto)];
}

/** O que a pessoa escreveu neste pedido ela já sabe que vai. */
export function naoDitos(achados: readonly Achado[], pedido: string): Achado[] {
  const numeros = digitos(pedido);
  return achados.filter((x) => !pedido.includes(x.valor) && !((x.tipo === 'cartao' || x.tipo === 'cpf') && numeros.includes(digitos(x.valor))));
}

const NOMES: Record<Achado['tipo'], [um: string, varios: string]> = { cartao: ['um número de cartão', 'números de cartão'], cpf: ['um CPF', 'CPFs'], chave: ['uma chave de acesso', 'chaves de acesso'], senha: ['uma senha', 'senhas'] };

/** "um número de cartão (final 4242) e uma senha" */
export function falarAchados(achados: readonly Achado[]): string {
  const partes = (Object.keys(NOMES) as Array<Achado['tipo']>).flatMap((t) => {
    const l = new Map(achados.filter((x) => x.tipo === t).map((x) => [x.valor, x.pista]));
    if (!l.size) return [];
    const pista = l.size === 1 ? [...l.values()][0] : '';
    return [`${l.size === 1 ? NOMES[t][0] : `${l.size} ${NOMES[t][1]}`}${pista ? ` (${pista})` : ''}`];
  });
  return partes.length > 1 ? `${partes.slice(0, -1).join(', ')} e ${partes.at(-1)}` : partes[0] ?? '';
}
