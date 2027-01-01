import { describe, expect, it } from 'vitest';
import { defeitosDaPagina } from '../servidor/conferirPagina';

const pagina = (corpo: string, script: string, marca = ''): string => `<!doctype html>\n<html><head><title>x</title></head>\n<body>\n${corpo}\n<script${marca}>\n${script}\n</script>\n</body></html>`;

describe('a página que a IA escreveu', () => {
  it('que funciona passa', () => {
    for (const html of [
      '<h1>Oi</h1>',
      pagina('<b id="t">0</b><button onclick="iniciar()">Iniciar</button><button onclick="zerar(); this.blur()">Zerar</button>', 'let n = 0, r;\nfunction iniciar() { r = setInterval(() => { document.getElementById("t").textContent = ++n; }, 1000); }\nconst zerar = () => { n = 0; };'),
      pagina('<div id=lista></div>', 'const l = document.getElementById("lista"); l.innerHTML = `<button id="novo">x</button>`; document.getElementById("novo").onclick = () => {};'),
      pagina('<button onclick="app.comecar()">x</button>', 'const app = { comecar() {} };'),
      pagina('<p></p>', 'const x = document.getElementById("talvez"); if (x) x.remove(); document.getElementById("outro")?.remove();'),
      pagina('<p></p>', 'const el = document.createElement("i"); el.id = "feito"; document.body.append(el); document.getElementById("feito").textContent = "1";'),
      pagina('<button onclick="menoli.avisar(\'Acabou\')">x</button>', 'const r = await menoli.perguntar("oi");', ' type="module"'),
      pagina('<script type="application/json">{ não é código</script>', 'JSON.parse("1");'),
      '<button onclick="abrir()">x</button><script src="app.js"></script>',
      '<!-- <script>quebrado( --> <p>oi</p>',
    ]) expect(defeitosDaPagina(html), html).toEqual([]);
  });
  it('com o HTML dentro do script: diz a linha', () => {
    // Foi o que o modelo de 4B fez com o cronômetro, e depois disse que estava pronto.
    expect(defeitosDaPagina(pagina('<h1>Cronômetro</h1>', 'let s = 0;\n<button onclick="iniciar()">Iniciar</button>\nfunction iniciar() {}'))).toEqual(['Há HTML dentro do <script>, na linha 7: <button onclick="iniciar()">Iniciar</button>. O HTML vai no <body>, fora do <script>.']);
  });
  it('com erro de escrita no JavaScript, ou o script sem fim', () => {
    expect(defeitosDaPagina(pagina('', 'function a() {\n  return 1;\n'))[0]).toContain('O JavaScript não abre');
    expect(defeitosDaPagina('<body>\n<script>\nlet a = 1;\n')).toEqual(['O <script> da linha 2 não foi fechado com </script>.']);
  });
  it('com botão que não chama nada e elemento que não existe', () => {
    expect(defeitosDaPagina(pagina('<button onclick="comecar()">x</button><b id="tempo"></b>', 'function iniciar() { document.getElementById("relogio").textContent = "1"; }'))).toEqual(['Um <button> chama comecar(), que não existe no JavaScript.', 'O JavaScript procura o elemento "relogio", que não existe na página.']);
  });
});
