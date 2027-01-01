import { lstat, open, opendir, stat } from 'node:fs/promises';
import { basename, join, relative, sep } from 'node:path';
import { esquema, type Args } from '../../nucleo/esquema';
import { ErroFerramenta, type Ferramenta } from '../../nucleo/ferramentas/registro';
import { lerDeUmaVez } from '../deUmaVez';
import type { Acesso, Lugares } from '../lugares';
import { Commit } from '../commit';
import { Mudancas, type QualMudanca } from '../mudancas';
import { guardaSegredo } from '../segredo';
import { PULAR } from './arquivos';
import { tamanho } from './mexer';

const PRAZO_MS = 8000;
const MAX_ACHADOS = 60;
const MAX_TRECHO = 200;
const MAX_ARQUIVO = 2_000_000;
const MAX_CORINGAS = 10;
/** O que um build gera de novo só atrapalha a procura. */
const GERADAS = new Set(['dist', 'build', 'out', 'target', 'coverage', 'vendor', 'bower_components']);

/** "src/**\/*.{ts,tsx}" em expressão regular. Sem barra, vale em qualquer pasta. */
export function padraoParaRegex(padrao: string): RegExp {
  const p = padrao.trim().replace(/\\/g, '/').replace(/^\.?\/+/, '');
  if (!p) throw new ErroFerramenta('Faltou o padrão, como *.ts ou src/**/*.css.');
  // Muito asterisco junto faz a comparação levar uma eternidade.
  if ((p.match(/\*+/g)?.length ?? 0) > MAX_CORINGAS) throw new ErroFerramenta('Esse padrão tem asteriscos demais.');
  let r = p.includes('/') ? '' : '(?:.*/)?';
  let chave = false;
  for (let i = 0; i < p.length; i++) {
    const c = p[i]!;
    if (c === '*') {
      const n = /^\*+/.exec(p.slice(i))![0].length;
      if (n > 1 && p[i + n] === '/') { r += '(?:.*/)?'; i += n; } else { r += n > 1 ? '.*' : '[^/]*'; i += n - 1; }
    } else if (c === '?') r += '[^/]';
    else if (c === '{' && !chave && p.indexOf('}', i) > 0) { r += '(?:'; chave = true; }
    else if (c === '}' && chave) { r += ')'; chave = false; }
    else if (c === ',' && chave) r += '|';
    else r += c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${r}$`, 'i');
}

/** O texto do arquivo, ou nulo se é grande demais ou não é texto. */
async function textoCurto(caminho: string): Promise<string | null> {
  const f = await open(caminho, 'r');
  try {
    const { size } = await f.stat();
    if (!size || size > MAX_ARQUIVO) return null;
    const { buffer, bytesRead } = await f.read(Buffer.alloc(size), 0, size, 0);
    const b = buffer.subarray(0, bytesRead);
    return b.subarray(0, 8000).includes(0) ? null : b.toString('utf8');
  } finally { await f.close(); }
}

const PERIODOS = ['hoje', 'ontem', 'semana', 'mes'];
const FALA_PERIODO: Record<string, string> = { hoje: 'hoje', ontem: 'ontem', semana: 'nos últimos 7 dias', mes: 'nos últimos 30 dias' };
/** De quando até quando, em ms. Ontem é só ontem. */
export function lerPeriodoDosArquivos(qual: string, agora: Date): [number, number] {
  const dia = (n: number) => new Date(agora.getFullYear(), agora.getMonth(), agora.getDate() - n).getTime();
  return qual === 'ontem' ? [dia(1), dia(0)] : [dia(qual === 'semana' ? 6 : qual === 'mes' ? 29 : 0), Infinity];
}

export function ferramentasDeCodigo(lugares: Lugares): Ferramenta[] {
  const pastaDe = async (a: Args, acesso: Acesso): Promise<string> => {
    if (!a.pasta) throw new ErroFerramenta('Faltou a pasta do projeto.');
    const { caminho, existe } = await lugares.conferir(String(a.pasta), acesso);
    if (!existe || !(await stat(caminho)).isDirectory()) throw new ErroFerramenta(`Não achei a pasta ${caminho}.`);
    return caminho;
  };
  /** Todos os arquivos da pasta, menos os de senha, os gerados e o que é do sistema. */
  async function* andar(raiz: string, sinal: AbortSignal, parou: () => void): AsyncGenerator<{ caminho: string; nome: string }> {
    const fim = Date.now() + PRAZO_MS;
    const fila = [raiz];
    for (let p = fila.shift(); p !== undefined; p = fila.shift()) {
      try {
        for await (const e of await opendir(p)) {
          if (sinal.aborted || Date.now() > fim) return parou();
          if (e.isSymbolicLink()) continue;
          const caminho = join(p, e.name);
          if (e.isDirectory()) {
            const n = e.name.toLowerCase();
            if (!n.startsWith('.') && !PULAR.has(n) && !GERADAS.has(n) && !lugares.fechado(caminho)) fila.push(caminho);
          } else if (e.isFile() && !guardaSegredo(caminho)) yield { caminho, nome: relative(raiz, caminho).split(sep).join('/') };
        }
      } catch { /* sem permissão ou sumiu no meio */ }
    }
  }
  const pasta = { type: 'string' as const, description: 'Caminho completo da pasta do projeto', maxLength: 1000 };
  const aviso = (completo: boolean) => (completo ? '' : '\n(Parei no limite, então pode ter mais.)');

  return [
    {
      nome: 'achar_por_padrao', titulo: 'Achar arquivos por padrão', grupo: 'arquivos', nivel: 'livre', soLeitura: true,
      descricao: 'Lista os arquivos de uma pasta e das de dentro que combinam com um padrão, como *.ts, src/**/*.css ou {package,tsconfig}.json. Para conhecer um projeto de código.',
      parametros: esquema({ padrao: { type: 'string', description: 'O padrão, com * e **', maxLength: 200 }, pasta }, ['padrao', 'pasta']),
      executar: async (a, { deposito, sinal }) => {
        const raiz = await pastaDe(a, deposito.ler().config);
        const regex = padraoParaRegex(String(a.padrao));
        const achados: string[] = [];
        let completo = true;
        for await (const x of andar(raiz, sinal, () => { completo = false; })) {
          if (!regex.test(x.nome)) continue;
          if (achados.length >= MAX_ACHADOS * 3) { completo = false; break; }
          achados.push(x.nome);
        }
        if (!achados.length) return { texto: `Nenhum arquivo combina com ${String(a.padrao)}.${aviso(completo)}` };
        return { externo: true, resumo: `${achados.length} em ${basename(raiz) || raiz}`, fala: `Achei ${achados.length === 1 ? '1 arquivo' : `${achados.length} arquivos`}.`, texto: `Em ${raiz}:\n${achados.sort().join('\n')}${aviso(completo)}` };
      },
    },
    {
      nome: 'arquivos_recentes', titulo: 'Ver o que mudou nos arquivos', grupo: 'arquivos', nivel: 'livre', soLeitura: true,
      descricao: 'Mostra os arquivos criados, baixados ou mudados hoje, ontem, na semana ou no mês, em uma pasta e nas de dentro.',
      parametros: esquema({ pasta: { ...pasta, description: 'Nome ou caminho da pasta' }, periodo: { type: 'string', description: 'Padrão: hoje', enum: PERIODOS } }, ['pasta']),
      executar: async (a, { deposito, sinal, agora }) => {
        const acesso = deposito.ler().config;
        const raiz = await pastaDe(a, acesso).catch(async (e: unknown) => { const achada = await lugares.pastaPeloNome(String(a.pasta), acesso); if (achada) return achada; throw e; });
        const hora = agora();
        const periodo = String(a.periodo ?? 'hoje');
        const [de, ate] = lerPeriodoDosArquivos(periodo, hora);
        const achados: Array<{ nome: string; quando: number; bytes: number }> = [];
        let completo = true;
        for await (const x of andar(raiz, sinal, () => { completo = false; })) {
          const s = await lstat(x.caminho).catch(() => null);
          // Um arquivo copiado ou baixado pode trazer a data antiga: o que conta é quando chegou aqui.
          const quando = s ? Math.max(s.mtimeMs, s.birthtimeMs) : 0;
          if (s && quando >= de && quando < ate) achados.push({ nome: x.nome, quando, bytes: s.size });
        }
        const onde = basename(raiz) || raiz;
        const fala = FALA_PERIODO[periodo]!;
        if (!achados.length) return { texto: `Nenhum arquivo mudou ${fala} em ${onde}.${aviso(completo)}` };
        achados.sort((x, y) => y.quando - x.quando);
        const cabeca = `${achados.length === 1 ? '1 arquivo mudou' : `${achados.length} arquivos mudaram`} ${fala} em ${onde}.`;
        const doDia = periodo === 'hoje' || periodo === 'ontem';
        const data = (ms: number) => new Date(ms).toLocaleString('pt-BR', { ...(doDia ? {} : { day: '2-digit', month: '2-digit' }), hour: '2-digit', minute: '2-digit' });
        return {
          externo: true, resumo: raiz, fala: `${cabeca} ${achados.length === 1 ? 'É' : 'O mais novo é'} ${basename(achados[0]!.nome)}.`,
          texto: `${cabeca}\n${achados.slice(0, MAX_ACHADOS).map((x) => `${data(x.quando)}  ${x.nome} (${tamanho(x.bytes)})`).join('\n')}${achados.length > MAX_ACHADOS ? `\ne mais ${achados.length - MAX_ACHADOS}` : ''}${aviso(completo)}`,
        };
      },
    },
    {
      nome: 'ver_mudancas', titulo: 'Ver o que mudou no código', grupo: 'arquivos', nivel: 'confirmar', nivelMinimo: 'confirmar', soLeitura: true, sigilosa: true, autonoma: 'sempre', naPasta: true,
      descricao: 'Mostra o que mudou no código de um projeto com Git, linha por linha: o que está sem commit, o último commit ou a branch inteira. Só lê. Para revisar código, explicar uma mudança ou escrever a mensagem de um commit.',
      parametros: esquema({
        pasta, qual: { type: 'string', description: 'agora: sem commit ainda (padrão). commit: o último commit. branch: tudo que a branch mudou', enum: ['agora', 'commit', 'branch'] },
        outra: { type: 'string', description: 'Nome de outra branch, para ver o que ela tem a mais', maxLength: 200 },
        arquivo: { type: 'string', description: 'Só este arquivo, como veio na lista', maxLength: 1000 },
      }),
      deUmaVez: async (a, c, trabalho) => lerDeUmaVez(await pastaDe(a, c), trabalho),
      detalhe: async (a, c) => `${a.arquivo ? `${String(a.arquivo)}\nem ` : ''}${await pastaDe(a, c)}`,
      executar: async (a, { deposito, sinal }) => {
        const raiz = await pastaDe(a, deposito.ler().config);
        const r = await (await Mudancas.abrir(raiz, sinal)).ver((a.qual ?? 'agora') as QualMudanca, a.arquivo ? String(a.arquivo) : undefined, a.outra ? String(a.outra) : undefined);
        const fala = r.quantos ? `${r.quantos === 1 ? '1 arquivo mudou' : `${r.quantos} arquivos mudaram`}.` : 'Nada mudou.';
        return { externo: true, resumo: `${basename(raiz) || raiz}: ${fala.toLowerCase()}`, fala, texto: r.texto };
      },
    },
    {
      nome: 'gravar_commit', titulo: 'Gravar um commit', grupo: 'arquivos', nivel: 'confirmar', nivelMinimo: 'confirmar', naPasta: true,
      descricao: 'Grava um commit no Git do projeto, só neste computador: não envia nada. Veja antes com ver_mudancas.',
      parametros: esquema({
        mensagem: { type: 'string', description: 'A mensagem inteira. Se precisar explicar, pule uma linha depois da primeira', maxLength: 4000 },
        arquivos: { type: 'string', description: 'Os que entram, um por linha, com os nomes de ver_mudancas. Vazio só quando já há arquivos preparados', maxLength: 30_000 },
        pasta,
      }, ['mensagem']),
      detalhe: async (a, c) => (await Commit.preparar(await pastaDe(a, c), String(a.mensagem), String(a.arquivos ?? ''), AbortSignal.timeout(30_000))).detalhe,
      botao: () => 'Gravar o commit',
      // Tem volta e não sai do computador: com "Permitir tudo", vai direto.
      exige: () => 'Confira a mensagem e os arquivos.',
      executar: async (a, { deposito, sinal }) => {
        const c = await Commit.preparar(await pastaDe(a, deposito.ler().config), String(a.mensagem), String(a.arquivos ?? ''), sinal);
        const { numero, desfazer } = await c.gravar();
        const quantos = c.arquivos.length === 1 ? '1 arquivo' : `${c.arquivos.length} arquivos`;
        return { texto: [`Gravei o commit ${numero}, com ${quantos}: ${c.mensagem.split('\n')[0]}`, ...c.avisos.map((x) => x.replace('não vai rodar', 'não rodou').replace('vai sem', 'foi sem'))].join('\n'), fala: `Gravei o commit, com ${quantos}.`, resumo: `${numero} ${c.mensagem.split('\n')[0]!.slice(0, 120)}`, desfazer };
      },
    },
    {
      nome: 'procurar_texto', titulo: 'Procurar texto dentro dos arquivos', grupo: 'arquivos', nivel: 'confirmar', nivelMinimo: 'confirmar', soLeitura: true, sigilosa: true, autonoma: 'sempre',
      descricao: 'Procura um texto exato dentro dos arquivos de uma pasta e devolve arquivo, linha e o trecho. Para código.',
      parametros: esquema({
        texto: { type: 'string', description: 'O texto exato, sem diferença entre maiúscula e minúscula', maxLength: 300 }, pasta,
        arquivos: { type: 'string', description: 'Só nos que combinam com este padrão, como *.ts', maxLength: 200 },
      }, ['texto', 'pasta']),
      deUmaVez: async (a, c, trabalho) => lerDeUmaVez(await pastaDe(a, c), trabalho),
      detalhe: async (a, c) => `"${String(a.texto)}"\nnos arquivos ${a.arquivos ? `${String(a.arquivos)} ` : ''}de ${await pastaDe(a, c)}`,
      executar: async (a, { deposito, sinal }) => {
        const raiz = await pastaDe(a, deposito.ler().config);
        const regex = a.arquivos ? padraoParaRegex(String(a.arquivos)) : null;
        const alvo = String(a.texto).toLowerCase();
        const achados: string[] = [];
        const onde = new Set<string>();
        let completo = true;
        procura: for await (const x of andar(raiz, sinal, () => { completo = false; })) {
          if (regex && !regex.test(x.nome)) continue;
          const t = await textoCurto(x.caminho).catch(() => null);
          if (!t?.toLowerCase().includes(alvo)) continue;
          for (const [i, linha] of t.split('\n').entries()) {
            const em = linha.toLowerCase().indexOf(alvo);
            if (em < 0) continue;
            if (achados.length >= MAX_ACHADOS) { completo = false; break procura; }
            onde.add(x.nome);
            // Em código minificado, a linha é o arquivo inteiro.
            const ini = linha.length > MAX_TRECHO ? Math.max(0, em - 60) : 0;
            achados.push(`${x.nome}:${i + 1}: ${linha.slice(ini, ini + MAX_TRECHO).trim()}`);
          }
        }
        if (!achados.length) return { texto: `Não achei "${String(a.texto)}" nessa pasta.${aviso(completo)}` };
        return { externo: true, resumo: `"${String(a.texto).slice(0, 60)}" em ${onde.size === 1 ? '1 arquivo' : `${onde.size} arquivos`}`, fala: `Achei em ${onde.size === 1 ? '1 arquivo' : `${onde.size} arquivos`}.`, texto: `Em ${raiz}:\n${achados.join('\n')}${aviso(completo)}` };
      },
    },
  ];
}
