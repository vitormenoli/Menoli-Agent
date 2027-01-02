/** Subconjunto de JSON Schema usado nas ferramentas: objeto raso com campos simples. */
export interface Campo {
  type: 'string' | 'number' | 'boolean';
  description: string;
  enum?: string[];
  maxLength?: number;
}

export interface Esquema {
  type: 'object';
  properties: Record<string, Campo>;
  required?: string[];
  additionalProperties: false;
}

/** O que um conector pede: pode ter listas e objetos dentro. Já chega aqui limpo por `conectores/esquema.ts`. */
export interface EsquemaDeFora {
  type: 'object';
  properties: Record<string, unknown>;
  required?: string[];
  additionalProperties?: boolean;
}

export type Args = Record<string, string | number | boolean>;

export function esquema(properties: Record<string, Campo> = {}, required: string[] = []): Esquema {
  return { type: 'object', properties, required, additionalProperties: false };
}

/** Confere o que a IA mandou antes de executar. Campo desconhecido, faltando ou de outro tipo é recusado. */
export function validar(e: Esquema, valor: unknown): { ok: true; args: Args } | { ok: false; erro: string } {
  if (!valor || typeof valor !== 'object' || Array.isArray(valor)) return { ok: false, erro: 'os argumentos precisam ser um objeto' };
  const args: Args = {};
  for (const [nome, cru] of Object.entries(valor)) {
    if (!Object.hasOwn(e.properties, nome)) return { ok: false, erro: `campo desconhecido: ${nome.slice(0, 40)}. ${Object.keys(e.properties).length ? `Os que existem: ${Object.keys(e.properties).join(', ').slice(0, 300)}` : 'Esta ferramenta não tem nenhum'}` };
    const campo = e.properties[nome]!;
    // "monitor: 2" onde também cabe "monitor: principal": o número dito serve.
    // E "pagina": "9" também, onde só cabe número.
    const v = campo.type === 'string' && typeof cru === 'number' && Number.isFinite(cru) ? String(cru) : campo.type === 'number' && typeof cru === 'string' && /^-?\d{1,9}(?:\.\d{1,2})?$/.test(cru.trim()) ? Number(cru) : cru;
    if (v === null || v === undefined || v === '') continue;
    if (typeof v !== campo.type) return { ok: false, erro: `${nome} precisa ser ${campo.type}` };
    if (typeof v === 'number' && !Number.isFinite(v)) return { ok: false, erro: `${nome} não é um número válido` };
    if (typeof v === 'string' && v.length > (campo.maxLength ?? 2000)) return { ok: false, erro: `${nome} é longo demais` };
    if (campo.enum && !campo.enum.includes(String(v))) return { ok: false, erro: `${nome} precisa ser um destes: ${campo.enum.join(', ')}` };
    args[nome] = v as string | number | boolean;
  }
  for (const nome of e.required ?? []) if (!(nome in args)) return { ok: false, erro: `faltou ${nome}` };
  return { ok: true, args };
}
