/**
 * Provedores conhecidos. Só endereços e como cobra: a lista de modelos é sempre buscada na hora,
 * porque nome de modelo muda toda semana.
 */
export type Tipo = 'anthropic' | 'compativel' | 'claude-code' | 'opencode' | 'codex';
export type Cobranca = 'pago' | 'depende' | 'local' | 'assinatura';

export interface ItemCatalogo {
  id: string;
  nome: string;
  grupo: 'nuvem' | 'roteador' | 'local' | 'agente';
  tipo: Tipo;
  url: string;
  urlEditavel: boolean;
  chave: 'obrigatoria' | 'opcional' | 'nao';
  cobranca: Cobranca;
  dica: string;
  ondeChave?: string;
}

const nuvem = (id: string, nome: string, url: string, ondeChave: string, cobranca: Cobranca, dica: string): ItemCatalogo =>
  ({ id, nome, grupo: 'nuvem', tipo: 'compativel', url, urlEditavel: false, chave: 'obrigatoria', cobranca, dica, ondeChave });
const local = (id: string, nome: string, url: string, dica: string): ItemCatalogo =>
  ({ id, nome, grupo: 'local', tipo: 'compativel', url, urlEditavel: true, chave: 'opcional', cobranca: 'local', dica });
const roteador = (id: string, nome: string, url: string, dica: string): ItemCatalogo =>
  ({ id, nome, grupo: 'roteador', tipo: 'compativel', url, urlEditavel: true, chave: 'opcional', cobranca: 'depende', dica });

export const CATALOGO: readonly ItemCatalogo[] = [
  { id: 'anthropic', nome: 'Claude (API)', grupo: 'nuvem', tipo: 'anthropic', url: 'https://api.anthropic.com', urlEditavel: false, chave: 'obrigatoria', cobranca: 'pago', dica: 'Cobrado por uso na conta do Console, separado da assinatura do Claude.', ondeChave: 'https://platform.claude.com/' },
  nuvem('openai', 'OpenAI (GPT)', 'https://api.openai.com/v1', 'https://platform.openai.com/api-keys', 'pago', 'Cobrado por uso, separado do ChatGPT Plus.'),
  nuvem('gemini', 'Google Gemini', 'https://generativelanguage.googleapis.com/v1beta/openai', 'https://aistudio.google.com/apikey', 'depende', 'Pode ter cota gratuita, conforme o modelo e a conta.'),
  nuvem('groq', 'Groq', 'https://api.groq.com/openai/v1', 'https://console.groq.com/keys', 'depende', 'Respostas muito rápidas, boas para voz.'),
  nuvem('nvidia', 'NVIDIA', 'https://integrate.api.nvidia.com/v1', 'https://build.nvidia.com/settings/api-keys', 'depende', 'Modelos abertos rodando nas placas da NVIDIA, como Nemotron e Kimi. Grátis para testar, com limite de pedidos por minuto. Para uso comercial, a NVIDIA pede outra licença.'),
  nuvem('deepseek', 'DeepSeek', 'https://api.deepseek.com', 'https://platform.deepseek.com/api_keys', 'pago', 'Cobrado por uso.'),
  nuvem('mistral', 'Mistral', 'https://api.mistral.ai/v1', 'https://console.mistral.ai/api-keys', 'depende', 'Cobrado por uso, conforme o plano.'),
  nuvem('xai', 'xAI (Grok)', 'https://api.x.ai/v1', 'https://console.x.ai/', 'pago', 'Cobrado por uso.'),
  nuvem('openrouter', 'OpenRouter', 'https://openrouter.ai/api/v1', 'https://openrouter.ai/keys', 'depende', 'Uma chave para muitos modelos, com opções gratuitas e pagas.'),
  roteador('9router', '9Router', 'http://localhost:20128/v1', 'Roteador que você roda no PC. Pode levar para serviços pagos ou gratuitos, conforme a sua configuração nele.'),
  roteador('freellmapi', 'FreeLLMAPI', 'http://localhost:3001/v1', 'Junta cotas gratuitas de vários provedores. O projeto avisa: só para experimentos pessoais.'),
  roteador('litellm', 'LiteLLM', 'http://localhost:4000/v1', 'Proxy para dezenas de provedores.'),
  { ...roteador('personalizado', 'Outra API compatível', 'http://localhost:8000/v1', 'Qualquer serviço no padrão da OpenAI: endereço, chave e modelo.') },
  local('ollama', 'Ollama', 'http://localhost:11434/v1', 'Roda no seu PC, de graça e sem internet. Prefira um modelo que saiba usar ferramentas.'),
  local('lmstudio', 'LM Studio', 'http://localhost:1234/v1', 'Roda no seu PC. Ligue o servidor local na aba de desenvolvedor.'),
  { id: 'claude-code', nome: 'Claude Code (CLI)', grupo: 'agente', tipo: 'claude-code', url: '', urlEditavel: false, chave: 'nao', cobranca: 'assinatura', dica: 'Usa o login que você já tem no Claude Code e gasta do limite dele.' },
  { id: 'codex', nome: 'ChatGPT (Codex)', grupo: 'agente', tipo: 'codex', url: '', urlEditavel: false, chave: 'nao', cobranca: 'assinatura', dica: 'Usa a conta do ChatGPT que você já tem, pelo Codex, o programa oficial da OpenAI. Gasta do limite do seu plano, sem chave de API. Se ainda não entrou, rode "codex login" uma vez.' },
  { id: 'opencode', nome: 'OpenCode (CLI)', grupo: 'agente', tipo: 'opencode', url: '', urlEditavel: false, chave: 'nao', cobranca: 'depende', dica: 'Usa os provedores que você já configurou no OpenCode, inclusive os gratuitos.' },
];

export function provedorPorId(id: string): ItemCatalogo | undefined {
  return CATALOGO.find((p) => p.id === id);
}
