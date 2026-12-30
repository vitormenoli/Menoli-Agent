import { esquema } from '../esquema';
import { acharForma, FORMAS, lerPecas, MAX_DESENHOS, MAX_PECAS, TAMANHO_DO_TEXTO } from '../formas';
import { normalizar } from '../texto';
import { novoId, type Config, type Dados, type Desenho } from '../tipos';
import { ErroFerramenta, type Ferramenta } from './registro';

const usar = (c: Config, id: string): void => { if (id === 'personagem') c.corpo = 'avatar'; else { c.corpo = 'nucleo'; c.forma = id; } };
const atual = (d: Readonly<Dados>): string => (d.config.corpo === 'avatar' ? 'personagem' : d.config.forma);

const COMO = `Escreva uma peça por linha, até ${MAX_PECAS}. Eixos: x para a direita, y para cima, z para quem olha. O desenho todo cabe entre -2 e 2 e fica de frente.
esfera|caixa|cilindro|cone|anel x y z largura altura fundo [giroX giroY giroZ em graus]
linha x1 y1 z1 x2 y2 z2 grossura
No fim da linha pode ter: #rrggbb (sem cor, usa a do tema), brilho (olhos e detalhes), espelho (repete do outro lado, trocando o sinal de x). Cone aponta para cima; no anel, o fundo é a grossura.
Exemplo, uma coruja: esfera 0 0 0 1.6 2 1.3; esfera -0.35 0.5 0.6 0.5 0.5 0.15 brilho espelho; cone 0 0.25 0.75 0.18 0.3 0.18 180 0 0 #ffb347; cone -0.5 1.05 0 0.3 0.5 0.2 0 0 20 espelho; caixa -0.85 -0.1 0 0.2 1.2 0.8 0 0 -8 espelho
Use de 8 a 30 peças, com as partes que fazem a pessoa reconhecer a figura.`;

/** A forma do assistente na tela. Só muda aparência, então fica livre e dá para desfazer. */
export function ferramentasDeForma(): Ferramenta[] {
  return [
    {
      nome: 'ver_formas', titulo: 'Ver as formas', grupo: 'ajustes', nivel: 'livre', soLeitura: true,
      descricao: 'Lista as formas que você sabe tomar na tela e os desenhos que já fez de si mesmo.', parametros: esquema(),
      executar: (_a, { deposito }) => {
        const d = deposito.ler();
        const nomes = [...FORMAS.map((f) => f.nome), ...d.desenhos.map((x) => x.nome)];
        const agora = nomes[[...FORMAS, ...d.desenhos].findIndex((x) => x.id === atual(d))] ?? 'Esfera';
        return { texto: `Agora: ${agora}. Posso virar: ${nomes.join(', ')}. Também posso me desenhar como a pessoa pedir.`, fala: `Posso virar ${nomes.length} coisas, como galáxia, DNA, gato e foguete. Se quiser outra, é só pedir que eu me desenho.` };
      },
    },
    {
      nome: 'mudar_forma', titulo: 'Mudar de forma', grupo: 'ajustes', nivel: 'livre',
      descricao: `Troca a forma do seu corpo na tela para uma que já existe: ${FORMAS.map((f) => f.nome).join(', ')}, o nome de um desenho seu, ou "outra". Para virar qualquer outra coisa, use se_desenhar.`,
      parametros: esquema({ forma: { type: 'string', description: 'Nome da forma', maxLength: 60 } }, ['forma']),
      executar: (a, { deposito }) => {
        const d = deposito.ler();
        const antes = atual(d);
        const todas = [...FORMAS, ...d.desenhos];
        const nova = /^(?:outra|proxima|diferente|qualquer uma|surpresa)$/.test(normalizar(String(a.forma))) ? todas[(todas.findIndex((x) => x.id === antes) + 1) % todas.length]! : acharForma(String(a.forma), d.desenhos);
        if (!nova) throw new ErroFerramenta(`Não conheço a forma "${a.forma}". Para criar uma nova, use se_desenhar.`);
        if (nova.id === antes) return { texto: 'Já estou assim.' };
        deposito.mudar((x) => usar(x.config, nova.id));
        return { texto: `Pronto, virei ${nova.nome.toLowerCase() === 'dna' ? 'DNA' : nova.nome.toLowerCase()}.`, desfazer: () => { deposito.mudar((x) => usar(x.config, antes)); return 'Pronto, voltei a ser como estava.'; } };
      },
    },
    {
      nome: 'se_desenhar', titulo: 'Me desenhar', grupo: 'ajustes', nivel: 'livre',
      descricao: `Desenha o seu próprio corpo na tela, com pontos de luz, quando a pessoa pedir uma forma que não existe pronta ("vira um dragão") ou deixar você escolher. ${COMO}`,
      parametros: esquema({ nome: { type: 'string', description: 'O que é, em uma ou duas palavras', maxLength: 40 }, pecas: { type: 'string', description: 'As peças, uma por linha', maxLength: TAMANHO_DO_TEXTO } }, ['nome', 'pecas']),
      executar: (a, { deposito }) => {
        const nome = String(a.nome).replace(/[^\p{L}\p{N} '-]/gu, '').trim();
        if (!nome) throw new ErroFerramenta('Falta o nome do desenho.');
        const lido = lerPecas(String(a.pecas));
        if ('erro' in lido) throw new ErroFerramenta(`${lido.erro} Corrija e mande o desenho inteiro de novo.`);
        const d = deposito.ler();
        const antes = atual(d);
        const velho = d.desenhos.find((x) => normalizar(x.nome) === normalizar(nome));
        if (!velho && d.desenhos.length >= MAX_DESENHOS) throw new ErroFerramenta(`Já guardei ${MAX_DESENHOS} desenhos. Diga qual eu posso apagar.`);
        const novo: Desenho = { id: `d-${novoId()}`, nome: nome[0]!.toUpperCase() + nome.slice(1), pecas: String(a.pecas) };
        deposito.mudar((x) => { x.desenhos = [...x.desenhos.filter((y) => y.id !== velho?.id), novo]; usar(x.config, novo.id); });
        return {
          texto: `Pronto, me desenhei: ${novo.nome}. Ficou guardado nas minhas formas.`,
          desfazer: () => { deposito.mudar((x) => { x.desenhos = [...x.desenhos.filter((y) => y.id !== novo.id), ...(velho ? [velho] : [])]; if (x.config.forma === novo.id) usar(x.config, antes); }); return 'Pronto, voltei a ser como estava.'; },
        };
      },
    },
    {
      nome: 'apagar_desenho', titulo: 'Apagar um desenho meu', grupo: 'ajustes', nivel: 'livre',
      descricao: 'Tira um desenho seu da lista de formas. Só quando a pessoa pedir.', parametros: esquema({ nome: { type: 'string', description: 'Nome do desenho', maxLength: 60 } }, ['nome']),
      executar: (a, { deposito }) => {
        const d = deposito.ler();
        const alvo = d.desenhos.find((x) => x.id === a.nome) ?? d.desenhos.find((x) => x.id === acharForma(String(a.nome), d.desenhos)?.id);
        if (!alvo) throw new ErroFerramenta('Não tenho um desenho com esse nome.');
        const usava = atual(d) === alvo.id;
        deposito.mudar((x) => { x.desenhos = x.desenhos.filter((y) => y.id !== alvo.id); if (usava) usar(x.config, 'esfera'); });
        return { texto: `Apaguei o desenho ${alvo.nome}.`, desfazer: () => { deposito.mudar((x) => { x.desenhos.push(alvo); if (usava) usar(x.config, alvo.id); }); return `O desenho ${alvo.nome} voltou.`; } };
      },
    },
  ];
}
