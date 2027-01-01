import type { Ferramenta } from './ferramentas/registro';

/** O que precisa da tela, do mouse, do som ou dos programas da pessoa. Em um servidor, nada disso existe. */
const SO_NO_PC: ReadonlySet<string> = new Set([
  'abrir_programa', 'abrir_site', 'abrir_endereco', 'pesquisar', 'listar_janelas', 'mexer_janela', 'minimizar_tudo', 'fechar_programa', 'mudar_aba', 'fechar_aba',
  'aprender_olhando', 'salvar_aprendido', 'abrir_arquivo', 'abrir_criado', 'abrir_achado', 'abrir_lixeira', 'ver_copiados', 'pegar_copiado', 'copiar_de_novo', 'limpar_copiados',
  'modo_jogo', 'modo_gravacao', 'marcar_gravacao', 'ver_marcas', 'ver_escritorio', 'abrir_escritorio', 'perguntar_agente', 'mandar_agente',
]);
const DO_NAVEGADOR: ReadonlySet<string> = new Set(['usar_navegador', 'mostrar_navegador']);

/** As permissões são as mesmas do PC. Só some o que não tem onde acontecer. */
export const naNuvem = (f: Pick<Ferramenta, 'nome' | 'grupo'>, navegador: boolean): boolean => (DO_NAVEGADOR.has(f.nome) ? navegador : f.grupo !== 'tela' && !SO_NO_PC.has(f.nome));

export const SO_COM_O_PC = 'Aqui eu rodo em um servidor, então não alcanço a tela, as janelas nem os programas do seu computador. Isso eu faço no aplicativo instalado nele.';

export const AJUDA_DA_NUVEM = 'Estou em um servidor e fico ligado o dia todo. Posso pesquisar, ler páginas, escrever e organizar arquivos na pasta de trabalho, rodar comandos e mexer em projetos, criar agentes que trabalham em segundo plano, guardar rotinas que rodam sozinhas no horário, cuidar da sua agenda, das tarefas e dos lembretes, e lembrar do que você me contou. Se você fechar esta página, eu continuo trabalhando. O que é da tela do seu computador eu faço só no aplicativo instalado nele.';
