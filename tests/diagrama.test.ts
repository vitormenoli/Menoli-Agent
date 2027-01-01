import { describe, expect, it } from 'vitest';
import { PintorDeResposta } from '../nucleo/cores';
import { arrumarDiagrama, desenharDiagrama, desenhistaDeTexto, diagramaDaCerca, diagramaEmTexto, MAX_DIAGRAMA, NO_PAPEL, palavrasDoDiagrama, semChaveSobrando, type CoresDoDiagrama } from '../nucleo/diagrama';
import { lerDocumento } from '../nucleo/documentos/ler';
import { partes } from '../nucleo/marcas';
import { paraFalar } from '../nucleo/texto';
import { fazerDocumento } from '../servidor/documentos';

const ESCURO: CoresDoDiagrama = { cor: '#77dd77', fundo: '#090c0a', chapa: '#121815', texto: '#e7eae7', suave: '#a7b0a8' };
const FLUXO = 'flowchart TD\n  A["Pessoa fala"] --> B{"Precisa de ferramenta?"}\n  B -->|Sim| C["Usa a ferramenta"]\n  B -->|Não| D["Responde"]';
const bloco = (t: string): string => `Olha:\n\n\`\`\`mermaid\n${t}\n\`\`\`\nFim.`;

describe('acha o diagrama na resposta', () => {
  it('pelo nome, pelo tipo na cerca ou pelo começo que só ele tem', () => {
    expect(diagramaDaCerca('mermaid', 'qualquer coisa')).toBe('qualquer coisa');
    expect(diagramaDaCerca(' {.mermaid}', FLUXO)).toBe(FLUXO);
    expect(diagramaDaCerca('mindmap', '  root((A))')).toBe('mindmap\n  root((A))');
    expect(diagramaDaCerca('mindmap', 'mindmap\n  A')).toBe('mindmap\n  A');
    expect(diagramaDaCerca('', FLUXO)).toBe(FLUXO);
    expect(diagramaDaCerca('', 'graph LR\n A-->B')).not.toBe('');
  });
  it('não confunde com outro código', () => {
    for (const [dito, t] of [['', 'graph = {}\ngraph.add(1)'], ['', 'pie\nmaçã'], ['', 'timeline'], ['txt', FLUXO], ['bash', 'gantt --help'], ['', 'block\n  echo oi']] as const) expect(diagramaDaCerca(dito, t), `${dito}|${t}`).toBe('');
  });
  it('na resposta inteira, no meio do caminho e cortada', () => {
    expect(partes(bloco('mindmap\n  A'))).toEqual([{ tipo: 'paragrafo', trechos: [{ tipo: 'texto', texto: 'Olha:' }] }, { tipo: 'codigo', texto: 'mindmap\n  A', diagrama: 'mindmap\n  A' }, { tipo: 'paragrafo', trechos: [{ tipo: 'texto', texto: 'Fim.' }] }]);
    expect(partes('```mermaid\nmindmap\n  A')).toEqual([{ tipo: 'codigo', texto: 'mindmap\n  A', diagrama: 'mindmap\n  A', chegando: true }]);
    expect(partes('```ts\nlet a')).toEqual([{ tipo: 'codigo', texto: 'let a', lingua: 'js' }]);
  });
  it('o texto do diagrama nunca é lido em voz alta', () => { expect(paraFalar(bloco(FLUXO))).not.toMatch(/flowchart|Precisa/); });
});

describe('desenha', () => {
  it.each([
    ['fluxo', FLUXO, 'Pessoa fala'], ['conversa', 'sequenceDiagram\n  Pessoa->>Menoli: Abre o Chrome\n  Menoli-->>Pessoa: Abri', 'Abre o Chrome'], ['mapa mental', 'mindmap\n  root((Canal))\n    Vídeos\n    Parcerias', 'Parcerias'],
    ['pizza', 'pie title Semana\n  "Gravar" : 40\n  "Editar" : 60', 'Gravar'], ['cronograma', 'gantt\n  dateFormat YYYY-MM-DD\n  section Vídeo\n  Roteiro :a1, 2027-01-04, 2d', 'Roteiro'], ['linha do tempo', 'timeline\n  2024 : Começo\n  2026 : Menoli', 'Começo'],
    ['estados', 'stateDiagram-v2\n  [*] --> Ouvindo\n  Ouvindo --> Pensando', 'Ouvindo'], ['tabelas', 'erDiagram\n  CLIENTE ||--o{ PEDIDO : faz', 'PEDIDO'], ['classes', 'classDiagram\n  Animal <|-- Gato', 'Gato'],
  ])('%s', async (_, codigo, palavra) => {
    for (const cores of [ESCURO, NO_PAPEL]) {
      const d = await desenharDiagrama(codigo, cores);
      expect(d.svg).toMatch(new RegExp(`^<svg [^>]*width="${d.largura}" height="${d.altura}"`));
      expect(d.svg).not.toMatch(/foreignObject|<script|NaN|undefined/);
      expect(Math.min(d.largura, d.altura)).toBeGreaterThan(20);
      expect(palavrasDoDiagrama(d.svg)).toContain(palavra);
    }
  });
  it('conserta o erro mais comum dos modelos, e diz quando não tem jeito', async () => {
    const d = await desenharDiagrama('flowchart TD\n  A[Abre (o app)] --> B{Tem [x]?}\n  B -->|sim (ok)| C[Fim]', ESCURO);
    expect(palavrasDoDiagrama(d.svg)).toMatch(/Abre \(o app\).*Tem \[x\]\?/s);
    expect(arrumarDiagrama('flowchart TD\n A["ok (x)"] --> B[(Banco)] --> C((Fim)) --> D[[Sub]] --> E{{Hex}}')).toBe('flowchart TD\n A["ok (x)"] --> B[(Banco)] --> C((Fim)) --> D[[Sub]] --> E{{Hex}}');
    expect(arrumarDiagrama('mindmap\n  A (b) [c (d)]')).toBe('mindmap\n  A (b) [c (d)]');
    await expect(desenharDiagrama('flowchart TD\n  A[Abre --> B{{', ESCURO)).rejects.toThrow();
    await expect(desenharDiagrama('isto não é um diagrama', ESCURO)).rejects.toThrow();
    await expect(desenharDiagrama(`flowchart TD\n${'A-->B\n'.repeat(MAX_DIAGRAMA / 4)}`, ESCURO)).rejects.toThrow('grande demais');
  });
  it('a chave que sobrou vira o losango da pergunta, ou some', async () => {
    const cru = 'flowchart TD\n  A[Resposta] --> B["{Correto?}"]\n  B -->|{Sim}| C[{Errado}]\n  B --> D{"{Tem mais?}"} --> E{{Hex}} --> F[("{banco}")] --> G["usa {nome} aqui"]';
    expect(semChaveSobrando(cru)).toBe('flowchart TD\n  A[Resposta] --> B{"Correto?"}\n  B -->|"Sim"| C["Errado"]\n  B --> D{"Tem mais?"} --> E{{Hex}} --> F[("{banco}")] --> G["usa {nome} aqui"]');
    const ditas = palavrasDoDiagrama((await desenharDiagrama('flowchart TD\n  A["{Correto?}"] --> B[{Errado}]', ESCURO)).svg);
    expect(ditas).toMatch(/Correto\?.*Errado/s);
    expect(ditas).not.toMatch(/[{}]/);
    expect(semChaveSobrando('classDiagram\n  class A["{x}"]')).toBe('classDiagram\n  class A["{x}"]');
  });
  it('o que vem dentro do texto não vira código, e não muda as travas', async () => {
    const d = await desenharDiagrama('---\nconfig:\n  securityLevel: loose\n  themeCSS: "* { background: url(https://x.invalid/a) }"\n---\nflowchart TD\n  A["<img src=x onerror=alert(1)><script>alert(2)</script>"] --> B\n  click B "javascript:alert(3)"\n  click A call alert(4)', ESCURO);
    expect(d.svg).not.toMatch(/<img|<script|<[^>]+\son\w+=|href="javascript|x\.invalid/i);
  });
});

describe('feito de letras', () => {
  it('cabe na largura pedida', async () => {
    const t = await diagramaEmTexto(FLUXO, 60);
    expect(t).toContain('Pessoa fala');
    expect(t).toMatch(/[┌╭]/);
    expect(Math.max(...t.split('\n').map((l) => l.length))).toBeLessThanOrEqual(60);
  });
  it('no terminal, entra no lugar do bloco, de uma vez ou letra por letra', async () => {
    const desenhar = await desenhistaDeTexto();
    const certo = `Olha:\n\n${desenhar(FLUXO, 80)!}\nFim.`;
    for (const passo of [1, 3, 1000]) {
      const p = new PintorDeResposta((_, t) => t, (c) => desenhar(c, 80));
      let s = '';
      const r = bloco(FLUXO);
      for (let i = 0; i < r.length; i += passo) s += p.juntar(r.slice(i, i + passo));
      expect(s + p.acabar(), `de ${passo} em ${passo}`).toBe(certo);
    }
  });
  it('sem desenhista ou com erro, o texto sai como veio', () => {
    const r = bloco('flowchart TD\n  A[ --> {{');
    for (const d of [undefined, () => null]) { const p = new PintorDeResposta((_, t) => t, d); expect(p.juntar(r) + p.acabar()).toBe(r); }
    const cortada = new PintorDeResposta((_, t) => t, () => null);
    expect(cortada.juntar('```mermaid\nmindmap\n  A')).toBe('');
    expect(cortada.soltar()).toBe('');
    expect(cortada.acabar()).toBe('```mermaid\nmindmap\n  A');
    expect(cortada.juntar('oi')).toBe('oi');
  });
});

describe('nos documentos', () => {
  const noPdf = async (t: string): Promise<string> => { let html = ''; await fazerDocumento('.pdf', 'a', t, (h) => { html = h; return Promise.resolve(new Uint8Array(1)); }); return html; };
  it('no PDF vai o desenho, e o que tem erro fica como texto', async () => {
    const html = await noPdf(`${bloco(FLUXO)}\n\n\`\`\`mermaid\nflowchart TD\n  A[ --> {{\n\`\`\`\n\n\`\`\`ts\nlet a\n\`\`\``);
    expect(html.match(/<figure><svg/g)).toHaveLength(1);
    expect(html).toContain('<pre>flowchart TD\n  A[ --&gt; {{</pre>');
    expect(html).toContain('<pre>let a</pre>');
    expect(html).not.toMatch(/Precisa de ferramenta\?"}/);
  });
  it('no Word e nos slides vai feito de letras', async () => {
    for (const tipo of ['.docx', '.pptx']) {
      const b = Buffer.from(await fazerDocumento(tipo, 'a', `# Plano\r\n\r\n${bloco(FLUXO).replaceAll('\n', '\r\n')}`));
      const t = lerDocumento(new Uint8Array(b), tipo);
      expect(t).toMatch(/┌[\s\S]*Pessoa fala/);
      expect(t).not.toContain('flowchart TD\n  A[');
    }
  });
});
