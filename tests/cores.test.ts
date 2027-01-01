import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { linguaDe, linguaDoArquivo, pintar, pintarLinha, PintorDeResposta, recortar, type Cor } from '../nucleo/cores';
import { partes } from '../nucleo/marcas';

/** "palavra:const|nome:f" só com o que ganhou cor. */
const ver = (texto: string, lingua: string, antes = '') => pintarLinha(texto, lingua, antes).pedacos.flatMap((p) => (p.cor ? [`${p.cor}:${p.texto}`] : [])).join('|');

describe('as cores de uma linha', () => {
  it.each<[string, string, string]>([
    ['js', 'const a = soma(1, "dois"); // fim', 'palavra:const|nome:soma|numero:1|texto:"dois"|comentario:// fim'],
    ['js', "x = a / b / c; y = /[/'\"]+/gi.test(s)", "texto:/[/'\"]+/gi|nome:test"],
    ['js', 'return <Botao cor="x">{n}</Botao>', 'palavra:return|nome:<Botao|texto:"x"|nome:</Botao'],
    ['js', 'const m = new Map<string, number>()', 'palavra:const|palavra:new|palavra:string|palavra:number'],
    ['js', "const ação = 'não // isto'", "palavra:const|texto:'não // isto'"],
    ['json', '{ "nome": "Ana", "idade": 30, "ok": true }', 'nome:"nome"|texto:"Ana"|nome:"idade"|numero:30|nome:"ok"|palavra:true'],
    ['css', '.botao:hover { color: #22c55e; margin: 4px; }', 'nome:color|numero:#22c55e|nome:margin|numero:4px'],
    ['py', '@rota("/") # inicio', 'nome:@rota|texto:"/"|comentario:# inicio'],
    ['py', "def oi(x): return f'{x}' if x else None", "palavra:def|nome:oi|palavra:return|texto:f'{x}'|palavra:if|palavra:else|palavra:None"],
    ['sh', 'npm install --save-dev vite # pronto', 'nome:npm|comentario:# pronto'],
    ['sh', 'for f in *.txt; do echo "$f"; done', 'palavra:for|palavra:in|palavra:do|nome:echo|texto:"$f"|palavra:done'],
    ['ps', 'Get-ChildItem $env:TEMP | Where-Object { $_.Length -gt 5 }', 'nome:Get-ChildItem|nome:$env:TEMP|nome:Where-Object|nome:$_|numero:5'],
    ['sql', "SELECT nome FROM gente WHERE id = 3 -- só um", 'palavra:SELECT|palavra:FROM|palavra:WHERE|numero:3|comentario:-- só um'],
    ['rs', "fn maior<'a>(c: char) { println!(\"{}\", 'x') }", "palavra:fn|nome:'a|palavra:char|nome:println!|texto:\"{}\"|texto:'x'"],
    ['c', '#include <stdio.h>', 'nome:#include'],
    ['yaml', '- nome: Ana # eu', 'nome:nome|comentario:# eu'],
    ['ini', 'CHAVE=valor # nota', 'nome:CHAVE|comentario:# nota'],
    ['html', '<a href="x" hidden>Oi</a><!-- fim -->', 'nome:<a|palavra:href|texto:"x"|nome:>|nome:</a>|comentario:<!-- fim -->'],
    ['diff', '-saiu', 'sai:-saiu'],
  ])('%s: %s', (l, t, e) => expect(ver(t, l)).toBe(e));
  it('o que fica aberto continua na linha de baixo', () => {
    const de = (t: string, l: string) => pintar(t, l)!.map((x) => x.pedacos.map((p) => `${p.cor || '-'}:${p.texto}`).join('|'));
    expect(de('a /* um\ndois */ 1', 'js')).toEqual(['-:a |comentario:/* um', 'comentario:dois */|-: |numero:1']);
    expect(de('`um ${x}\n\\` dois` 1', 'js')).toEqual(['texto:`um ${x}', 'texto:\\` dois`|-: |numero:1']);
    expect(de('"""um\n\ndois"""', 'py')).toEqual(['texto:"""um', '', 'texto:dois"""']);
    expect(de('<script\n type="module">\nlet a = 1 /* x\n*/\n</script>\n<p>let</p>', 'html')).toEqual(['nome:<script', '-: |palavra:type|-:=|texto:"module"|nome:>', 'palavra:let|-: a = |numero:1|-: |comentario:/* x', 'comentario:*/', 'nome:</script>', 'nome:<p>|-:let|nome:</p>']);
  });
});

describe('sem mudar nada', () => {
  const LINGUAS = ['js', 'json', 'css', 'py', 'sh', 'ps', 'bat', 'sql', 'java', 'cs', 'c', 'go', 'rs', 'php', 'rb', 'swift', 'dart', 'lua', 'yaml', 'ini', 'docker', 'html', 'diff'];
  const junto = (t: string, l: string) => pintar(t, l)!.map((x) => x.pedacos.map((p) => p.texto).join('')).join('\n');
  it('o texto sai igual ao que entrou, em todas as linguagens', () => {
    const pecas = ['"', "'", '`', '/', '*', '//', '/*', '*/', '<!--', '-->', '<', '>', '</script', '<script>', '#', '\\', '\n', ' ', 'a', 'é', '😀', '1', '$', '{', '}', '[', ']', '(', '=', ':', '--', '"""', '@', '%', '<#', '#>', ';'];
    let n = 7;
    const sorte = () => (n = (n * 1103515245 + 12345) % 2147483648) / 2147483648;
    for (const l of LINGUAS) for (let k = 0; k < 150; k++) {
      const t = Array.from({ length: 40 }, () => pecas[Math.floor(sorte() * pecas.length)]).join('');
      expect(junto(t, l), `${l}: ${JSON.stringify(t)}`).toBe(t);
    }
  });
  it('e nos arquivos de verdade deste projeto', () => {
    for (const f of [...readdirSync('nucleo').filter((x) => x.endsWith('.ts')).slice(0, 40).map((x) => `nucleo/${x}`), 'src/estilo.css', 'index.html', 'package.json']) {
      const t = readFileSync(f, 'utf8').slice(0, 90_000);
      expect(junto(t, linguaDoArquivo(f))).toBe(t);
    }
  });
  it('grande demais aparece sem cor, e o pior caso não trava', () => {
    expect(pintar('a'.repeat(100_001), 'js')).toBeNull();
    expect(pintar('a', '')).toBeNull();
    expect(ver('x'.repeat(2001), 'js')).toBe('');
    const desde = performance.now();
    for (const l of LINGUAS) for (const t of ['/', '[', '"', '(', '<a ', 'a-', 'a:', '/* ', '\\', '$', '#', '= /[', '9', ' ']) pintar(`${t.repeat(1990 / t.length)}\n`.repeat(5), l);
    expect(performance.now() - desde).toBeLessThan(6000);
  });
  it('chegando aos poucos, a linha pronta não é pintada de novo', () => {
    const a = pintar('const a = 1\nlet b', 'js')!, b = pintar('const a = 1\nlet b = 2\nc', 'js', a)!;
    expect(b[0]).toBe(a[0]);
    expect(b[1]).not.toBe(a[1]);
    // Um comentário aberto antes muda a cor do resto.
    expect(pintar('/* a = 1\nlet b = 2', 'js', b)![1]).not.toBe(b[1]);
  });
  it('corta no lugar certo', () => expect(recortar(pintarLinha('let ab = 1', 'js').pedacos, 2, 6)).toEqual([{ cor: 'palavra', texto: 't' }, { cor: '', texto: ' ab' }]));
});

it('sabe a linguagem pela cerca e pelo nome do arquivo', () => {
  expect(['ts', 'TSX', '{.python}', 'js title="a"', 'c++', 'C#', 'jsonc', 'constructor', 'mermaid', ''].map(linguaDe)).toEqual(['js', 'js', 'py', 'js', 'c', 'cs', 'json', '', '', '']);
  expect(['C:\\site\\App.TSX', '/a/Dockerfile', '.env.local', 'leia.md', 'sem', 'a.b.py'].map(linguaDoArquivo)).toEqual(['js', 'docker', 'ini', '', '', 'py']);
  expect(partes('```ts\nlet a\n```\n```\nsolto\n```')).toEqual([{ tipo: 'codigo', texto: 'let a', lingua: 'js' }, { tipo: 'codigo', texto: 'solto' }]);
});

describe('no terminal', () => {
  const novo = () => new PintorDeResposta((c: Cor, t) => `<${c}>${t}</>`);
  const RESPOSTA = 'Oi, `x` aqui:\n```ts\nconst a = 1\n/* b\nc */\n```\nFim ``` junto.\n\n  ~~~py\nNone\n~~~\n```txt\nif\n```\nTchau';
  const CERTO = 'Oi, `x` aqui:\n```ts\n<palavra>const</> a = <numero>1</>\n<comentario>/* b</>\n<comentario>c */</>\n```\nFim ``` junto.\n\n  ~~~py\n<palavra>None</>\n~~~\n```txt\nif\n```\nTchau';
  it('dá no mesmo de uma vez ou letra por letra', () => {
    for (const passo of [1, 2, 3, 7, 1000]) {
      const p = novo();
      let s = '';
      for (let i = 0; i < RESPOSTA.length; i += passo) s += p.juntar(RESPOSTA.slice(i, i + passo));
      expect(s + p.acabar(), `de ${passo} em ${passo}`).toBe(CERTO);
    }
  });
  it('fora de um bloco a letra aparece na hora, e nada se perde no meio de uma linha', () => {
    const p = novo();
    expect(p.juntar('Ol')).toBe('Ol');
    expect(p.juntar('á\n```js\nlet')).toBe('á\n```js\n');
    expect(p.soltar()).toBe('let');
    expect(p.juntar(' a\nvar')).toBe(' a\n');
    expect(p.acabar()).toBe('<palavra>var</>');
    expect(p.juntar('let a')).toBe('let a');
  });
});
