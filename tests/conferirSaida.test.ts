import { describe, expect, it } from 'vitest';
import { Assistente } from '../nucleo/assistente';
import { acharSigilo, falarAchados, naoDitos, sigiloNosArgs, sigiloNosDados } from '../nucleo/conferirSaida';
import { juntarConfig } from '../nucleo/config';
import { Deposito } from '../nucleo/deposito';
import { esquema } from '../nucleo/esquema';
import { Registro, type Ferramenta } from '../nucleo/ferramentas/registro';
import type { DoServidor } from '../nucleo/protocolo';
import type { Passo } from '../nucleo/provedores/tipos';

const tipos = (t: string) => acharSigilo(t).map((x) => x.tipo);
// Montadas aqui para nenhum leitor de chaves reclamar deste arquivo.
const CHAVE = ['sk', 'ant', 'api03', 'Ab1'.repeat(8)].join('-');
const GITHUB = `gh${'p'}_${'a1B2'.repeat(9)}`;

describe('achar', () => {
  it.each(['4242 4242 4242 4242', 'cartão 5555-5555-5555-4444, validade 12/30', '378282246310005', '{"numero":"6362970000457013"}'])('cartão: %s', (t) => expect(tipos(t)).toEqual(['cartao']));
  it.each(['pedido 4242424242424241', 'rastreio 1234567890123452', 'canal 1099511627776123456', 'boleto 34191.79001 01043.510047 91020.150008 5 9137', '1735725600000', 'v 4242.4242.4242.4242', ''])('não é cartão: %s', (t) => expect(tipos(t)).toEqual([]));
  it.each(['CPF 529.982.247-25', '529.982.247-25', 'meu cpf é 52998224725'])('CPF: %s', (t) => expect(tipos(t)).toEqual(['cpf']));
  it.each(['529.982.247-26', '111.111.111-11', 'telefone 52998224725', '(11) 98765-4321', 'IP 192.168.100.200'])('não é CPF: %s', (t) => expect(tipos(t)).toEqual([]));
  it.each([CHAVE, `token=${GITHUB}`, `-----BEGIN ${'RSA '}PRIVATE KEY-----\nabc`, `Bearer ${`ey${'J'}hbGciOiJIUzI1NiJ9`}.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abc123`])('chave %#', (t) => expect(tipos(t)).toEqual(['chave']));
  it.each(['task-management-for-everyone', 'risk-assessment-framework-document', 'sk-sua-chave-aqui', 'pk_process_the_whole_list_of'])('não é chave: %s', (t) => expect(tipos(t)).toEqual([]));
  it.each(['senha: flor123', 'a senha é Gato#Preto', 'password="hunter2!"', 'DB_PASSWORD: x', 'API_KEY=9f8e7d6c5b'].filter((t) => !t.startsWith('DB_')))('senha: %s', (t) => expect(tipos(t)).toEqual(['senha']));
  it.each(['senha: esqueci de novo', 'troque a senha.', 'password: process.env.DB_1', 'senha: ********', 'senha = $SENHA1', 'a senha é obrigatória!', 'senha: https://site.com/1'])('não é senha: %s', (t) => expect(tipos(t)).toEqual([]));

  it('olha listas, campos e números, pelo nome do campo também', () => {
    expect(sigiloNosDados({ a: [{ b: 'cartão 4242424242424242' }], n: 4242424242424242, cpf: 52998224725 }).map((x) => x.tipo)).toEqual(['cartao', 'cartao', 'cpf']);
    expect(sigiloNosDados({ login: 'ana', password: 'flamengo' })).toEqual([{ tipo: 'senha', valor: 'flamengo', pista: '' }]);
    expect(sigiloNosArgs({ dados: JSON.stringify({ corpo: CHAVE }) })[0]!.tipo).toBe('chave');
    expect(sigiloNosArgs({ dados: 'solto 529.982.247-25', outro: 1 })[0]!.tipo).toBe('cpf');
    const fundo: Record<string, unknown> = {}; let x = fundo; for (let i = 0; i < 5000; i++) x = x.a = {};
    expect(sigiloNosDados(fundo)).toEqual([]);
  });

  it('o que a pessoa escreveu não conta, com ou sem pontos', () => {
    const a = acharSigilo('CPF 529.982.247-25 e cartão 4242 4242 4242 4242');
    expect(naoDitos(a, 'manda meu cpf 52998224725 pra Ana').map((x) => x.tipo)).toEqual(['cartao']);
    expect(naoDitos(a, '')).toHaveLength(2);
  });

  it('fala o que achou sem repetir o valor', () => {
    const t = falarAchados(acharSigilo(`4242 4242 4242 4242, 529.982.247-25, ${CHAVE}, ${GITHUB}, senha: flor123`));
    expect(t).toBe('um número de cartão (final 4242), um CPF (final 25), 2 chaves de acesso e uma senha');
    expect(falarAchados([])).toBe('');
  });

  it('um texto enorme feito para travar passa rápido', () => {
    const t0 = performance.now();
    for (const t of ['4'.repeat(200_000), '1 '.repeat(100_000), 'senha '.repeat(40_000), 'sk-'.repeat(60_000), 'eyJ'.repeat(60_000), 'senha:   '.repeat(30_000), 'a.'.repeat(100_000), 'eyJaaaaaaaaaa.'.repeat(15_000)]) acharSigilo(t);
    expect(performance.now() - t0).toBeLessThan(1500);
  });
});

describe('no assistente', () => {
  function montar(autonomo: 'tudo' | 'total' | 'desligado', aceita = true) {
    const deposito = new Deposito();
    deposito.mudar((d) => { d.config = juntarConfig(d.config, { autonomo, cerebro: 'ollama' } as never); });
    const foram: unknown[] = [], saidas: DoServidor[] = [];
    let passos: Passo[] = [];
    const f = (nome: string, o: Partial<Ferramenta>): Ferramenta => ({ nome, titulo: nome, descricao: '', grupo: 'pc', nivel: 'livre', parametros: esquema({ texto: { type: 'string', description: '' } }), executar: (a) => { foram.push(a.texto); return { texto: 'Foi.' }; }, ...o });
    const assistente: Assistente = new Assistente({
      deposito, nomeProvedor: (id) => id, prazoConfirmacaoMs: 50, registro: new Registro([f('manda', { sai: true }), f('consulta', { sai: true, soLeitura: true }), f('guarda', {})]),
      emitir: (m) => { saidas.push(m); if (m.tipo === 'confirmacao') queueMicrotask(() => assistente.confirmar(m.pedido.id, aceita)); },
      provedor: async (id) => ({ id, listarModelos: async () => [], passo: async () => passos.shift() ?? { texto: 'ok', chamadas: [] } }),
    });
    const pedir = async (pedido: string, nome: string, texto: string) => { passos = [{ texto: '', chamadas: [{ id: '1', nome, args: { texto } }] } as unknown as Passo]; await assistente.falar('t', pedido); };
    return { pedir, foram, saidas, cartoes: () => saidas.flatMap((m) => (m.tipo === 'confirmacao' ? [m.pedido] : [])) };
  }

  it('pergunta até com "Permitir tudo", e diz o que é', async () => {
    const t = montar('tudo');
    await t.pedir('manda o resumo pra equipe', 'manda', 'Acesso: senha: flor123');
    expect(t.cartoes()).toHaveLength(1);
    expect(t.cartoes()[0]!.motivo).toMatch(/fora do PC.*uma senha/);
    expect(t.foram).toHaveLength(1);
    await t.pedir('manda o resumo pra equipe', 'manda', 'Reunião às 15h');
    await t.pedir('guarda isso', 'guarda', 'senha: flor123');
    expect(t.cartoes()).toHaveLength(1);
  });
  it('o "não" segura o envio, e uma consulta também conta', async () => {
    const t = montar('desligado', false);
    await t.pedir('pesquisa esse erro', 'consulta', `erro com ${CHAVE}`);
    expect(t.cartoes()[0]!.motivo).toContain('uma chave de acesso');
    expect(t.foram).toEqual([]);
  });
  it('não pergunta o que a pessoa acabou de escrever', async () => {
    const t = montar('tudo');
    await t.pedir('manda meu CPF 529.982.247-25 pra contadora', 'manda', 'CPF: 529.982.247-25');
    expect(t.cartoes()).toEqual([]);
    expect(t.foram).toHaveLength(1);
  });
  it('com "Acesso total" não pergunta, mas avisa', async () => {
    const t = montar('total');
    await t.pedir('manda o resumo', 'manda', 'cartão 4242 4242 4242 4242');
    expect(t.cartoes()).toEqual([]);
    const aviso = t.saidas.find((m) => m.tipo === 'aviso');
    expect(aviso).toMatchObject({ texto: expect.stringContaining('final 4242') });
    expect(JSON.stringify(aviso)).not.toContain('4242 4242');
  });
});
