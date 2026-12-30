import { randomInt } from 'node:crypto';

export default {
  ferramentas: [
    {
      nome: 'moeda',
      titulo: 'Cara ou coroa',
      descricao: 'Joga uma moeda.',
      nivel: 'livre',
      soLeitura: true,
      frases: ['cara ou coroa', 'joga uma moeda', 'jogue uma moeda'],
      executar: () => ({ texto: randomInt(2) ? 'Deu cara.' : 'Deu coroa.', externo: false }),
    },
    {
      nome: 'dado',
      titulo: 'Jogar dado',
      descricao: 'Joga um dado de seis lados.',
      nivel: 'livre',
      soLeitura: true,
      frases: ['joga um dado', 'jogue um dado', 'rola um dado'],
      executar: () => ({ texto: `Deu ${randomInt(1, 7)}.`, externo: false }),
    },
    {
      nome: 'escolher',
      titulo: 'Sortear entre opções',
      descricao: 'Sorteia uma entre várias opções.',
      nivel: 'livre',
      soLeitura: true,
      parametros: {
        properties: { opcoes: { type: 'string', description: 'Opções separadas por vírgula', maxLength: 1000 } },
        required: ['opcoes'],
      },
      frases: ['sorteia entre {opcoes}', 'escolhe entre {opcoes}'],
      executar: ({ opcoes }) => {
        const lista = String(opcoes).split(/,|\s+(?:e|ou)\s+/).map((x) => x.trim()).filter(Boolean);
        return { texto: lista.length > 1 ? `Eu fico com ${lista[randomInt(lista.length)]}.` : 'Preciso de pelo menos duas opções.', externo: false };
      },
    },
  ],
};
