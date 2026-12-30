# Criar um plugin

Um plugin é uma pasta com dois arquivos. Coloque a sua em `.menoli/plugins`, dentro da sua pasta de usuário, e ligue em Configurações, na aba Plugins.

```text
meu-plugin/
  plugin.json
  plugin.mjs
```

`plugin.json`:

```json
{ "nome": "Saudação", "descricao": "Cumprimenta alguém pelo nome." }
```

`plugin.mjs`:

```js
export default {
  ferramentas: [
    {
      nome: 'cumprimentar',
      titulo: 'Cumprimentar',
      descricao: 'Cumprimenta uma pessoa pelo nome.',
      nivel: 'livre',
      soLeitura: true,
      parametros: {
        properties: { pessoa: { type: 'string', description: 'Nome da pessoa', maxLength: 80 } },
        required: ['pessoa'],
      },
      frases: ['cumprimenta {pessoa}'],
      executar: ({ pessoa }) => ({ texto: `Oi, ${pessoa}!`, externo: false }),
    },
  ],
};
```

- `frases` faz a ferramenta funcionar sem IA. O que estiver entre chaves vira parâmetro.
- `nivel` é o padrão: `livre`, `confirmar` ou `bloqueada`. A pessoa pode mudar.
- `soLeitura: true` só vale para o que não muda nada.
- Devolva `externo: false` apenas quando o texto for todo seu. Qualquer coisa vinda da internet ou de um arquivo deve ficar como externa.

O nome da pasta usa letras minúsculas, números e hífen. Depois de mudar o código, reinicie o app.

Os exemplos estão em [`plugins/sorteio`](../plugins/sorteio) e [`plugins/clima`](../plugins/clima).

**Plugins têm o mesmo acesso que o app ao seu PC.** Leia o código antes de ligar um plugin de outra pessoa.
