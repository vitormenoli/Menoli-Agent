import { useEffect, useState } from 'react';
import { Campo } from './Pecas';

interface Aparelho { id: string; nome: string; criado: number; visto: number }
type Volta = Partial<{ erro: string; codigo: string; minutos: number; aparelhos: Aparelho[]; este: string }>;

/** Quem cuida disto é a porta da rua, e não o Menoli: nem a IA chega nela. */
async function naPorta(oque: string, corpo: object = {}): Promise<Volta> {
  const r = await fetch(`/porta/${oque}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(corpo) }).catch(() => null);
  if (r?.status === 401 && oque !== 'senha') location.reload();
  return r ? await r.json().catch(() => ({ erro: 'Não deu certo. Tente de novo.' })) as Volta : { erro: 'Não consegui falar com o servidor.' };
}
const dia = (n: number): string => new Date(n).toLocaleDateString('pt-BR', { day: 'numeric', month: 'long' });

function MudarSenha() {
  const [senha, setSenha] = useState(''), [nova, setNova] = useState(''), [diz, setDiz] = useState<{ bom: boolean; texto: string } | null>(null);
  const mudar = async (e: React.FormEvent) => {
    e.preventDefault();
    const v = await naPorta('senha', { senha, codigo: nova });
    if (!v.erro) { setSenha(''); setNova(''); }
    setDiz({ bom: !v.erro, texto: v.erro ?? 'Senha trocada. Os outros aparelhos vão precisar entrar de novo.' });
  };
  return (
    <form onSubmit={(e) => void mudar(e)}>
      <Campo nome="Senha de agora"><input type="password" autoComplete="current-password" value={senha} maxLength={200} onChange={(e) => setSenha(e.target.value)} /></Campo>
      <Campo nome="Senha nova" dica="Pelo menos 12 letras. Uma frase funciona bem. Trocar tira todos os outros aparelhos."><input type="password" autoComplete="new-password" value={nova} maxLength={200} onChange={(e) => setNova(e.target.value)} /></Campo>
      <p className="botoes"><button disabled={!senha || !nova}>Trocar a senha</button></p>
      {diz && <p className={diz.bom ? 'dica' : 'alerta'} role="status">{diz.texto}</p>}
    </form>
  );
}

export function Servidor() {
  const [v, setV] = useState<Volta>({});
  const [codigo, setCodigo] = useState<Volta | null>(null);
  const [tirando, setTirando] = useState('');
  useEffect(() => { void naPorta('aparelhos').then(setV); }, []);
  const tirar = async (id: string) => { setTirando(''); setV(await naPorta('esquecer', { id })); };
  return (
    <div className="grade">
      <p className="dica">Eu moro em um servidor e fico ligado o dia todo. Você pode fechar esta página: eu continuo o que estiver fazendo, e os lembretes e as rotinas saem na hora.</p>
      <h3>Entrar com outro aparelho</h3>
      {codigo?.codigo
        ? <><p>No outro aparelho, abra <code>{location.host}</code>, escolha "Entrar com um código" e digite:</p><p className="codigo-da-porta"><code>{codigo.codigo}</code></p><p className="dica">Vale {codigo.minutos} minutos e uma vez só.</p></>
        : <p className="botoes"><button className="principal" onClick={() => void naPorta('codigo').then(setCodigo)}>Criar um código</button></p>}
      {codigo?.erro && <p className="alerta">{codigo.erro}</p>}
      <h3>Aparelhos que entram aqui</h3>
      {v.erro && <p className="alerta">{v.erro}</p>}
      {v.aparelhos?.map((a) => (
        <div className="campo um-aparelho" key={a.id}>
          <span>{a.nome}{a.id === v.este ? ' (este aqui)' : ''}</span>
          <small>Entrou em {dia(a.criado)}. Visto em {dia(a.visto)}.</small>
          {a.id === v.este ? <button onClick={() => void naPorta('sair').then(() => location.reload())}>Sair</button>
            : tirando === a.id ? <span className="botoes"><button onClick={() => setTirando('')}>Não tirar</button><button onClick={() => void tirar(a.id)}>Tirar {a.nome}</button></span>
              : <button onClick={() => setTirando(a.id)}>Tirar</button>}
        </div>
      ))}
      <h3>Senha</h3>
      <MudarSenha />
      <p className="dica">Esqueceu a senha? No terminal do servidor, rode <code>menoli senha</code>. A memória e os arquivos continuam lá.</p>
    </div>
  );
}
