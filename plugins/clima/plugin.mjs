const CEU = [
  [[0], 'céu limpo'], [[1, 2], 'poucas nuvens'], [[3], 'nublado'], [[45, 48], 'neblina'],
  [[51, 53, 55, 56, 57], 'garoa'], [[61, 63, 65, 66, 67, 80, 81, 82], 'chuva'],
  [[71, 73, 75, 77, 85, 86], 'neve'], [[95, 96, 99], 'tempestade'],
];
const ceu = (codigo) => CEU.find(([codigos]) => codigos.includes(codigo))?.[1] ?? 'tempo indefinido';

async function buscar(url, sinal) {
  const r = await fetch(url, { signal: AbortSignal.any([sinal, AbortSignal.timeout(8000)]) });
  if (!r.ok) throw new Error(`Open-Meteo respondeu ${r.status}`);
  return r.json();
}

export default {
  ferramentas: [
    {
      nome: 'agora',
      titulo: 'Ver o clima',
      descricao: 'Temperatura agora e previsão de hoje para uma cidade.',
      nivel: 'livre',
      soLeitura: true,
      parametros: {
        properties: { cidade: { type: 'string', description: 'Nome da cidade', maxLength: 80 } },
        required: ['cidade'],
      },
      frases: ['clima em {cidade}', 'como esta o clima em {cidade}', 'como ta o clima em {cidade}', 'como esta o tempo em {cidade}', 'vai chover em {cidade}'],
      async executar({ cidade }, { sinal }) {
        const busca = await buscar(`https://geocoding-api.open-meteo.com/v1/search?count=1&language=pt&name=${encodeURIComponent(cidade)}`, sinal);
        const lugar = busca.results?.[0];
        if (!lugar) return { texto: `Não achei a cidade ${cidade}.`, externo: false };
        const t = await buscar(`https://api.open-meteo.com/v1/forecast?latitude=${lugar.latitude}&longitude=${lugar.longitude}&current=temperature_2m,weather_code&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto&forecast_days=1`, sinal);
        const g = Math.round;
        return {
          texto: `Em ${lugar.name}: ${g(t.current.temperature_2m)} graus agora, ${ceu(t.current.weather_code)}. Hoje vai de ${g(t.daily.temperature_2m_min[0])} a ${g(t.daily.temperature_2m_max[0])}, com ${g(t.daily.precipitation_probability_max[0] ?? 0)}% de chance de chuva.`,
          externo: true,
        };
      },
    },
  ],
};
