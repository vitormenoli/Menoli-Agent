import { acharMoeda, ceu, cidadeDosFatos, emMoeda, escolherLugar, lerCidade, lerValor, type Lugar } from '../consultas';
import { diaDaSemana, lerPeriodo } from '../datas';
import { esquema } from '../esquema';
import { ErroFerramenta, type Ferramenta } from './registro';

/** Pede um JSON à internet. O endereço só leva o nome da cidade, as coordenadas dela ou o código da moeda. */
export type Pegar = (url: string, sinal: AbortSignal) => Promise<unknown>;
type Solto = Record<string, any>;

/** Até onde a previsão vai. */
const DIAS = 16;
const DIA_MS = 86_400_000;
const DESLIGADA = 'A internet está desligada para mim. Para ligar, diga "pode usar a internet".';
const g = (v: unknown): string => `${Math.round(Number(v))}`;
/** O nome vem de um serviço de fora: só letras, para nunca virar outra coisa no meio da conversa. */
const soNome = (v: unknown): string => String(v ?? '').replace(/[^\p{L}\p{M}' .-]/gu, '').trim().slice(0, 60);
const isoDoDia = (d: Date): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function ferramentasDeConsulta(d: { ligada(): boolean; pegar: Pegar }): Ferramenta[] {
  const pegar = async (quem: string, url: string, sinal: AbortSignal): Promise<Solto> => {
    try {
      const j = await d.pegar(url, sinal);
      if (j && typeof j === 'object') return j as Solto;
    } catch { if (sinal.aborted) throw new ErroFerramenta('Cancelado.'); }
    throw new ErroFerramenta(`O serviço de ${quem} não respondeu agora. Tente de novo daqui a pouco.`);
  };
  return [
    {
      nome: 'previsao_do_tempo', titulo: 'Previsão do tempo', sai: true, grupo: 'pc', nivel: 'livre', soLeitura: true,
      descricao: 'Clima agora e previsão de chuva e temperatura de uma cidade, para hoje ou até 15 dias à frente.',
      parametros: esquema({
        cidade: { type: 'string', description: 'Cidade, com estado ou país se souber. Vazio: a cidade da pessoa', maxLength: 80 },
        quando: { type: 'string', description: 'Como "amanhã", "sexta" ou "fim de semana". Vazio: hoje', maxLength: 60 },
      }),
      executar: async (a, { deposito, agora, sinal }) => {
        if (!d.ligada()) throw new ErroFerramenta(DESLIGADA);
        const h = agora();
        const quando = String(a.quando ?? '').trim();
        const periodo = lerPeriodo(quando || 'hoje', h);
        if (!periodo) throw new ErroFerramenta('Não entendi o dia. Diga, por exemplo, "amanhã" ou "fim de semana".');
        const hoje = new Date(h.getFullYear(), h.getMonth(), h.getDate());
        if (periodo.ate <= hoje) throw new ErroFerramenta('Esse dia já passou, e eu só vejo a previsão.');
        if (periodo.de.getTime() - hoje.getTime() > (DIAS - 1.5) * DIA_MS) throw new ErroFerramenta('A previsão só vai até 15 dias à frente.');
        const dita = String(a.cidade ?? '').trim() || cidadeDosFatos(deposito.ler().fatos);
        if (!dita) throw new ErroFerramenta('De qual cidade? Se você disser "lembra que eu moro em" e a cidade, eu uso sempre essa.');
        const { cidade, onde } = lerCidade(dita);
        const achadas = await pegar('previsão', `https://geocoding-api.open-meteo.com/v1/search?${new URLSearchParams({ count: '10', language: 'pt', name: cidade }).toString()}`, sinal);
        const lugares = (Array.isArray(achadas.results) ? achadas.results as Solto[] : []).map((x): Lugar => ({
          nome: soNome(x.name), regiao: soNome(x.admin1), pais: soNome(x.country), codigoDoPais: soNome(x.country_code), latitude: Number(x.latitude), longitude: Number(x.longitude), gente: Number(x.population ?? 0),
        })).filter((l) => l.nome && Number.isFinite(l.latitude) && Number.isFinite(l.longitude));
        const l = escolherLugar(lugares, cidade, onde);
        if (!l) throw new ErroFerramenta(`Não achei a cidade ${dita.slice(0, 60)}.`);
        const t = await pegar('previsão', `https://api.open-meteo.com/v1/forecast?${new URLSearchParams({
          latitude: String(l.latitude), longitude: String(l.longitude), timezone: 'auto', forecast_days: String(DIAS),
          current: 'temperature_2m,weather_code', daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max',
        }).toString()}`, sinal);
        const dias = t.daily as Solto | undefined;
        const [de, ate] = [isoDoDia(periodo.de), isoDoDia(periodo.ate)];
        const quais = (Array.isArray(dias?.time) ? dias.time as string[] : []).flatMap((x, i) => (x >= de && x < ate ? [i] : []));
        if (!dias || !quais.length) throw new ErroFerramenta('O serviço de previsão não tem esse dia.');
        const um = (i: number): string => {
          const chuva = dias.precipitation_probability_max?.[i];
          return `${ceu(dias.weather_code?.[i])}, de ${g(dias.temperature_2m_min?.[i])} a ${g(dias.temperature_2m_max?.[i])} graus${typeof chuva === 'number' ? `, ${g(chuva)}% de chance de chuva` : ''}`;
        };
        const lugar = `${l.nome}${l.codigoDoPais === 'BR' ? (l.regiao && l.regiao !== l.nome ? `, ${l.regiao}` : '') : l.pais ? `, ${l.pais}` : ''}`;
        const fontes = [{ titulo: 'Open-Meteo', endereco: 'https://open-meteo.com/' }];
        const resumo = `${lugar}, ${periodo.nome.toLowerCase()}`;
        if (quais.length > 1) {
          return { texto: [`${lugar}, ${periodo.nome.toLowerCase()}:`, ...quais.map((i) => {
            const [ano, mes, dia] = dias.time[i].split('-').map(Number) as [number, number, number];
            return `${diaDaSemana(new Date(ano, mes - 1, dia))}, ${String(dia).padStart(2, '0')}/${String(mes).padStart(2, '0')}: ${um(i)}`;
          })].join('\n'), resumo, fontes };
        }
        const ehHoje = periodo.de.getTime() === hoje.getTime();
        const ja = ehHoje && typeof t.current?.temperature_2m === 'number' ? `${g(t.current.temperature_2m)} graus agora, ${ceu(t.current.weather_code)}. ` : '';
        return { texto: `${ja ? `${lugar}: ${ja}Hoje` : resumo}: ${um(quais[0]!)}.`, resumo, fontes };
      },
    },
    {
      nome: 'cotacao', titulo: 'Cotação de moeda', sai: true, grupo: 'pc', nivel: 'livre', soLeitura: true,
      descricao: 'Preço de agora de dólar, euro, libra, peso, bitcoin e outras moedas, e conversão de um valor.',
      parametros: esquema({
        de: { type: 'string', description: 'Moeda, como "dólar" ou "USD"', maxLength: 40 },
        para: { type: 'string', description: 'Em qual moeda. Vazio: real', maxLength: 40 },
        valor: { type: 'string', description: 'Quanto converter. Vazio: 1', maxLength: 30 },
      }, ['de']),
      executar: async (a, { sinal }) => {
        if (!d.ligada()) throw new ErroFerramenta(DESLIGADA);
        const de = acharMoeda(String(a.de));
        const para = acharMoeda(String(a.para ?? '').trim() || 'real');
        if (!de || !para) throw new ErroFerramenta('Não conheço essa moeda. Sei de real, dólar, euro, libra, peso argentino, iene, yuan, franco suíço, dólar canadense, dólar australiano, bitcoin e ethereum.');
        if (de === para) throw new ErroFerramenta('As duas moedas são a mesma.');
        const valor = String(a.valor ?? '').trim() ? lerValor(String(a.valor)) : 1;
        if (valor === null) throw new ErroFerramenta('Não entendi o valor. Diga, por exemplo, "50 dólares em reais".');
        // Tudo passa pelo real, que tem par com todas elas.
        const pares = [de, para].filter((m) => m.codigo !== 'BRL').map((m) => `${m.codigo}-BRL`);
        const j = await pegar('cotação', `https://economia.awesomeapi.com.br/json/last/${pares.join(',')}`, sinal);
        const emReal = (codigo: string): number => (codigo === 'BRL' ? 1 : Number(j[`${codigo}BRL`]?.bid));
        const total = (valor * emReal(de.codigo)) / emReal(para.codigo);
        if (!Number.isFinite(total) || total <= 0) throw new ErroFerramenta('O serviço de cotação não tem essa moeda agora.');
        const par = j[`${(de.codigo === 'BRL' ? para : de).codigo}BRL`] as Solto;
        // O horário vem em segundos desde 1970: o texto da data está no fuso do serviço.
        const quando = new Date(Number(par?.timestamp) * 1000);
        const dois = (x: number) => String(x).padStart(2, '0');
        const de_quando = Number.isNaN(quando.getTime()) ? '' : `, cotação de ${dois(quando.getDate())}/${dois(quando.getMonth() + 1)} às ${dois(quando.getHours())}:${dois(quando.getMinutes())}`;
        const mudou = valor === 1 && para.codigo === 'BRL' && Number.isFinite(Number(par?.pctChange)) && Number(par.pctChange) !== 0
          ? ` ${Number(par.pctChange) > 0 ? 'Subiu' : 'Caiu'} ${Math.abs(Number(par.pctChange)).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}% no dia.` : '';
        return { texto: `${emMoeda(valor, de)} = ${emMoeda(total, para)}${de_quando}.${mudou}`, fala: `${emMoeda(valor, de)} ${valor === 1 ? 'está em' : 'dão'} ${emMoeda(total, para)}.${mudou}`, resumo: `${de.codigo} em ${para.codigo}`, fontes: [{ titulo: 'AwesomeAPI', endereco: 'https://docs.awesomeapi.com.br/' }] };
      },
    },
  ];
}
