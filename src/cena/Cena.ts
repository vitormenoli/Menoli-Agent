import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { nuvemDe } from '../../nucleo/formas';
import type { Config, Desenho, EstadoNucleo } from '../../nucleo/tipos';
import { nivel } from '../voz/audio';
import { Avatar } from './Avatar';
import { Embalo, giro } from './giro';
import { Folego, semPlaca, type NivelDaCena } from './folego';
import { MODOS, PALETAS } from './paletas';
import { aoMudarTela, emOutroPrograma, ninguemPorPerto, telaVisivel } from '../visivel';

const RUIDO = /* glsl */ `
vec3 mod289(vec3 x){return x-floor(x*(1./289.))*289.;} vec4 mod289(vec4 x){return x-floor(x*(1./289.))*289.;}
vec4 permute(vec4 x){return mod289(((x*34.)+1.)*x);} vec4 raiz(vec4 r){return 1.79284291400159-.85373472095314*r;}
float ruido(vec3 v){const vec2 C=vec2(1./6.,1./3.);const vec4 D=vec4(0.,.5,1.,2.);
vec3 i=floor(v+dot(v,C.yyy));vec3 x0=v-i+dot(i,C.xxx);vec3 g=step(x0.yzx,x0.xyz);vec3 l=1.-g;vec3 i1=min(g.xyz,l.zxy);vec3 i2=max(g.xyz,l.zxy);
vec3 x1=x0-i1+C.xxx;vec3 x2=x0-i2+C.yyy;vec3 x3=x0-D.yyy;i=mod289(i);
vec4 p=permute(permute(permute(i.z+vec4(0.,i1.z,i2.z,1.))+i.y+vec4(0.,i1.y,i2.y,1.))+i.x+vec4(0.,i1.x,i2.x,1.));
float n_=.142857142857;vec3 ns=n_*D.wyz-D.xzx;vec4 j=p-49.*floor(p*ns.z*ns.z);vec4 x_=floor(j*ns.z);vec4 y_=floor(j-7.*x_);
vec4 x=x_*ns.x+ns.yyyy;vec4 y=y_*ns.x+ns.yyyy;vec4 h=1.-abs(x)-abs(y);vec4 b0=vec4(x.xy,y.xy);vec4 b1=vec4(x.zw,y.zw);
vec4 s0=floor(b0)*2.+1.;vec4 s1=floor(b1)*2.+1.;vec4 sh=-step(h,vec4(0.));vec4 a0=b0.xzyw+s0.xzyw*sh.xxyy;vec4 a1=b1.xzyw+s1.xzyw*sh.zzww;
vec3 p0=vec3(a0.xy,h.x);vec3 p1=vec3(a0.zw,h.y);vec3 p2=vec3(a1.xy,h.z);vec3 p3=vec3(a1.zw,h.w);
vec4 norm=raiz(vec4(dot(p0,p0),dot(p1,p1),dot(p2,p2),dot(p3,p3)));p0*=norm.x;p1*=norm.y;p2*=norm.z;p3*=norm.w;
vec4 m=max(.6-vec4(dot(x0,x0),dot(x1,x1),dot(x2,x2),dot(x3,x3)),0.);m=m*m;return 42.*dot(m*m,vec4(dot(p0,x0),dot(p1,x1),dot(p2,x2),dot(p3,x3)));}`;

const PONTOS_V = /* glsl */ `
attribute float sorte; attribute vec3 destino; attribute vec4 dirA,dirB,corA,corB;
uniform float tempo,onda,aperto,som,caos,tamanho,troca,bolaA,bolaB; varying float vLuz,vBorda,vBola,vFrente; varying vec4 vCor; ${RUIDO}
void main(){
  // Cada ponto sai em uma hora: a forma se desmancha e se monta, em vez de deslizar inteira.
  float e=smoothstep(0.,1.,clamp(troca*1.6-sorte*.6,0.,1.));
  float bola=mix(bolaA,bolaB,e);
  vec3 lugar=mix(position,destino,e);
  vec4 dir=mix(dirA,dirB,e);
  vec3 n=normalize(dir.xyz+vec3(0.,0.,1e-4));
  vCor=mix(corA,corB,e); vBola=bola;
  vec3 onde=mix(lugar*1.05,n*1.7,bola);
  float r=ruido(onde+vec3(0.,tempo*.35,tempo*.2));
  float fino=ruido(onde*2.94+tempo*.8);
  float d=1.+r*onda*(1.+som*2.2)+fino*(.015+som*.13);
  d+=caos*.28*step(.86,sorte)*ruido(vec3(sorte*90.,tempo*2.,0.));
  float solta=smoothstep(.93,1.,sorte)*(.25+som*.9);
  vec3 p=lugar*aperto+n*mix(1.4,length(lugar),bola)*aperto*(d-1.+solta*abs(fino))*mix(.3,1.,bola);
  p+=n*sin(e*3.14159)*(.25+sorte*.7);
  vec4 mv=modelViewMatrix*vec4(p,1.);
  vec3 vn=normalize(normalMatrix*n);
  vBorda=1.-abs(vn.z); vFrente=smoothstep(-.7,.4,vn.z);
  // A fala mexe a forma. A luz sobe pouco, senão tudo vira branco.
  vLuz=mix(.5,.35,bola)+.65*smoothstep(-.4,.7,r+som*.25)+dir.w*(.7+som*.25);
  gl_PointSize=tamanho*(.55+sorte*.9+som*.3)*mix(1.55+dir.w*.35,1.,bola)/-mv.z;
  gl_Position=projectionMatrix*mv;
}`;
const PONTOS_F = /* glsl */ `
uniform vec3 base,claro; uniform float brilho,opaco,propria; varying float vLuz,vBorda,vBola,vFrente; varying vec4 vCor;
void main(){
  float a=smoothstep(.5,.08,length(gl_PointCoord-.5)); if(a<.02)discard;
  float da=vCor.a*propria;
  vec3 c=mix(mix(base,vCor.rgb,da),mix(claro,vCor.rgb*1.5+.06,da),vLuz*vLuz*.55+vBorda*.25);
  float corpo=mix(1.05+vBorda*.75+max(vLuz-1.,0.)*.8,.35+vBorda*1.05,vBola);
  float cobre=mix((.8+vBorda*.35)*mix(.1,1.,vFrente),.35+vBorda*.65,vBola);
  gl_FragColor=vec4(c*brilho*corpo,a*(.18+vLuz*.62)*mix(cobre,1.,opaco));
  #include <colorspace_fragment>

}`;
const MIOLO_V = /* glsl */ `uniform float tempo,som,onda; varying vec3 vN,vV; varying float vR; ${RUIDO}
void main(){vec3 n=normalize(position);vR=ruido(n*2.2+tempo*.5);vec3 p=position*(1.+vR*(onda*.7+som*.25));vec4 mv=modelViewMatrix*vec4(p,1.);vN=normalize(normalMatrix*n);vV=normalize(-mv.xyz);gl_Position=projectionMatrix*mv;}`;
const MIOLO_F = /* glsl */ `uniform vec3 base,claro;uniform float brilho,som,opaco;varying vec3 vN,vV;varying float vR;
void main(){float f=pow(1.-max(dot(vN,vV),0.),2.2);float veio=smoothstep(.06,0.,abs(vR))*.55;vec3 c=mix(mix(base*.16,base*1.5+.12,opaco),claro,f*.6+veio*(.5+som*.3));gl_FragColor=vec4(c*mix(brilho,1.,opaco),mix(.32,.55,opaco)+f*.6+veio*.3);
#include <colorspace_fragment>
}`;

const PONTOS: Record<NivelDaCena, number> = { minima: 2200, leve: 5000, normal: 14_000, alta: 30_000 };
const NITIDEZ: Record<NivelDaCena, number> = { minima: 0.75, leve: 1, normal: 1.5, alta: 2 };

interface Anel { grupo: THREE.Group; velocidade: number; material: THREE.MeshBasicMaterial; opacidade: number }

/** Mais o tempo até a tela virar, dá uns 30 quadros por segundo. */
const COCHILO = 26;
/** Com a pessoa em outro programa, uns 20: quem está de canto de olho não nota, e o PC é dela. */
const COCHILO_DE_CANTO = 42;
/** Sem ninguém por perto, uns 12. */
const COCHILO_LONGO = 70;

/** Cena em tela cheia: núcleo de partículas, anéis e, se a pessoa quiser, o avatar. */
export class Cena {
  private readonly render: THREE.WebGLRenderer;
  private readonly cena = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(38, 1, 0.1, 60);
  private readonly conjunto = new THREE.Group();
  private readonly nucleo = new THREE.Group();
  private readonly avatar = new Avatar();
  private readonly uni = {
    tempo: { value: 0 }, onda: { value: 0.07 }, aperto: { value: 1 }, som: { value: 0 }, caos: { value: 0 }, brilho: { value: 0.6 }, opaco: { value: 0 }, tamanho: { value: 20 },
    troca: { value: 1 }, bolaA: { value: 1 }, bolaB: { value: 1 }, propria: { value: 1 },
    base: { value: new THREE.Color() }, claro: { value: new THREE.Color() },
  };
  private pontos: THREE.Points | null = null;
  private aneis: Anel[] = [];
  private poeira: THREE.Points | null = null;
  private composer: EffectComposer | null = null;
  private bloom: UnrealBloomPass | null = null;
  private estado: EstadoNucleo = 'dormindo';
  private tamanho = 1;
  private config: Pick<Config, 'tema' | 'corpo' | 'qualidade' | 'tamanho' | 'brilho'> | null = null;
  private forma = '';
  private nuvem: ReturnType<typeof nuvemDe> | null = null;
  private miolo!: THREE.Mesh;
  private relogio = 0;
  private readonly alvo = { base: new THREE.Color(), claro: new THREE.Color() };
  private readonly ponteiro = new THREE.Vector2();
  private readonly embalo = new Embalo();
  private readonly inclina = new THREE.Vector2();
  private antes = 0;
  private quadro = 0;
  private soneca: ReturnType<typeof setTimeout> | undefined;
  private cochilou = 0;
  private pararDeOlhar: () => void = () => undefined;
  private entrada = 0;
  private ultimoAviso = 0;
  private readonly folego: Folego;
  private nuvemNova: (() => ReturnType<typeof nuvemDe>) | null = null;
  private readonly calmo = matchMedia('(prefers-reduced-motion: reduce)');
  private readonly observador: ResizeObserver;

  constructor(private readonly caixa: HTMLElement) {
    this.render = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'low-power' });
    this.render.toneMapping = THREE.ACESFilmicToneMapping;
    const gl = this.render.getContext();
    const placa = gl.getExtension('WEBGL_debug_renderer_info');
    this.folego = new Folego('normal', semPlaca(String(gl.getParameter(placa ? placa.UNMASKED_RENDERER_WEBGL : gl.RENDERER))));
    this.render.domElement.setAttribute('aria-hidden', 'true');
    caixa.append(this.render.domElement);
    this.camera.position.set(0, 0, 9);
    this.conjunto.add(this.nucleo, this.avatar.grupo);
    this.cena.add(this.conjunto, new THREE.HemisphereLight('#ffffff', '#1c2a20', 0.75));
    const sol = new THREE.DirectionalLight('#fff4e6', 1.15);
    sol.position.set(3, 4, 6);
    this.cena.add(sol);
    this.conjunto.position.y = 0.42;
    this.miolo = new THREE.Mesh(new THREE.IcosahedronGeometry(0.92, 24), new THREE.ShaderMaterial({ uniforms: this.uni, vertexShader: MIOLO_V, fragmentShader: MIOLO_F, transparent: true, depthWrite: false }));
    this.nucleo.add(this.miolo);
    this.observador = new ResizeObserver(() => this.medir());
    this.observador.observe(caixa);
    addEventListener('pointermove', this.mover, { passive: true });
    this.pararDeOlhar = aoMudarTela(this.visivel);
  }

  private mover = (e: PointerEvent): void => { this.ponteiro.set((e.clientX / innerWidth) * 2 - 1, (e.clientY / innerHeight) * 2 - 1); };
  private pausada = false;
  pausar(sim: boolean): void { this.pausada = sim; this.visivel(); }
  private visivel = (): void => {
    this.parar();
    if (telaVisivel() && !this.pausada) { this.antes = this.ultimoAviso = performance.now(); this.quadro = requestAnimationFrame(this.desenhar); }
  };

  mostrar(estado: EstadoNucleo): void {
    this.estado = estado;
    // Acorda na hora, sem esperar o fim do cochilo.
    if (this.soneca && estado !== 'dormindo') { clearTimeout(this.soneca); this.soneca = undefined; this.cochilou = 0; this.ultimoAviso = performance.now(); this.quadro = requestAnimationFrame(this.desenhar); }
  }
  private parar(): void { cancelAnimationFrame(this.quadro); clearTimeout(this.soneca); this.soneca = undefined; this.cochilou = 0; }
  /** Pedir um quadro a cada volta da tela, só para jogar metade fora, já custa processador e placa. Parado, ele cochila entre um e outro. */
  private proximo(): void {
    const parado = this.estado === 'dormindo' && !giro.segura && (this.folego.nivel === 'normal' || this.folego.nivel === 'alta');
    this.cochilou = !parado ? 0 : ninguemPorPerto() ? COCHILO_LONGO : emOutroPrograma() ? COCHILO_DE_CANTO : COCHILO;
    if (!parado) { this.quadro = requestAnimationFrame(this.desenhar); return; }
    this.soneca = setTimeout(() => { this.soneca = undefined; this.quadro = requestAnimationFrame(this.desenhar); }, this.cochilou);
  }

  configurar(c: Pick<Config, 'tema' | 'corpo' | 'forma' | 'qualidade' | 'tamanho' | 'brilho'>, desenhos: readonly Desenho[]): void {
    const novaQualidade = c.qualidade !== this.config?.qualidade;
    const novoTema = c.tema !== this.config?.tema;
    const primeira = !this.config;
    this.config = { tema: c.tema, corpo: c.corpo, qualidade: c.qualidade, tamanho: c.tamanho, brilho: c.brilho };
    const p = PALETAS[c.tema];
    this.alvo.base.set(p.base);
    this.alvo.claro.set(p.brilho);
    if (primeira) { this.uni.base.value.copy(this.alvo.base); this.uni.claro.value.copy(this.alvo.claro); }
    if (novoTema) {
      this.cena.background = new THREE.Color(p.fundo);
      this.cena.fog = new THREE.Fog(p.fundo, 9, 19);
      this.uni.opaco.value = c.tema === 'claro' ? 1 : 0;
    }
    const forma = `${c.forma}|${desenhos.find((d) => d.id === c.forma)?.pecas ?? ''}`;
    const novaForma = forma !== this.forma;
    this.forma = forma;
    if (novaQualidade) this.folego.recomecar(c.qualidade);
    this.nuvemNova = () => nuvemDe(c.forma, desenhos, PONTOS[this.folego.nivel]);
    if (novaQualidade || novaForma || !this.nuvem) this.nuvem = this.nuvemNova();
    if (novaQualidade || novoTema) this.montar();
    else if (novaForma) this.transformar();
    this.medir();
  }

  private montar(): void {
    const q = this.folego.nivel;
    const claro = this.config!.tema === 'claro';
    for (const o of [this.pontos, this.poeira]) if (o) { o.removeFromParent(); o.geometry.dispose(); (o.material as THREE.Material).dispose(); }
    for (const a of this.aneis) { a.grupo.removeFromParent(); a.grupo.traverse((o) => { if (o instanceof THREE.Mesh) o.geometry.dispose(); }); a.material.dispose(); }

    const nuvem = this.nuvem!;
    const g = new THREE.BufferGeometry();
    g.setAttribute('sorte', new THREE.BufferAttribute(Float32Array.from({ length: PONTOS[q] }, () => Math.random()), 1));
    for (const [nome, dados, lados] of [['position', nuvem.pos, 3], ['destino', nuvem.pos, 3], ['dirA', nuvem.dir, 4], ['dirB', nuvem.dir, 4], ['corA', nuvem.cor, 4], ['corB', nuvem.cor, 4]] as const) g.setAttribute(nome, new THREE.BufferAttribute(dados, lados));
    this.uni.troca.value = 1;
    this.uni.bolaA.value = this.uni.bolaB.value = nuvem.esfera ? 1 : 0;
    this.pontos = new THREE.Points(g, new THREE.ShaderMaterial({ uniforms: this.uni, vertexShader: PONTOS_V, fragmentShader: PONTOS_F, transparent: true, depthWrite: false, blending: claro ? THREE.NormalBlending : THREE.AdditiveBlending }));
    // Os pontos andam no shader: a caixa de antes não serve para saber se eles aparecem.
    this.pontos.frustumCulled = false;
    this.nucleo.add(this.pontos);

    this.aneis = [
      this.anel(2.18, 180, 0.05, [1.25, 0.1, 0], 0.16, 0.8, 0.78),
      this.anel(2.42, 96, 0.12, [1.42, -0.34, 0.2], -0.1, 0.65, 0.55),
      this.anel(2.72, 260, 0.035, [1.12, 0.42, -0.3], 0.07, 0.42, 0.9),
    ];

    const simples = q === 'leve' || q === 'minima';
    const m = simples ? 120 : 360;
    const po = new Float32Array(m * 3);
    for (let i = 0; i < m; i++) po.set([(Math.random() - 0.5) * 20, (Math.random() - 0.5) * 12, -Math.random() * 9 - 1], i * 3);
    const pg = new THREE.BufferGeometry();
    pg.setAttribute('position', new THREE.BufferAttribute(po, 3));
    this.poeira = new THREE.Points(pg, new THREE.PointsMaterial({ color: this.alvo.base, size: 0.025, transparent: true, opacity: claro ? 0.4 : 0.3, depthWrite: false }));
    this.cena.add(this.poeira);

    this.composer?.dispose();
    this.composer = null;
    this.bloom = null;
    if (!simples && !claro) {
      this.composer = new EffectComposer(this.render, new THREE.WebGLRenderTarget(256, 256, { type: THREE.HalfFloatType, samples: 4 }));
      this.composer.addPass(new RenderPass(this.cena, this.camera));
      this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.55, 0.65, 0.22);
      this.composer.addPass(this.bloom);
      this.composer.addPass(new OutputPass());
    }
  }

  /** Sai da forma de agora para a nova. Se a troca anterior não acabou, parte do destino dela. */
  private transformar(): void {
    const g = this.pontos?.geometry;
    const nuvem = this.nuvem!;
    if (!g) return;
    for (const [de, para, dados, lados] of [['position', 'destino', nuvem.pos, 3], ['dirA', 'dirB', nuvem.dir, 4], ['corA', 'corB', nuvem.cor, 4]] as const) {
      g.setAttribute(de, g.getAttribute(para));
      g.setAttribute(para, new THREE.BufferAttribute(dados, lados));
    }
    this.uni.bolaA.value = this.uni.bolaB.value;
    this.uni.bolaB.value = nuvem.esfera ? 1 : 0;
    this.uni.troca.value = 0;
  }

  /** Anel de tracinhos, com falhas, como o mostrador de um instrumento. */
  private anel(raio: number, partes: number, alto: number, giro: [number, number, number], velocidade: number, opacidade: number, cheio: number): Anel {
    const v: number[] = [];
    for (let i = 0; i < partes; i++) {
      if (((i / partes) * 3) % 1 > cheio) continue;
      const a = (i / partes) * Math.PI * 2;
      const t = alto * (i % 10 === 0 ? 2.4 : 1);
      const l = i % 10 === 0 ? 0.011 : 0.006;
      const ponto = (r: number, lado: number) => [Math.cos(a) * r - Math.sin(a) * lado, Math.sin(a) * r + Math.cos(a) * lado, 0];
      const [p, q, r, s] = [ponto(raio, -l), ponto(raio + t, -l), ponto(raio + t, l), ponto(raio, l)] as [number[], number[], number[], number[]];
      v.push(...p, ...q, ...r, ...p, ...r, ...s);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    const material = new THREE.MeshBasicMaterial({ color: this.alvo.base, transparent: true, opacity: opacidade, depthWrite: false, side: THREE.DoubleSide });
    const dentro = new THREE.Mesh(g, material);
    const grupo = new THREE.Group();
    grupo.rotation.set(...giro);
    grupo.add(dentro);
    this.conjunto.add(grupo);
    return { grupo, velocidade, material, opacidade };
  }

  private medir(): void {
    const { clientWidth: w, clientHeight: h } = this.caixa;
    if (!w || !h || !this.config) return;
    const dpr = Math.min(devicePixelRatio, NITIDEZ[this.folego.nivel]);
    this.render.setPixelRatio(dpr);
    this.render.setSize(w, h);
    this.composer?.setPixelRatio(dpr);
    this.composer?.setSize(w, h);
    this.camera.aspect = w / h;
    // Em tela estreita a câmera recua, para os anéis não serem cortados.
    this.camera.position.z = w / h < 1 ? 9 + (1 / (w / h) - 1) * 6 : 9;
    this.camera.updateProjectionMatrix();
    this.uni.tamanho.value = 17 * dpr * (h / 900);
    if (!this.quadro) this.visivel();
  }

  private desenhar = (agora: number): void => {
    // O cochilo foi de propósito: só o que passou dele é falta de fôlego.
    const mudou = this.folego.passou(Math.max(0, agora - this.ultimoAviso - this.cochilou));
    this.proximo();
    this.ultimoAviso = agora;
    const nivelAgora = this.folego.nivel;
    if (mudou && this.nuvemNova) { this.nuvem = this.nuvemNova(); this.montar(); this.medir(); }
    // Parado, 30 quadros bastam: sobra placa de vídeo para o resto do PC.
    if (agora - this.antes < (nivelAgora === 'minima' ? 95 : (this.estado === 'dormindo' && !giro.segura) || nivelAgora === 'leve' ? 31 : 12)) return;
    const dt = Math.min(nivelAgora === 'minima' || this.cochilou > COCHILO ? 0.12 : 0.05, (agora - this.antes) / 1000);
    this.antes = agora;
    const u = this.uni;
    const m = MODOS[this.estado];
    const k = 1 - Math.exp(-dt * 4);
    const suave = this.calmo.matches ? 0.3 : 1;
    const som = this.estado === 'falando' ? nivel.fala : this.estado === 'ouvindo' ? nivel.microfone : 0;
    this.entrada = Math.min(1, this.entrada + dt * 0.9);
    const chegada = 1 - (1 - this.entrada) ** 3;
    u.som.value += (som * suave - u.som.value) * (1 - Math.exp(-dt * 16));
    u.tempo.value += dt * m.ritmo * suave;
    u.onda.value += (m.onda - u.onda.value) * k;
    u.aperto.value += (m.aperto - u.aperto.value) * k;
    u.caos.value += (m.caos * suave - u.caos.value) * k;
    // A escolha da pessoa pesa menos no núcleo do que no halo: com pouco brilho, a forma continua visível.
    const luz = this.config!.brilho;
    u.brilho.value += (m.brilho * (0.45 + 0.55 * luz) - u.brilho.value) * k;
    const p = PALETAS[this.config!.tema];
    this.alvo.base.set(this.estado === 'erro' ? p.erro : p.base);
    u.base.value.lerp(this.alvo.base, k);
    u.claro.value.lerp(this.alvo.claro, k);

    const comAvatar = this.config!.corpo === 'avatar';
    const tamanho = this.nucleo.scale.x + ((comAvatar ? 0.001 : 1) - this.nucleo.scale.x) * k;
    this.nucleo.scale.setScalar(tamanho);
    this.nucleo.visible = tamanho > 0.02;
    this.relogio += dt;
    if (u.troca.value < 1) u.troca.value = Math.min(1, u.troca.value + dt / (this.calmo.matches ? 0.3 : 1.7));
    u.propria.value += ((this.estado === 'erro' ? 0.15 : 1) - u.propria.value) * k;
    this.nucleo.rotation.x += ((this.nuvem?.tomba ?? 0) - this.nucleo.rotation.x) * k;
    const comMiolo = this.miolo.scale.x + ((this.nuvem?.esfera ? 1 : 0.001) - this.miolo.scale.x) * k;
    this.miolo.scale.setScalar(comMiolo);
    this.miolo.visible = comMiolo > 0.02;
    if (this.nuvem?.frente) {
      // Balança de frente para a pessoa, pelo caminho mais curto a partir de onde estava.
      const frente = Math.round(this.nucleo.rotation.y / (Math.PI * 2)) * Math.PI * 2;
      this.nucleo.rotation.y += (frente + Math.sin(this.relogio * (0.45 + m.giro)) * 0.42 * suave - this.nucleo.rotation.y) * k;
    } else this.nucleo.rotation.y += dt * m.giro * suave * (this.nuvem?.esfera ? 1 : 1.8);
    this.avatar.animar(dt, this.estado, u.som.value, this.ponteiro, comAvatar, u.base.value, suave);
    this.aneis.forEach((a, i) => {
      a.grupo.children[0]!.rotation.z += dt * a.velocidade * (1 + m.giro * 4) * suave;
      a.grupo.scale.setScalar(chegada * (1 + u.som.value * 0.05 * (i + 1)));
      a.material.color.copy(u.base.value);
      // Com um desenho na frente, os anéis recuam para não riscar o rosto dele.
      a.material.opacity = a.opacidade * (0.55 + m.brilho * 0.5) * chegada * (0.4 + 0.6 * u.bolaB.value);
    });
    this.tamanho += (this.config!.tamanho - this.tamanho) * k;
    this.embalo.passar(dt);
    this.conjunto.scale.setScalar((0.6 + 0.4 * chegada) * this.tamanho * this.embalo.escala);
    this.inclina.x += (this.ponteiro.y * 0.1 * suave - this.inclina.x) * k;
    this.inclina.y += (this.ponteiro.x * 0.16 * suave - this.inclina.y) * k;
    this.conjunto.rotation.set(this.inclina.x + this.embalo.x, this.inclina.y + this.embalo.y, 0);
    if (this.poeira) this.poeira.rotation.z += dt * 0.006 * suave;
    if (this.bloom) {
      // O personagem é um objeto iluminado: brilho forte apagaria o rosto dele.
      this.bloom.strength = comAvatar ? 0.16 : (0.2 + u.som.value * 0.05 + m.brilho * 0.1) * luz * (0.55 + 0.45 * u.bolaB.value);
      this.bloom.threshold = comAvatar ? 0.85 : 0.22;
    }
    if (this.composer) this.composer.render(); else this.render.render(this.cena, this.camera);
  };

  fechar(): void {
    this.parar();
    this.observador.disconnect();
    removeEventListener('pointermove', this.mover);
    this.pararDeOlhar();
    this.composer?.dispose();
    this.cena.traverse((o) => { if (o instanceof THREE.Mesh || o instanceof THREE.Points) { o.geometry.dispose(); for (const m of [o.material].flat() as THREE.Material[]) m.dispose(); } });
    this.render.dispose();
    this.render.domElement.remove();
  }
}
