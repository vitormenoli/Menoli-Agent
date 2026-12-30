import { esquema } from '../esquema';
import { caminhosDaLembranca, diaFalado, MAX_TEXTO, palavrasDe, temSegredo, TIPOS_DE_LEMBRANCA, type Lembranca, type TipoDeLembranca } from '../lembrancas';
import { normalizar } from '../texto';
import { novoId } from '../tipos';
import { ErroFerramenta, type Ferramenta } from './registro';

/** O que só o app instalado sabe fazer com um caminho. */
export interface OlharArquivos { existe(caminho: string): Promise<boolean>; /** Guarda a lista na tela, para "abre o 1" valer. */ mostrar(caminhos: string[]): void }

/** O começo da palavra basta: "aniversário" e "aniversários". */
const temEmComum = (a: string, b: string): boolean => { const c = new Set(palavrasDe(b).map((p) => p.slice(0, 5))); return palavrasDe(a).some((p) => c.has(p.slice(0, 5))); };
const PEDIU = /\b(?:lembr|guard|memori|grav|anot|esquec|record|aprend)/;
const dizer = (l: Lembranca): string => `#${l.id}${diaFalado(l.quando) ? ` (${diaFalado(l.quando)})` : ''} ${l.texto.length > 600 ? `${l.texto.slice(0, 600)}…` : l.texto}`;

export function ferramentasDeMemoria(pc?: OlharArquivos): Ferramenta[] {
  return [
    {
      nome: 'anotar', titulo: 'Guardar nota', grupo: 'memoria', nivel: 'livre',
      descricao: 'Guarda uma nota livre, como uma ideia.',
      parametros: esquema({ texto: { type: 'string', description: 'A nota', maxLength: 4000 } }, ['texto']),
      executar: (a, { deposito, agora }) => {
        const n = { id: novoId(), texto: String(a.texto), criadaEm: agora().toISOString() };
        deposito.mudar((d) => d.notas.unshift(n));
        return { texto: 'Anotado.', resumo: n.texto, desfazer: () => { deposito.mudar((d) => { d.notas = d.notas.filter((x) => x.id !== n.id); }); return 'Apaguei a nota.'; } };
      },
    },
    {
      nome: 'ler_notas', titulo: 'Ler as notas', grupo: 'memoria', nivel: 'livre', soLeitura: true,
      descricao: 'Lê as notas guardadas. Pode filtrar por uma palavra.',
      parametros: esquema({ busca: { type: 'string', description: 'Palavra para filtrar', maxLength: 100 } }),
      executar: (a, { deposito }) => {
        const b = a.busca ? normalizar(String(a.busca)) : '';
        const n = deposito.ler().notas.filter((x) => normalizar(x.texto).includes(b)).slice(0, 10);
        return { texto: n.length ? `Suas notas: ${n.map((x) => x.texto).join('; ')}` : 'Não achei nenhuma nota.' };
      },
    },
    {
      nome: 'lembrar_fato', titulo: 'Guardar na memória', grupo: 'memoria', nivel: 'livre',
      descricao: 'Guarda na memória, para sempre, algo que vale para outras conversas: preferência, regra, decisão com o motivo, projeto, fato ou problema resolvido. Uma coisa por vez, com nomes, números e caminhos exatos. Nunca senhas nem dados bancários.',
      parametros: esquema({
        texto: { type: 'string', description: 'O que guardar, que faça sentido sozinho', maxLength: MAX_TEXTO },
        tipo: { type: 'string', description: 'Sem isto, é um fato', enum: TIPOS_DE_LEMBRANCA.filter((t) => t !== 'arquivo') },
        troca: { type: 'number', description: 'Número da lembrança antiga, se esta fica no lugar dela' },
      }, ['texto']),
      executar: (a, { deposito, agora, origem, pedido }) => {
        const texto = String(a.texto);
        if (temSegredo(texto)) throw new ErroFerramenta('Isso eu não guardo: senha e chave ficam melhor em um gerenciador de senhas.');
        const pediu = PEDIU.test(normalizar(pedido));
        if (origem === 'ia' && !deposito.ler().config.aprender && !pediu) throw new ErroFerramenta('A pessoa desligou o aprender sozinho, então só guarde quando ela pedir.');
        // Um modelo pequeno guarda até a resposta dele. Só vale o que tem a ver com o que a pessoa disse.
        if (origem === 'ia' && pedido && !pediu && !temEmComum(texto, pedido)) throw new ErroFerramenta('A pessoa não contou isso agora. Guarde só o que ela disser sobre ela, e responda ao pedido.');
        const m = deposito.lembrancas;
        const antiga = a.troca === undefined ? undefined : m.todas().find((l) => l.id === Number(a.troca) && !l.trocada && l.tipo !== 'arquivo');
        if (a.troca !== undefined && !antiga) throw new ErroFerramenta(`Não achei a lembrança #${Number(a.troca)}.`);
        const tipo = (a.tipo as TipoDeLembranca | undefined) ?? antiga?.tipo ?? (/\b(?:prefiro|gosto|odeio|detesto|adoro)\b/.test(normalizar(texto)) ? 'preferencia' : 'fato');
        const { item, repetida } = m.guardar({ texto, tipo, fixa: origem !== 'ia' || pediu, ...(antiga ? { troca: antiga.id } : {}) }, agora());
        if (repetida) return { texto: 'Isso já estava na memória.' };
        return { texto: 'Guardei na memória.', resumo: item.resumo, desfazer: () => { m.esquecer([item.id]); return 'Esqueci isso.'; } };
      },
    },
    {
      nome: 'buscar_memoria', titulo: 'Procurar na memória', grupo: 'memoria', nivel: 'livre', soLeitura: true,
      descricao: 'Procura em tudo que já foi guardado, inclusive o que não está no seu resumo. Use antes de dizer que não sabe ou não lembra. Tente de 1 a 4 palavras do assunto e, se não achar, outra palavra. Nunca invente uma lembrança.',
      parametros: esquema({ busca: { type: 'string', description: 'Palavras do assunto. Vazio mostra as mais novas', maxLength: 200 } }),
      executar: (a, { deposito, origem }) => {
        const busca = String(a.busca ?? '');
        const todas = deposito.lembrancas.todas().filter((l) => !l.trocada);
        if (!todas.length) return { texto: 'Ainda não guardei nada na memória. Diga "lembra que" e o que você quer guardar.' };
        const l = palavrasDe(busca).length ? deposito.lembrancas.buscar(busca, 8) : todas.filter((x) => x.tipo !== 'arquivo').slice(-10).reverse();
        if (!l.length) return { texto: busca ? `Não achei nada sobre "${busca.slice(0, 80)}" na memória.` : 'Por enquanto só guardei o que eu criei para você.' };
        if (origem === 'ia') return { texto: l.map((x) => `${dizer(x)}${x.trocada ? ` (antiga, vale a #${x.trocada})` : ''}`).join('\n') };
        const vale = l.filter((x) => !x.trocada);
        return { fala: vale.length === 1 ? vale[0]!.resumo : `Lembro de ${vale.length} coisas. Estão na tela.`, texto: vale.map((x) => `${diaFalado(x.quando)}: ${x.texto}`).join('\n') };
      },
    },
    {
      nome: 'ver_criados', titulo: 'Ver o que já criei', grupo: 'memoria', nivel: 'livre', soLeitura: true,
      descricao: 'Mostra os arquivos, pastas e serviços que você já fez para a pessoa, com o caminho e a data, mesmo de outras conversas. Use quando ela perguntar por algo que você criou: "cadê aquele html?".',
      parametros: esquema({ busca: { type: 'string', description: 'Nome, tipo ou assunto. Vazio mostra os últimos', maxLength: 200 } }),
      executar: async (a, { deposito }) => {
        const busca = String(a.busca ?? '');
        const achados = deposito.lembrancas.criados(busca).slice(0, 10);
        if (!achados.length) return { texto: busca && deposito.lembrancas.criados().length ? `Não lembro de ter criado algo assim. Diga "o que você já criou?" para ver tudo.` : 'Ainda não criei nenhum arquivo por aqui.' };
        const itens = await Promise.all(achados.map(async (l) => {
          const caminhos = caminhosDaLembranca(l);
          let agora: string | null = null;
          if (pc) for (const c of caminhos) if (await pc.existe(c)) { agora = c; break; }
          return { l, caminho: agora ?? caminhos[0] ?? '', existe: !pc || agora !== null };
        }));
        const la = itens.filter((x) => x.existe);
        const lista = [...la, ...itens.filter((x) => !x.existe)];
        pc?.mostrar(lista.map((x) => x.caminho));
        const texto = lista.map((x, i) => `${i + 1}. ${x.l.titulo}\n${x.caminho}\n${diaFalado(x.l.quando)}${/^Pedido: (.+)$/m.exec(x.l.texto)?.[1] ? `, pedido: "${/^Pedido: (.+)$/m.exec(x.l.texto)![1]}"` : ''}${x.existe ? '' : '\nNão está mais nesse lugar.'}`).join('\n\n');
        const um = lista.length === 1 ? lista[0]! : null;
        const fala = um ? (um.existe ? `Criei ${um.l.titulo} em ${diaFalado(um.l.quando)}. O caminho está na tela. Quer que eu abra?` : `Criei ${um.l.titulo}, mas ele não está mais onde eu deixei.`) : `Achei ${lista.length}. A lista está na tela. Qual eu abro?`;
        return { fala, resumo: `${lista.length} na lista`, texto: `${texto}${la.length ? '\n\nPara abrir, diga "abre o 1".' : ''}` };
      },
    },
    {
      nome: 'esquecer_fato', titulo: 'Esquecer da memória', grupo: 'memoria', nivel: 'livre',
      descricao: 'Apaga da memória, de vez, pelo número ou pelo texto. Só quando a pessoa pedir.',
      parametros: esquema({ texto: { type: 'string', description: 'O número, como "#12", ou parte do texto', maxLength: 300 } }, ['texto']),
      executar: (a, { deposito }) => {
        const m = deposito.lembrancas;
        const n = /^#(\d+)$/.exec(String(a.texto).trim());
        const b = normalizar(String(a.texto)).trim();
        const fora = b ? m.todas().filter((l) => (n ? l.id === Number(n[1]) : normalizar(`${l.titulo}\n${l.texto}`).includes(b))) : [];
        if (!fora.length) throw new ErroFerramenta('Não tenho nada assim na memória.');
        if (fora.length > 5) throw new ErroFerramenta(`Tenho ${fora.length} lembranças com isso. Diga um pedaço maior, para eu não esquecer o que não devia.`);
        const saiu = m.esquecer(fora.map((l) => l.id));
        return { texto: 'Esqueci.', resumo: saiu.map((l) => l.titulo).join('; '), desfazer: () => { m.devolver(saiu); return 'Voltou para a memória.'; } };
      },
    },
  ];
}
