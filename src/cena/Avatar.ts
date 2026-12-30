import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { EstadoNucleo } from '../../nucleo/tipos';

const caixa = (l: number, a: number, p: number, raio: number, material: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh => {
  const m = new THREE.Mesh(new RoundedBoxGeometry(l, a, p, 3, raio), material);
  m.position.set(x, y, z);
  return m;
};

/** Personagem do canal, feito só com blocos: cabeça quadrada, cabelo preto, olhos brancos e camiseta verde. */
export class Avatar {
  readonly grupo = new THREE.Group();
  private readonly cabeca = new THREE.Group();
  private readonly olhos: THREE.Mesh[] = [];
  private readonly sobrancelhas: THREE.Mesh[] = [];
  private readonly boca: THREE.Mesh;
  private readonly bracos: THREE.Group[] = [];
  private readonly camisa = new THREE.MeshStandardMaterial({ color: '#77dd77', roughness: 0.75 });
  private relogio = 0;
  private piscar = 2;

  constructor() {
    const pele = new THREE.MeshStandardMaterial({ color: '#c98a60', roughness: 0.7 });
    const cabelo = new THREE.MeshStandardMaterial({ color: '#17181a', roughness: 0.6 });
    const branco = new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: '#ffffff', emissiveIntensity: 0.55 });
    const escuro = new THREE.MeshStandardMaterial({ color: '#3a1d18', roughness: 0.9 });

    this.cabeca.add(
      caixa(1.5, 1.36, 1.3, 0.16, pele),
      caixa(1.6, 0.42, 1.4, 0.13, cabelo, 0, 0.62, -0.02),
      caixa(1.6, 0.9, 0.34, 0.12, cabelo, 0, 0.3, -0.56),
      caixa(0.16, 0.5, 0.7, 0.06, cabelo, -0.76, 0.34, -0.12),
      caixa(0.16, 0.5, 0.7, 0.06, cabelo, 0.76, 0.34, -0.12),
      caixa(0.62, 0.2, 0.2, 0.07, cabelo, -0.32, 0.44, 0.64),
      caixa(0.44, 0.26, 0.2, 0.07, cabelo, 0.2, 0.47, 0.64),
      caixa(0.14, 0.3, 0.26, 0.05, pele, -0.8, -0.06, 0),
      caixa(0.14, 0.3, 0.26, 0.05, pele, 0.8, -0.06, 0),
    );
    for (const x of [-0.33, 0.33]) {
      const o = caixa(0.24, 0.3, 0.08, 0.04, branco, x, 0.02, 0.65);
      const s = caixa(0.3, 0.07, 0.08, 0.03, cabelo, x, 0.27, 0.66);
      this.olhos.push(o);
      this.sobrancelhas.push(s);
      this.cabeca.add(o, s);
    }
    this.boca = caixa(0.36, 0.09, 0.06, 0.025, escuro, 0, -0.36, 0.64);
    this.cabeca.add(this.boca);
    this.cabeca.position.y = 0.55;
    this.grupo.add(this.cabeca, caixa(0.5, 0.25, 0.45, 0.06, pele, 0, -0.2, 0), caixa(1.5, 1.35, 0.8, 0.18, this.camisa, 0, -0.95, 0));
    for (const lado of [-1, 1]) {
      const b = new THREE.Group();
      b.position.set(lado * 0.93, -0.45, 0);
      b.add(caixa(0.4, 0.62, 0.46, 0.12, this.camisa, 0, -0.2, 0), caixa(0.32, 0.6, 0.36, 0.1, pele, 0, -0.72, 0));
      this.bracos.push(b);
      this.grupo.add(b);
    }
    this.grupo.scale.setScalar(0.001);
    this.grupo.visible = false;
  }

  animar(dt: number, estado: EstadoNucleo, som: number, olhar: THREE.Vector2, aparecer: boolean, cor: THREE.Color, suave: number): void {
    const k = 1 - Math.exp(-dt * 5);
    const escala = this.grupo.scale.x + ((aparecer ? 1 : 0.001) - this.grupo.scale.x) * k;
    this.grupo.scale.setScalar(escala);
    this.grupo.visible = escala > 0.02;
    if (!this.grupo.visible) return;
    this.relogio += dt;
    const t = this.relogio;
    const ir = (o: THREE.Object3D, eixo: 'x' | 'y' | 'z', v: number) => { o.rotation[eixo] += (v - o.rotation[eixo]) * k; };
    this.camisa.color.copy(cor);
    this.grupo.position.y = Math.sin(t * 1.4) * 0.035 * suave;
    const pensa = estado === 'pensando';
    const faz = estado === 'trabalhando';
    ir(this.cabeca, 'y', pensa ? 0.38 : olhar.x * 0.42);
    ir(this.cabeca, 'x', (pensa ? -0.18 : faz ? 0.2 : olhar.y * 0.22) + som * 0.09);
    ir(this.cabeca, 'z', estado === 'ouvindo' ? 0.13 : estado === 'erro' ? -0.1 : Math.sin(t * 0.7) * 0.025 * suave);

    this.piscar -= dt;
    if (this.piscar < -0.13) this.piscar = 2 + Math.random() * 3.5;
    const aberto = this.piscar < 0 ? 0.1 : estado === 'dormindo' ? 0.72 : estado === 'ouvindo' ? 1.15 : 1;
    this.olhos.forEach((o) => { o.scale.y += (aberto - o.scale.y) * Math.min(1, k * 4); });
    this.sobrancelhas.forEach((s, i) => {
      s.position.y += ((estado === 'ouvindo' ? 0.33 : estado === 'erro' ? 0.23 : 0.27) - s.position.y) * k;
      ir(s, 'z', estado === 'erro' ? (i ? -0.35 : 0.35) : pensa && i ? 0.2 : 0);
    });
    const abre = estado === 'falando' ? 0.7 + som * 3.4 : estado === 'erro' ? 0.6 : 0.8;
    this.boca.scale.y += (abre - this.boca.scale.y) * Math.min(1, k * 4);
    this.boca.scale.x += ((estado === 'falando' ? 1 - som * 0.35 : pensa ? 0.6 : 1) - this.boca.scale.x) * k;
    this.bracos.forEach((b, i) => {
      const lado = i ? 1 : -1;
      const digita = faz ? -0.95 + Math.sin(t * 13 + i * 2) * 0.12 * suave : 0;
      const mao = pensa && i ? -1.9 : estado === 'falando' ? -0.35 - som * 0.5 : digita;
      ir(b, 'x', mao);
      ir(b, 'z', lado * (pensa && i ? -0.35 : 0.06));
    });
  }
}
