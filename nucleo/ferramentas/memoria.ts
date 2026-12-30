import { esquema } from '../esquema';
import { normalizar } from '../texto';
import { novoId } from '../tipos';
import { ErroFerramenta, type Ferramenta } from './registro';

export function ferramentasDeMemoria(): Ferramenta[] {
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
      descricao: 'Guarda um fato duradouro sobre a pessoa ou uma preferência, para usar em conversas futuras. Só quando ela pedir. Nunca senhas nem dados bancários.',
      parametros: esquema({ texto: { type: 'string', description: 'O fato, em uma frase', maxLength: 300 } }, ['texto']),
      executar: (a, { deposito, agora }) => {
        const t = String(a.texto);
        if (/\b(?:senha|password|cvv|token|api[ _-]?key|chave (?:de api|pix))\b/i.test(t)) throw new ErroFerramenta('Isso eu não guardo: senha e chave ficam melhor em um gerenciador de senhas.');
        const f = { id: novoId(), texto: t, criadoEm: agora().toISOString() };
        deposito.mudar((d) => { d.fatos.push(f); d.fatos = d.fatos.slice(-100); });
        return { texto: 'Guardei na memória.', resumo: t, desfazer: () => { deposito.mudar((d) => { d.fatos = d.fatos.filter((x) => x.id !== f.id); }); return 'Esqueci isso.'; } };
      },
    },
    {
      nome: 'esquecer_fato', titulo: 'Esquecer da memória', grupo: 'memoria', nivel: 'livre',
      descricao: 'Apaga da memória os fatos que contêm o texto.',
      parametros: esquema({ texto: { type: 'string', description: 'Parte do fato', maxLength: 300 } }, ['texto']),
      executar: (a, { deposito }) => {
        const b = normalizar(String(a.texto));
        const fora = deposito.ler().fatos.filter((f) => normalizar(f.texto).includes(b));
        if (!fora.length) throw new ErroFerramenta('Não tenho nada assim na memória.');
        deposito.mudar((d) => { d.fatos = d.fatos.filter((f) => !fora.includes(f)); });
        return { texto: 'Esqueci.', resumo: fora.map((f) => f.texto).join('; '), desfazer: () => { deposito.mudar((d) => d.fatos.push(...fora)); return 'Voltou para a memória.'; } };
      },
    },
  ];
}
