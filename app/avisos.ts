import { Notification, type BrowserWindow } from 'electron';
import { lerAviso, type AvisoDoSistema } from '../nucleo/avisos';

interface Pecas {
  grande(): BrowserWindow | null;
  /** A barra rápida e a janelinha do canto já mostram a resposta. */
  respostaAVista(): boolean;
  mostrar(): void;
}

/** As notificações do sistema. Só existem quando a janela do Menoli não está na frente, e não aprovam nada: o clique abre a janela. */
export class AvisosDoSistema {
  /** Guardadas aqui: sem isto, o Electron as joga fora e o clique não funciona. */
  private readonly abertas = new Map<string, { n: Notification; tipo: AvisoDoSistema['tipo'] }>();

  constructor(private readonly p: Pecas) {}

  receber(m: unknown): void {
    const a = lerAviso(m);
    if (!a) return;
    if ('fechar' in a) return this.fechar(a.fechar);
    this.avisar(a.avisar);
  }

  /** A pessoa voltou para a janela: o que estava avisado ela já está vendo. */
  limpar(): void { for (const id of [...this.abertas.keys()]) this.fechar(id); }

  private fechar(id: string): void {
    const a = this.abertas.get(id);
    this.abertas.delete(id);
    a?.n.close();
  }

  private avisar(a: AvisoDoSistema): void {
    const j = this.p.grande();
    // Alguns sistemas ainda chamam de "com foco" a janela que acabou de sumir.
    const naFrente = j?.isFocused() && j.isVisible() && !j.isMinimized();
    if (!j || naFrente || !Notification.isSupported() || (a.tipo === 'resposta' && this.p.respostaAVista())) return;
    // Uma resposta nova toma o lugar da anterior, em vez de empilhar.
    if (a.tipo === 'resposta') for (const [id, x] of this.abertas) if (x.tipo === 'resposta') this.fechar(id);
    const n = new Notification({ title: a.titulo, body: a.texto, silent: a.calado, ...(a.tipo === 'cartao' ? { timeoutType: 'never' as const } : {}) });
    n.on('click', () => { this.abertas.delete(a.id); this.p.mostrar(); });
    n.on('close', () => { if (this.abertas.get(a.id)?.n === n) this.abertas.delete(a.id); });
    this.abertas.set(a.id, { n, tipo: a.tipo });
    n.show();
    // Atrás de outro programa, o botão da barra de tarefas pisca até a pessoa voltar.
    if (a.tipo === 'cartao' && j.isVisible()) j.flashFrame(true);
  }
}
