import { describe, expect, it } from 'vitest';
import { acharCerebro } from '../nucleo/ajustes';
import { lerEvento, travarCodex } from '../servidor/provedores/agentes';

const RECURSOS = `apps                 stable             true
apply_patch_freeform removed            false
browser_use_external stable             true
code_mode_host       stable             true
shell_tool           stable             true
unified_exec         stable             true
web_search_request   deprecated         false`;
const AJUDA = '      --web-search <MODE>\n      --no-subagents\n      --effort <LEVEL>\n';

describe('travas do Codex', () => {
  it('desliga tudo que age sozinho, com as opções que a versão tem', () => {
    const a = travarCodex(RECURSOS, AJUDA).join(' ');
    expect(a).toMatch(/^--sandbox read-only --web-search disabled --no-subagents --effort low /);
    for (const n of ['apps', 'browser_use_external', 'code_mode_host', 'shell_tool', 'unified_exec']) expect(a).toContain(`-c features.${n}=false`);
    expect(a).toContain('approval_policy=never');
    expect(a).not.toMatch(/apply_patch|no-read-memories|web_search_request/);
  });
  it('versão sem a opção nova usa a configuração antiga', () => expect(travarCodex(RECURSOS, '')).toContain('web_search=disabled'));
  it('sem como desligar os comandos, não usa', () => expect(() => travarCodex('apps stable true', AJUDA)).toThrow('Atualize'));
  it('uma opção que a versão não conhece sai sozinha', () => expect(travarCodex(RECURSOS, AJUDA, ['project_doc_max_bytes']).join(' ')).not.toContain('project_doc'));
  it('todo argumento passa pelo .cmd do Windows', () => expect(travarCodex(RECURSOS, AJUDA).every((x) => /^[\w.,:/@#+=-]*$/.test(x))).toBe(true));
});

describe('eventos do Codex 0.180', () => {
  const ler = (o: unknown) => lerEvento('codex', JSON.stringify(o));
  it('texto, uso e erro', () => {
    expect(ler({ type: 'item.completed', item: { type: 'agent_message', text: 'Oi' } })).toEqual({ texto: 'Oi' });
    expect(ler({ type: 'turn.completed', usage: { input_tokens: 5, output_tokens: 2 } })).toEqual({ uso: { entrada: 5, saida: 2 } });
    expect(ler({ type: 'turn.failed', error: { message: 'limit' } })?.final).toMatchObject({ erro: true, texto: 'limit' });
  });
  it('aviso não vira erro', () => expect(ler({ type: 'item.completed', item: { type: 'error', message: 'Code Mode', severity: 'warning' } })).toBeNull());
});

it('"usa o ChatGPT" escolhe a conta, e não a API paga', () => expect(acharCerebro('ChatGPT')).toBe('codex'));
