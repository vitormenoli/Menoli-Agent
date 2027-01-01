import { describe, expect, it } from 'vitest';
import { configPadrao, juntarConfig } from '../nucleo/config';
import { interpretar } from '../nucleo/intencoes';
import { Lembrancas } from '../nucleo/lembrancas';
import { pedidoDeQuadro } from '../nucleo/linhaDeComando';
import type { EstadoDoConector } from '../nucleo/protocolo';
import { modoDeAgora, quadroDaMemoria, quadroDeEstado, quadroDePermissoes, quadroDosAjustes, quadroDosConectores } from '../nucleo/quadrosDoTerminal';

const agora = new Date(2027, 0, 1, 14, 0);
const c = configPadrao();
/** O que o quadro manda a pessoa dizer precisa funcionar. */
const sugestoes = (t: string) => [...t.matchAll(/"([^"]+)"/g)].map((m) => m[1]!);

describe('os quadros do terminal', () => {
  it('entende o pedido com e sem acento, e só a memória procura', () => {
    expect(['/permissões', '/permissoes', '/conectores', '/mcp', '/memória', '/ajustes', '/config', '/estado', '/status'].map((l) => pedidoDeQuadro(l)?.quadro)).toEqual(['permissoes', 'permissoes', 'conectores', 'conectores', 'memoria', 'ajustes', 'ajustes', 'estado', 'estado']);
    expect(pedidoDeQuadro('/memoria café da manhã')).toEqual({ quadro: 'memoria', busca: 'café da manhã' });
    expect([pedidoDeQuadro('/estado do projeto'), pedidoDeQuadro('/conexao'), pedidoDeQuadro('permissoes')]).toEqual([null, null, null]);
  });

  it('permissões: o modo, as pastas e só o que a pessoa mudou', () => {
    const acoes = [{ nome: 'a', titulo: 'Criar arquivo', nivel: 'livre', deFabrica: 'confirmar' }, { nome: 'b', titulo: 'Ler a tela', nivel: 'bloqueada', deFabrica: 'confirmar' }, { nome: 'c', titulo: 'Ver a hora', nivel: 'livre', deFabrica: 'livre' }] as const;
    const t = quadroDePermissoes(juntarConfig(c, { acessoArquivos: 'pastas', pastasBusca: ['D:\\site'] }), acoes, agora, false);
    expect(t).toContain('Pergunto antes de mudar arquivos');
    expect(t).toContain('só nestas pastas\n  D:\\site');
    expect(t).toContain('Você bloqueou: Ler a tela.');
    expect(t).toContain('Você liberou sem perguntar: Criar arquivo.');
    expect(t).not.toMatch(/Ver a hora|administrador/);
    for (const s of sugestoes(t)) expect(interpretar(s, agora), s).not.toBeNull();
    expect(quadroDePermissoes(juntarConfig(c, { acessoArquivos: 'pc' }), [], agora, true)).toMatch(/o PC inteiro[\s\S]*Comandos como administrador: +não/);
  });

  it('diz o modo que vale agora, e até quando', () => {
    expect(modoDeAgora({ ...c, autonomo: new Date(2027, 0, 1, 15, 30).toISOString() }, agora)).toContain('até as 15:30');
    expect(modoDeAgora({ ...c, autonomo: new Date(2027, 0, 1, 13, 0).toISOString() }, agora)).toContain('Pergunto antes');
    expect([modoDeAgora({ ...c, autonomo: 'tudo' }, agora), modoDeAgora({ ...c, autonomo: 'total' }, agora), modoDeAgora({ ...c, autonomo: 'sempre' }, agora)].map((x) => x.split(':')[0])).toEqual(['Permitir tudo', 'Acesso total', 'Modo autônomo ligado até você desligar']);
  });

  it('conectores: o estado de cada um, sem o endereço nem a chave', () => {
    const conector = (id: string, nome: string, ligado = true) => ({ id, nome, tipo: 'endereco' as const, resumo: 'https://exemplo.com/mcp', ligado, consultas: true });
    const e = (x: Partial<EstadoDoConector>): EstadoDoConector => ({ situacao: 'aberto', acoes: [], campos: ['CHAVE'], ...x });
    const t = quadroDosConectores({ conectores: [conector('n', 'Notion'), conector('g', 'GitHub'), conector('l', 'Linear', false)] }, { n: e({ acoes: [{ nome: 'search', titulo: 'Procurar', descricao: '', soLe: true }] }), g: e({ situacao: 'erro', erro: 'A chave não vale mais.' }), l: e({}) });
    expect(t).toContain('Notion: aberto\n  1 ação: Procurar');
    expect(t).toContain('GitHub: com erro. A chave não vale mais.');
    expect(t).toContain('Linear: desligado');
    expect(t).not.toMatch(/exemplo\.com|CHAVE/);
    expect(quadroDosConectores({ conectores: [] }, {})).toContain('Nenhum conector ainda');
  });

  it('memória: mostra as partes, conta o resto e procura', () => {
    const m = new Lembrancas();
    expect(quadroDaMemoria(c, { total: 0, partes: [] })).toContain('Ainda não guardei nada');
    for (let i = 0; i < 60; i++) m.guardar({ tipo: 'fato', texto: `${`O assunto ${i} tem detalhes compridos que enchem o resumo. `.repeat(4)}` });
    m.guardar({ tipo: 'preferencia', texto: 'Gosta de café sem açúcar' });
    const partes = m.resumo(), total = m.todas().length;
    const t = quadroDaMemoria(c, { total, partes });
    expect(t).toMatch(/^\d+ lembranças guardadas\./);
    expect(t).toContain('Preferências:\n- #');
    expect(t).toMatch(/E mais \d+\. Procure com \/memoria/);
    expect(t).not.toContain('buscar_memoria');
    for (const s of sugestoes(t)) expect(interpretar(s, agora), s).not.toBeNull();
    expect(quadroDaMemoria(c, { total, partes, busca: 'café', achadas: m.buscar('café', 10) })).toMatch(/^- #\d+ Gosta de café sem açúcar\n/);
    expect(quadroDaMemoria(c, { total, partes, busca: 'xyz', achadas: [] })).toBe('Não achei nada guardado sobre "xyz".');
  });

  it('ajustes e estado: uma linha para cada coisa, e as sugestões funcionam', () => {
    const t = quadroDosAjustes(c, 'Ollama (falso)');
    expect(t).toMatch(/IA: +Ollama \(falso\)/);
    for (const s of sugestoes(t)) expect(interpretar(s, agora), s).not.toBeNull();
    const e = quadroDeEstado({ versao: '0.5.0', nova: '0.6.0', ia: 'Ollama', daqui: true, pasta: '', projeto: '', temporaria: true, modo: 'Permitir tudo', comandos: 2, agentes: 0, conectores: 0 });
    expect(e).toMatch(/0\.5\.0\. Saiu a 0\.6\.0/);
    expect(e).toMatch(/só neste terminal[\s\S]*temporária[\s\S]*Comandos rodando: +2/);
    expect(e).not.toMatch(/Agentes|Projeto/);
  });
});
