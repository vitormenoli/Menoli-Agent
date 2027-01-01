import { describe, expect, it } from 'vitest';
import { contarRegra, entenderRegra, interpretarRegra, naHora, regrasDoDisco } from '../nucleo/regras';

const conhece = { ferramentas: [{ nome: 'tirar_print', titulo: 'Tirar um print' }, { nome: 'imprimir', titulo: 'Imprimir um arquivo' }, { nome: 'x', titulo: 'Meu Estoque: Listar', conector: { id: 'e', nome: 'Meu Estoque' } }] };
const e = (t: string) => entenderRegra(t, conhece);

describe('o que a pessoa diz', () => {
  it.each<[string, string, object]>([
    ['nunca mexa na pasta Fotos', 'nunca', { pasta: 'Fotos' }],
    ['Nunca mexa na pasta "Fotos da Viagem".', 'nunca', { pasta: 'Fotos da Viagem' }],
    ['nunca apague nada da pasta Clientes', 'nunca', { pasta: 'Clientes', fazer: 'apagar' }],
    ['nunca entre em D:\\Cofre\\2026', 'nunca', { pasta: 'D:\\Cofre\\2026' }],
    ['nunca mexa no disco E', 'nunca', { pasta: 'E:\\' }],
    ['nunca mude nada nos meus documentos', 'nunca', { pasta: 'documentos', fazer: 'mudar' }],
    ['sempre me pergunte antes de mandar e-mail', 'pergunte', { assunto: 'email' }],
    ['nunca mande e-mail sem me perguntar', 'pergunte', { assunto: 'email' }],
    ['me pergunte sempre antes de fechar o OBS', 'pergunte', { assunto: 'fechar', programa: 'obs' }],
    ['nunca entre no site exemplo.com.br', 'nunca', { site: 'exemplo.com.br' }],
    ['nunca entre no Instagram', 'nunca', { servico: 'instagram' }],
    ['nunca poste no Instagram', 'nunca', { servico: 'instagram', assunto: 'publicar' }],
    ['não mande nada depois das 22h', 'nunca', { assunto: 'mandar', das: 1320, ate: 360 }],
    ['nunca mande mensagem das 22h às 7h30', 'nunca', { assunto: 'mandar', das: 1320, ate: 450 }],
    ['nunca mande mensagem antes das 8 da manhã', 'nunca', { assunto: 'mandar', das: 0, ate: 480 }],
    ['nunca mande nada no fim de semana', 'nunca', { assunto: 'mandar', dias: [0, 6] }],
    ['a partir de agora, não rode comandos no terminal', 'nunca', { assunto: 'comando' }],
    ['nunca faça nada de madrugada', 'nunca', { assunto: 'tudo', das: 0, ate: 360 }],
    ['pode ler o Gmail sem perguntar', 'pode', { servico: 'gmail', fazer: 'ler' }],
    ['não precisa perguntar para usar o Meu Estoque', 'pode', { servico: 'meu estoque' }],
    ['nunca compre nada', 'nunca', { assunto: 'comprar' }],
    ['nunca apague arquivos', 'nunca', { assunto: 'apagar' }],
    ['nunca instale programas', 'nunca', { assunto: 'instalar' }],
    ['nunca use a câmera', 'nunca', { assunto: 'camera' }],
    ['nunca tire print', 'nunca', { assunto: 'print' }],
    ['sempre me pergunte antes de imprimir um arquivo', 'pergunte', { ferramenta: 'imprimir' }],
    ['nunca feche o Premiere', 'nunca', { assunto: 'fechar', programa: 'premiere' }],
  ])('%s', (frase, tipo, alvo) => { expect(e(frase)).toEqual({ tipo, alvo }); });

  it('não inventa regra do que não dá para conferir', () => {
    for (const t of ['nunca fale demais', 'não seja chato', 'nunca mande e-mail para o João', 'nunca mexi nisso', 'nunca', 'fale menos', 'você nunca entra no Instagram?', 'nunca abra links que eu não conheço', 'não mande nada hoje', 'nunca faça nada', 'nunca mande nada depois das 29h', 'nunca vi esse filme', 'não gosto de e-mail']) expect(e(t), t).toBeNull();
  });
  it('não promete uma "pode" para o que pergunta sempre', () => {
    for (const t of ['pode apagar arquivos sem perguntar', 'pode comprar sem perguntar', 'pode mandar e-mail sem perguntar', 'pode instalar programas sem perguntar', 'pode rodar comandos no terminal sem perguntar']) expect(e(t), t).toBeNull();
  });
  it('pela voz, só vira regra o que é para sempre', () => {
    expect(interpretarRegra('nunca mexa na pasta Fotos', conhece)?.args).toEqual({ fazer: 'criar', regra: 'nunca mexa na pasta Fotos' });
    expect(interpretarRegra('quais são as minhas regras', conhece)?.args).toEqual({ fazer: 'ver' });
    for (const t of ['não abra o Chrome', 'não mande e-mail', 'abre o Chrome', 'nunca vi isso']) expect(interpretarRegra(t, conhece), t).toBeNull();
  });
  it('conta de volta o que entendeu', () => {
    expect(contarRegra(e('nunca mexa em D:\\Fotos')!)).toBe('Nunca vou abrir, ler ou mudar o que está em D:\\Fotos.');
    expect(contarRegra(e('não mande nada depois das 22h')!)).toBe('Nunca vou mandar algo em seu nome, por conector, clique ou terminal, das 22h às 6h.');
    expect(contarRegra(e('pode ler o Gmail sem perguntar')!)).toBe('Não preciso perguntar para ler no gmail.');
  });
});

describe('a hora', () => {
  const noite = { das: 1320, ate: 360 };
  it('passa da meia-noite', () => {
    expect([21, 22, 23, 0, 5, 6].map((h) => naHora(noite, new Date(2027, 0, 4, h, 0)))).toEqual([false, true, true, true, true, false]);
  });
  it('a madrugada é do dia em que a noite começou', () => {
    expect(naHora({ ...noite, dias: [5] }, new Date(2027, 0, 9, 2, 0))).toBe(true);
    expect(naHora({ ...noite, dias: [5] }, new Date(2027, 0, 8, 2, 0))).toBe(false);
  });
});

describe('o disco', () => {
  const boa = { id: 'a', frase: 'nunca compre nada', tipo: 'nunca', alvo: { assunto: 'comprar' }, ligada: true, vezes: 2, criadaEm: '2027-01-01T00:00:00.000Z' };
  it('uma regra estragada fica de fora inteira, e não mais frouxa', () => {
    expect(regrasDoDisco([boa, { ...boa, id: 'b', alvo: { assunto: 'comprar', das: 9000 } }, { ...boa, id: 'c', alvo: {} }, { ...boa, id: 'd', alvo: { assunto: 'xx' } }, { ...boa }, null, 3])).toEqual([boa]);
    expect(regrasDoDisco('x')).toEqual([]);
    expect(regrasDoDisco(Array.from({ length: 60 }, (_, i) => ({ ...boa, id: `r${i}` })))).toHaveLength(40);
  });
});
