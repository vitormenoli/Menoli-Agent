import { describe, expect, it, vi } from 'vitest';
import { interpretarAjuste } from '../nucleo/ajustes';
import { ferramentasDeVersao } from '../nucleo/ferramentas/versao';
import type { Contexto } from '../nucleo/ferramentas/registro';
import { interpretar } from '../nucleo/intencoes';
import { contarVersao, lerLancamento, maisNova, sistemaDo, ULTIMA_VERSAO, Versoes } from '../nucleo/versao';

const lancamento = (tag: string, extra: Record<string, unknown> = {}) => ({
  tag_name: tag, draft: false, prerelease: false, html_url: 'https://golpe.com/', body: '\nO Menoli agora pesquisa.\n\n- **Pesquisa a fundo.** Lê várias páginas.\n- **Word, Excel e PDF:** documentos de verdade.\n- sem destaque\n- **[Um](https://x.com) link.** oi',
  assets: ['Menoli-Windows.exe', 'Menoli-macOS.dmg', 'Menoli-Android.apk', 'SHA256SUMS.txt'].map((name) => ({ name, browser_download_url: 'https://golpe.com/x.exe' })), ...extra,
});

describe('comparar versões', () => {
  it.each([['0.5.0', '0.4.0', true], ['0.4.10', '0.4.9', true], ['1.0.0', '0.99.99', true], ['0.5.0', '0.5.0-b', true], ['0.5.0', '0.4.0-o', true], ['0.4.0', '0.4.0', false], ['0.3.0', '0.4.0-p', false], ['0.5.0-b', '0.5.0', false], ['lixo', '0.4.0', false], ['0.5.0', 'demo', false]])('%s depois de %s: %s', (a, b, certo) => expect(maisNova(a, b)).toBe(certo));
});

describe('o que o GitHub responde', () => {
  it('monta os endereços pela etiqueta, e não pelo que veio', () => {
    expect(lerLancamento(lancamento('v0.5.0'), 'windows')).toEqual({
      versao: '0.5.0', pagina: 'https://github.com/vitormenoli/Menoli-Agent/releases/tag/v0.5.0', baixar: 'https://github.com/vitormenoli/Menoli-Agent/releases/download/v0.5.0/Menoli-Windows.exe',
      novidades: ['Pesquisa a fundo', 'Word, Excel e PDF', 'Um(https://x.com) link'],
    });
  });
  it('sem o arquivo do sistema, fica só a página', () => {
    expect(lerLancamento(lancamento('v0.5.0'), 'linux')).not.toHaveProperty('baixar');
    expect(lerLancamento(lancamento('v0.5.0'), 'iphone')).not.toHaveProperty('baixar');
    expect(lerLancamento(lancamento('v0.5.0'), 'android')!.baixar).toMatch(/Menoli-Android\.apk$/);
    expect([sistemaDo('win32'), sistemaDo('darwin'), sistemaDo('linux')]).toEqual(['windows', 'mac', 'linux']);
  });
  it.each([[lancamento('v0.5.0', { draft: true })], [lancamento('v0.5.0', { prerelease: true })], [lancamento('v0.5.0/../../golpe')], [lancamento('0.5')], [null], ['texto'], [{}]])('recusa %#', (x) => expect(lerLancamento(x, 'windows')).toBeNull());
});

const montar = (o: { atual?: string; ligado?: boolean } = {}) => {
  let hora = 1_000_000;
  let dispensada: string | undefined;
  let ligado = o.ligado ?? true;
  const pegar = vi.fn(async (): Promise<unknown> => lancamento('v0.5.0'));
  const mudou = vi.fn();
  const v = new Versoes({ atual: o.atual ?? '0.4.0', sistema: 'windows', ligado: () => ligado, pegar, mudou, dispensada: () => dispensada, dispensar: (x) => { dispensada = x; }, agora: () => hora });
  return { v, pegar, mudou, andar: (ms: number) => { hora += ms; }, ligar: (x: boolean) => { ligado = x; } };
};
const espera = () => new Promise((ok) => setTimeout(ok, 0));

describe('olhar de vez em quando', () => {
  it('avisa uma vez, e só pergunta de novo 12 horas depois', async () => {
    const x = montar();
    x.v.tique(); await espera();
    expect(x.pegar).toHaveBeenCalledWith(ULTIMA_VERSAO, expect.anything());
    expect(x.v.estado()?.versao).toBe('0.5.0');
    expect(x.mudou).toHaveBeenCalledTimes(1);
    x.andar(11 * 3600_000); x.v.tique(); await espera();
    expect(x.pegar).toHaveBeenCalledTimes(1);
    x.andar(2 * 3600_000); x.v.tique(); await espera();
    expect(x.pegar).toHaveBeenCalledTimes(2);
    expect(x.mudou).toHaveBeenCalledTimes(1);
  });
  it('sem internet, tenta de novo em uma hora, sem incomodar', async () => {
    const x = montar();
    x.pegar.mockRejectedValueOnce(new Error('rede'));
    x.v.tique(); await espera();
    expect(x.v.estado()).toBeNull();
    x.v.tique(); await espera();
    expect(x.pegar).toHaveBeenCalledTimes(1);
    x.andar(3600_000); x.v.tique(); await espera();
    expect(x.v.estado()?.versao).toBe('0.5.0');
  });
  it('desligado não olha nem mostra, mas responde quando perguntam', async () => {
    const x = montar({ ligado: false });
    x.v.tique(); await espera();
    expect(x.pegar).not.toHaveBeenCalled();
    await x.v.olhar();
    expect(x.v.estado()).toBeNull();
    expect((await x.v.perguntar()).nova?.versao).toBe('0.5.0');
    // Quem perguntou precisa do botão.
    expect(x.v.estado()?.versao).toBe('0.5.0');
    x.v.dispensar();
    expect(x.v.estado()).toBeNull();
  });
  it('dispensada some, a próxima versão aparece, e perguntar traz de volta', async () => {
    const x = montar();
    await x.v.olhar(); x.v.dispensar();
    expect(x.v.estado()).toBeNull();
    x.pegar.mockResolvedValueOnce(lancamento('v0.6.0'));
    await x.v.olhar();
    expect(x.v.estado()?.versao).toBe('0.6.0');
    x.v.dispensar(); x.pegar.mockResolvedValueOnce(lancamento('v0.6.0'));
    await x.v.perguntar();
    expect(x.v.estado()?.versao).toBe('0.6.0');
  });
  it('na mais nova, ou em uma que ainda nem saiu, não mostra nada', async () => {
    for (const atual of ['0.5.0', '0.6.0-c']) { const x = montar({ atual }); await x.v.olhar(); expect(x.v.estado()).toBeNull(); expect(contarVersao(await x.v.perguntar()).texto).toContain(atual); }
  });
});

describe('perguntando', () => {
  const pedir = async (x: ReturnType<typeof montar>, args = {}) => { const abertos: string[] = []; const r = await ferramentasDeVersao(x.v, (u) => { abertos.push(u); })[0]!.executar(args, {} as Contexto); return { ...r, abertos }; };
  it('conta a versão e o que a nova traz, e só abre se pedirem', async () => {
    expect(await pedir(montar())).toMatchObject({ abertos: [], texto: 'Estou na 0.4.0, e já saiu a 0.5.0. O que mudou: Pesquisa a fundo; Word, Excel e PDF; Um(https://x.com) link. O botão está no alto da tela.' });
    expect((await pedir(montar(), { baixar: 'sim' })).abertos).toEqual(['https://github.com/vitormenoli/Menoli-Agent/releases/download/v0.5.0/Menoli-Windows.exe']);
    expect((await pedir(montar({ atual: '0.5.0' }), { baixar: 'sim' }))).toMatchObject({ abertos: [], texto: 'Estou na versão 0.5.0, a mais nova que saiu.' });
  });
  it('no aplicativo instalado, baixa sozinho e deixa o último clique para a pessoa', async () => {
    const baixar = vi.fn(() => true), abrir = vi.fn();
    const r = await ferramentasDeVersao(montar().v, abrir, baixar)[0]!.executar({ baixar: 'sim' }, {} as Contexto);
    expect(baixar).toHaveBeenCalledWith(expect.objectContaining({ versao: '0.5.0' }));
    expect(abrir).not.toHaveBeenCalled();
    expect(r.texto).toContain('o último clique é seu');
  });
  it('sem internet, diz a versão e o motivo', async () => {
    const x = montar(); x.pegar.mockRejectedValue(new Error('rede'));
    await expect(pedir(x)).rejects.toThrow('Estou na versão 0.4.0. Não consegui olhar');
  });
  it.each(['qual a sua versão?', 'Qual é a sua versão', 'em qual versão você está?', 'que versão é essa sua'.replace(' é essa sua', ' você está'), 'tem versão nova?', 'já saiu atualização sua?', 'tem alguma atualização do Menoli', 'você está atualizado?', 'se atualiza', 'atualiza o Menoli'])('%s', (t) => expect(interpretar(t, new Date())).toEqual({ acao: 'ver_versao', args: {} }));
  it.each(['baixa a versão nova', 'instala a atualização', 'baixa a nova versão do Menoli'])('%s', (t) => expect(interpretar(t, new Date())).toEqual({ acao: 'ver_versao', args: { baixar: 'sim' } }));
  it.each(['atualiza o OBS', 'atualiza', 'qual a versão do Node?', 'tem versão nova do Blender?', 'atualiza a planilha de gastos', 'baixa a versão nova do OBS', 'saiu versão nova do Windows?'])('outra coisa: %s', (t) => expect(interpretar(t, new Date())).not.toMatchObject({ acao: 'ver_versao' }));
  it.each([['não me avisa mais de versão nova', 'não'], ['para de avisar quando sair versão nova', 'não'], ['para de me avisar de atualizações', 'não'], ['me avisa quando sair uma versão nova', 'sim'], ['volta a avisar de atualização', 'sim']])('%s', (t, valor) => expect(interpretarAjuste(t)).toEqual({ acao: 'ajustar', args: { opcao: 'avisar_versao', valor } }));
});
