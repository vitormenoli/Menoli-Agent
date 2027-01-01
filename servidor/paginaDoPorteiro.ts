const fugir = (t: string): string => t.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const ESTILO = `
:root{color-scheme:dark}*{box-sizing:border-box;margin:0}
body{min-height:100dvh;display:grid;place-items:center;padding:24px;background:#080a09;color:#eef3ef;font:16px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif}
main{width:100%;max-width:380px}h1{font-size:28px;font-weight:600;color:#6fdd7f;letter-spacing:-.01em}
p{margin-top:6px;color:#a9b3ac}form{display:grid;gap:14px;margin-top:26px}label{display:grid;gap:6px;font-size:14px;color:#a9b3ac}
input{width:100%;padding:12px 14px;border:1px solid #2b332d;border-radius:10px;background:#0f1310;color:#eef3ef;font:inherit;font-size:16px}
input:focus-visible,button:focus-visible{outline:2px solid #6fdd7f;outline-offset:2px}
button{padding:12px 16px;border:0;border-radius:10px;background:#6fdd7f;color:#07110a;font:inherit;font-weight:600;cursor:pointer}button:disabled{opacity:.6;cursor:default}
.link{margin-top:18px;padding:4px 0;background:none;color:#a9b3ac;font-weight:400;font-size:14px;text-decoration:underline;text-underline-offset:3px}
[role=alert]{min-height:24px;margin-top:14px;color:#ff9a8d}[hidden]{display:none}`;

const PROGRAMA = `
const $=(s)=>document.querySelector(s),f=$('form'),aviso=$('[role=alert]'),troca=$('.link');let jeito=document.body.dataset.jeito;
const campos={criar:['codigo','senha'],entrar:['senha'],parear:['codigo']};
const ajeitar=()=>{for(const n of ['codigo','senha']){const c=f.elements[n],tem=campos[jeito].includes(n);c.closest('label').hidden=!tem;c.required=tem}
f.elements.senha.autocomplete=jeito==='criar'?'new-password':'current-password';$('form button').textContent=jeito==='criar'?'Criar senha e entrar':'Entrar';
if(troca){troca.textContent=jeito==='entrar'?'Entrar com um código':'Entrar com a senha'}aviso.textContent='';f.elements[campos[jeito][0]].focus()};
const veio=/^#c=([\\w-]+)$/.exec(location.hash)?.[1];
if(veio){history.replaceState(null,'','/');f.elements.codigo.value=veio;if(jeito==='entrar')jeito='parear'}
if(troca)troca.onclick=()=>{jeito=jeito==='entrar'?'parear':'entrar';ajeitar()};
const de=navigator.userAgent,nome=(/iPhone|iPad/.test(de)?'iPhone':/Android/.test(de)?'Android':/Windows/.test(de)?'Windows':/Mac/.test(de)?'Mac':'Linux')+', navegador';
f.onsubmit=async(e)=>{e.preventDefault();const b=$('form button');b.disabled=true;aviso.textContent='';
try{const r=await fetch('/porta/'+jeito,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({senha:f.elements.senha.value,codigo:f.elements.codigo.value,nome})});
if(r.ok)return location.replace('/');aviso.textContent=(await r.json()).erro||'Não deu certo. Tente de novo.'}catch{aviso.textContent='Não consegui falar com o servidor.'}b.disabled=false};
ajeitar();`;

/** A única coisa que alguém de fora vê. Não conta versão, nem nada de dentro. */
export function paginaDoPorteiro(nome: string, novo: boolean, nonce: string): string {
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${fugir(nome)}</title><style nonce="${nonce}">${ESTILO}</style></head>
<body data-jeito="${novo ? 'criar' : 'entrar'}"><main><h1>${fugir(nome)}</h1><p>${novo ? 'Crie a sua senha. O código apareceu no terminal do servidor.' : 'Entre para continuar.'}</p>
<form><label>Código<input name="codigo" autocomplete="one-time-code" autocapitalize="characters" spellcheck="false" placeholder="XXXX-XXXX-XXXX"></label><label>Senha<input name="senha" type="password" maxlength="200"></label><button>Entrar</button></form>
<p role="alert"></p>${novo ? '' : '<button class="link" type="button">Entrar com um código</button>'}</main><script nonce="${nonce}">${PROGRAMA}</script></body></html>`;
}
