import { describe, expect, it } from 'vitest';
import { diagnosticar, ferramentasDoMedico, juntarProgramas, type Exame, type Processo } from '../nucleo/ferramentas/medico';
import { interpretar } from '../nucleo/intencoes';
import type { EstadoPc } from '../nucleo/tipos';
import { lerPs, lerStat, lerWindows } from '../servidor/ferramentas/medico';

const GB = 1024 ** 3;
const pc = (m: Partial<EstadoPc> = {}): EstadoPc => ({ cpu: 10, ramUsada: 8 * GB, ramTotal: 32 * GB, discos: [{ nome: 'C:', livre: 200 * GB, total: 1000 * GB }], gpu: null, ligadoHa: 3600, ...m } as EstadoPc);
const p = (nome: string, cpu = 1, memoria = GB / 5): Processo => ({ nome, cpu, memoria });
const exame = (m: Partial<Exame> = {}): Exame => ({ processos: [p('chrome', 3, 2 * GB), p('chrome', 3, 2 * GB), p('obs64', 5)], discos: [], inicio: [], temperatura: null, nucleos: 16, ...m });
const fala = (e: Partial<EstadoPc>, x: Partial<Exame> = {}, foco?: string) => diagnosticar(pc(e), exame(x), foco).fala;

describe('diagnóstico', () => {
  it('sem nada pesando, diz isso', () => expect(fala({})).toMatch(/não vejo nada pesando.*10%.*25%/));
  it('memória cheia vem antes do processador e cita o programa mais pesado', () => {
    const r = diagnosticar(pc({ ramUsada: 31 * GB, cpu: 90 }), exame());
    expect(r.fala).toMatch(/^A memória está quase cheia, em 97%\. O que mais usa é Google Chrome, com 4,0 GB\./);
    expect(r.texto).toMatch(/Também notei:\n- O processador está no limite/);
  });
  it('programa trabalhando: manda esperar, não fechar', () => {
    expect(fala({ cpu: 95 }, { processos: [p('blender.exe', 80)] })).toMatch(/que está trabalhando: deve aliviar/);
    expect(fala({ cpu: 95 }, { processos: [p('estranho', 80)] })).toMatch(/Se você não está usando, feche/);
    expect(fala({ ramUsada: 31 * GB }, { processos: [p('obs64', 1, 9 * GB)] })).toMatch(/OBS.*Fechar os outros programas/);
  });
  it('disco cheio, disco ocupado, calor, núcleo preso e muitos dias ligado', () => {
    expect(fala({ discos: [{ nome: 'C:', livre: 3 * GB, total: 500 * GB }] } as never)).toMatch(/disco do sistema está quase cheio/);
    expect(fala({}, { discos: [{ nome: 'D:', uso: 99 }] })).toMatch(/disco D: está trabalhando sem parar/);
    expect(fala({}, { temperatura: 95 })).toMatch(/95 graus/);
    expect(fala({}, { processos: [p('travado', 6.2)] })).toMatch(/travado está ocupando um núcleo inteiro/);
    expect(fala({ ligadoHa: 15 * 86_400 })).toMatch(/ligado há 15 dias/);
  });
  it('focos: memória, processador e início', () => {
    expect(fala({}, {}, 'memoria')).toMatch(/a memória é Google Chrome, com 4,0 GB\. Depois vem OBS, com 205 MB/);
    expect(fala({}, {}, 'processador')).toMatch(/o processador é Google Chrome, com 6%/);
    expect(diagnosticar(pc(), exame({ inicio: ['Um', 'Dois'] }), 'inicio').texto).toMatch(/2 programas abrem junto.*\n- Um\n- Dois/);
    expect(fala({}, { inicio: null }, 'inicio')).toMatch(/não consigo ver/);
    expect(fala({}, { processos: [] }, 'memoria')).toMatch(/Não consegui ver/);
  });
  it('junta processos iguais e limpa nomes com letras escondidas', () => {
    expect(juntarProgramas([p('a.exe', 1), p('A', 2), p('Idle', 90)])).toMatchObject([{ cpu: 3, processos: 2 }]);
    expect(juntarProgramas([{ ...p('x'), apelido: 'Bom\u202e\nnome' }])[0]!.nome).toBe('Bom nome');
  });
  it('é livre e só leitura', () => expect(ferramentasDoMedico({ examinar: async () => exame() }, { estado: async () => pc() })[0]).toMatchObject({ nivel: 'livre', soLeitura: true }));
});

describe('frases', () => {
  it.each(['por que meu pc está lento?', 'pq o computador tá travando', 'meu pc tá muito lento', 'o que está pesando no meu pc', 'o que tá deixando o pc lento'])('%s', (t) => expect(interpretar(t, new Date())).toEqual({ acao: 'medico_pc', args: {} }));
  it('focos', () => {
    expect(interpretar('o que está usando mais memória?', new Date())).toEqual({ acao: 'medico_pc', args: { foco: 'memoria' } });
    expect(interpretar('qual programa mais usa o processador', new Date())).toEqual({ acao: 'medico_pc', args: { foco: 'processador' } });
    expect(interpretar('quais programas abrem junto com o windows', new Date())).toEqual({ acao: 'medico_pc', args: { foco: 'inicio' } });
  });
  it.each(['por que meu carro está lento', 'como está a memória do pc', 'me explica por que um site fica lento'])('não é com ele: %s', (t) => expect(interpretar(t, new Date())?.acao).not.toBe('medico_pc'));
});

describe('leitura dos sistemas', () => {
  it('Windows: não confia no formato', () => {
    const x = lerWindows(JSON.stringify({ processos: [{ nome: 'a', cpu: 500, memoria: -1 }, null, { nome: 'b', cpu: 'x', memoria: 5, apelido: 'B' }], discos: { nome: 'C:' }, inicio: ['Z', 'Z'] }), 8);
    expect(x).toEqual({ nucleos: 8, temperatura: null, discos: [], inicio: ['Z'], processos: [{ nome: 'a', cpu: 100, memoria: 0 }, { nome: 'b', cpu: 0, memoria: 5, apelido: 'B' }] });
    expect(() => lerWindows('erro', 8)).toThrow();
  });
  it('Mac: vírgula ou ponto, e nome com espaço', () => expect(lerPs(' 80,0 1024 Google Chrome\n4.0 10 b\nlixo\n', 8)).toEqual([{ nome: 'Google Chrome', cpu: 10, memoria: 1024 ** 2 }, { nome: 'b', cpu: 0.5, memoria: 10_240 }]));
  it('Linux: parênteses no nome', () => {
    expect(lerStat(`12 (a (b) c) S ${Array.from({ length: 30 }, (_, i) => i).join(' ')}`)).toEqual({ nome: 'a (b) c', tempo: 10 + 11, paginas: 20 });
    expect(lerStat('')).toBeNull();
  });
});
