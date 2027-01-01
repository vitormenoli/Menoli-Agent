import '@fontsource-variable/space-grotesk';
import './navegador.css';
import { partesDoEndereco, type EstadoDoNavegador } from '../../nucleo/navegador';

const pegar = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const ponte = window.menoliNavegador;
const fazer = (qual: string, valor?: string | number): void => ponte?.fazer(qual, valor);
const campo = pegar<HTMLInputElement>('endereco');
let atual = '';

for (const qual of ['voltar', 'avancar', 'recarregar', 'nova', 'parar', 'assumir', 'feito']) pegar(qual).addEventListener('click', () => fazer(qual));
pegar('barra').addEventListener('submit', (e) => { e.preventDefault(); if (campo.value.trim()) { fazer('ir', campo.value); campo.blur(); } });
campo.addEventListener('focus', () => campo.select());
campo.addEventListener('keydown', (e) => { if (e.key === 'Escape') { campo.value = atual; campo.blur(); } });

function aba(a: EstadoDoNavegador['abas'][number], ativa: boolean): HTMLElement {
  const e = document.createElement('div');
  e.className = `aba${a.carregando ? ' carregando' : ''}`;
  e.setAttribute('role', 'tab');
  e.setAttribute('aria-selected', String(ativa));
  e.tabIndex = ativa ? 0 : -1;
  e.title = a.titulo;
  const nome = document.createElement('span');
  nome.textContent = a.titulo;
  const fechar = document.createElement('button');
  fechar.type = 'button';
  fechar.setAttribute('aria-label', `Fechar ${a.titulo}`);
  fechar.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" /></svg>';
  fechar.addEventListener('click', (ev) => { ev.stopPropagation(); fazer('fechar', a.id); });
  e.append(nome, fechar);
  e.addEventListener('click', () => fazer('ativar', a.id));
  e.addEventListener('auxclick', (ev) => { if (ev.button === 1) fazer('fechar', a.id); });
  e.addEventListener('keydown', (ev) => { if (ev.target === e && (ev.key === 'Enter' || ev.key === ' ')) { ev.preventDefault(); fazer('ativar', a.id); } });
  return e;
}

ponte?.aoMudar((m) => {
  const { estado: s, foco } = Object(m) as { estado?: EstadoDoNavegador; foco?: true };
  if (foco) { campo.focus(); campo.select(); }
  if (!s) return;
  document.body.style.setProperty('--cor', s.cor);
  pegar('abas').replaceChildren(...s.abas.map((a) => aba(a, a.id === s.ativa)));
  pegar<HTMLButtonElement>('voltar').disabled = !s.voltar;
  pegar<HTMLButtonElement>('avancar').disabled = !s.avancar;
  const carrega = s.abas.find((a) => a.id === s.ativa)?.carregando === true;
  pegar('recarregar').classList.toggle('carrega', carrega);
  pegar('recarregar').setAttribute('aria-label', carrega ? 'Parar de carregar' : 'Recarregar');
  if (s.endereco !== atual) { atual = s.endereco; if (document.activeElement !== campo) campo.value = atual; }
  const p = partesDoEndereco(s.endereco);
  pegar('site').textContent = p.site;
  pegar('resto').textContent = p.depois;
  pegar('inseguro').hidden = p.seguro !== false;
  campo.parentElement!.classList.toggle('pronto', p.site !== '');
  pegar('usando').hidden = s.usando === null;
  pegar('vez').hidden = !s.vez;
  pegar('assumir').hidden = s.vez !== '';
  pegar('vez-titulo').textContent = s.assumido ? 'Com você' : 'Sua vez';
  pegar('feito').textContent = s.assumido ? 'Devolver' : 'Já fiz';
  // Na vez da pessoa, o Esc é dela: fecha um aviso da página, e não o pedido.
  pegar('parar').querySelector('kbd')!.hidden = s.vez !== '';
  pegar('vez-texto').textContent = pegar('vez-texto').title = s.vez;
  pegar('quem').textContent = s.usando ?? '';
  pegar('titulo').textContent = s.erro ? 'Esta página não abriu' : 'Este navegador é do Menoli';
  pegar('explica').textContent = s.erro || 'Ele entra em sites, clica e preenche aqui, e o seu mouse continua livre. Os seus logins do Chrome ou do Edge não vêm para cá: se quiser que ele use uma conta sua, entre nela por aqui.';
});
