import { stat } from 'node:fs/promises';
import { esquema, type Args } from '../../nucleo/esquema';
import { ErroFerramenta, type Ferramenta } from '../../nucleo/ferramentas/registro';
import { lerDeUmaVez } from '../deUmaVez';
import { GitHubDoGh, type GitHub } from '../github';
import type { Acesso, Lugares } from '../lugares';
import { Pr, type PedidoDePr } from '../pr';
import { verPr } from '../verPr';

/** Abrir e acompanhar um pull request, pela conta que a pessoa já abriu no programa do GitHub. */
export function ferramentasDoGitHub(lugares: Lugares, conta: () => GitHub = () => GitHubDoGh.achar()): Ferramenta[] {
  const pastaDe = async (a: Args, acesso: Acesso): Promise<string> => {
    if (!a.pasta) throw new ErroFerramenta('Faltou a pasta do projeto.');
    const { caminho, existe } = await lugares.conferir(String(a.pasta), acesso);
    if (!existe || !(await stat(caminho)).isDirectory()) throw new ErroFerramenta(`Não achei a pasta ${caminho}.`);
    return caminho;
  };
  const pasta = { type: 'string' as const, description: 'Caminho completo da pasta do projeto', maxLength: 1000 };
  /** O commit que estava no cartão. Se outro entrou enquanto a pessoa lia, ela confere de novo. */
  const vistos = new Map<string, string>();
  const chave = (raiz: string, a: Args) => JSON.stringify([raiz, a.titulo, a.descricao, a.para, a.branch, a.rascunho, a.no_meu]);
  const pedido = (a: Args): PedidoDePr => ({ titulo: String(a.titulo), corpo: String(a.descricao ?? ''), ...(a.para ? { base: String(a.para) } : {}), ...(a.branch ? { branch: String(a.branch) } : {}), rascunho: a.rascunho === true, noMeu: a.no_meu === true });

  return [
    {
      nome: 'abrir_pr', titulo: 'Abrir um pull request', grupo: 'arquivos', nivel: 'confirmar', nivelMinimo: 'confirmar', naPasta: true, sai: true,
      descricao: 'Envia a branch e abre um pull request (PR) no GitHub. Com um já aberto, envia os commits novos. Não junta. Veja antes com ver_mudancas, qual: branch.',
      parametros: esquema({
        titulo: { type: 'string', description: 'O título', maxLength: 300 },
        descricao: { type: 'string', description: 'O que muda e por quê, em Markdown', maxLength: 30_000 },
        pasta,
        branch: { type: 'string', description: 'Nome da branch nova, só se a atual é a principal', maxLength: 200 },
        para: { type: 'string', description: 'Branch de destino. Vazio é a principal', maxLength: 200 },
        rascunho: { type: 'boolean', description: 'Abre como rascunho' },
        no_meu: { type: 'boolean', description: 'Em um fork, abre nele, e não no original' },
      }, ['titulo']),
      detalhe: async (a, c) => {
        const raiz = await pastaDe(a, c);
        const pr = await Pr.preparar(raiz, pedido(a), conta(), AbortSignal.timeout(120_000));
        if (vistos.size > 50) vistos.clear();
        vistos.set(chave(raiz, a), pr.sha);
        return pr.detalhe;
      },
      botao: () => 'Enviar para o GitHub',
      exigeSempre: () => 'Isto sai do seu computador e aparece no GitHub com o seu nome.',
      executar: async (a, { deposito, sinal }) => {
        const raiz = await pastaDe(a, deposito.ler().config);
        const pr = await Pr.preparar(raiz, pedido(a), conta(), sinal);
        const visto = vistos.get(chave(raiz, a));
        vistos.delete(chave(raiz, a));
        if (visto && visto !== pr.sha) throw new ErroFerramenta('Entrou um commit novo depois que você conferiu. Peça de novo para ver o que vai.');
        const x = await pr.abrir();
        const n = pr.commits.length === 1 ? '1 commit' : `${pr.commits.length} commits`;
        return { texto: [x.novo ? `Abri o pull request #${x.numero}: ${x.titulo}` : `Enviei ${n} para o pull request #${x.numero}: ${x.titulo}`, x.url, ...pr.avisos.map((t) => t.replace('fica de fora', 'ficou de fora').replace('ficam de fora', 'ficaram de fora').replace('não vai rodar', 'não rodou'))].join('\n'), fala: x.novo ? `Abri o pull request ${x.numero}.` : `Enviei ${n} para o pull request ${x.numero}.`, resumo: `#${x.numero} ${x.titulo.slice(0, 120)}` };
      },
    },
    {
      nome: 'ver_pr', titulo: 'Ver um pull request', grupo: 'arquivos', nivel: 'confirmar', nivelMinimo: 'confirmar', soLeitura: true, sigilosa: true, autonoma: 'sempre', naPasta: true, sai: true,
      descricao: 'Mostra como está um pull request (PR) do GitHub: testes, revisões e comentários. Com teste, traz o erro dele. Só lê.',
      parametros: esquema({
        pasta, numero: { type: 'number', description: 'Vazio é o desta branch' },
        teste: { type: 'string', description: 'Nome do teste que falhou', maxLength: 200 },
      }),
      deUmaVez: async (a, c, trabalho) => lerDeUmaVez(await pastaDe(a, c), trabalho),
      detalhe: async (a, c) => `${a.numero ? `O pull request #${Math.trunc(Number(a.numero))}` : 'O pull request da branch atual'}${a.teste ? `, teste ${String(a.teste)}` : ''}\ndo projeto em ${await pastaDe(a, c)}`,
      executar: async (a, { deposito, sinal }) => {
        const numero = a.numero === undefined ? undefined : Math.trunc(Number(a.numero));
        if (numero !== undefined && !(numero > 0)) throw new ErroFerramenta('Esse número de pull request não existe.');
        return { externo: true, ...await verPr(await pastaDe(a, deposito.ler().config), { ...(numero === undefined ? {} : { numero }), ...(a.teste ? { teste: String(a.teste) } : {}) }, conta(), sinal) };
      },
    },
  ];
}
