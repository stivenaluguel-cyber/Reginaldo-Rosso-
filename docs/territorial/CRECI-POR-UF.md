# CRECI por estado

## Regra

- Página do RS mostra só o registro do RS. Página de SC mostra só o de SC.
- Páginas que falam dos dois estados (início, vitrine, artigos gerais) continuam com os dois.
- O número vem de um lugar só: `territorial/config/identidade-profissional.json`. Ninguém digita CRECI em template.
- Todo rodapé de página por estado avisa que Reginaldo Rosso é corretor credenciado e **não é leiloeiro oficial**: leilões são conduzidos por leiloeiros matriculados na Junta Comercial, registro que não se confunde com o CRECI.

## Valores em uso

| UF | Exibido | Conselho | Origem do dado |
|---|---|---|---|
| RS | CRECI/RS 28565J | CRECI-RS (3ª Região) | já publicado no site antes desta mudança |
| SC | CRECI/SC 8152J | CRECI-SC (11ª Região) | já publicado no site antes desta mudança |

Nenhum número foi criado, trocado ou copiado de outro projeto. Os valores são os que o site já exibia.

## Onde o CRECI aparece por UF

| Lugar | Antes | Agora |
|---|---|---|
| Página de imóvel (`/imovel/*.html`, à venda e encerrada) | RS e SC juntos | só a UF do imóvel (`rodapeUF(i.uf)`) |
| Hub de cidade (caixa de assessoria e rodapé) | RS e SC juntos | só a UF da cidade |
| Páginas novas (estado, cidade, bairro, 404) | não existiam | só a UF da página |
| 6 artigos `corretor-credenciado-caixa-{cidade}.html` | RS e SC juntos | só a UF da cidade |
| `index.html`, `imoveis.html`, artigos gerais | RS e SC | sem mudança (falam dos dois estados) |

As páginas de imóvel e os hubs mudam na próxima execução do robô depois do merge (o CI regenera tudo a partir do banco).

## O que ainda precisa de confirmação documental

1. **Sufixo "J".** No sistema COFECI/CRECI, "J" indica inscrição de pessoa jurídica (imobiliária). Falta confirmar com documento: de qual empresa são 28565-J e 8152-J e se estão ativos (consulta pública do CRECI-RS e do CRECI-SC, ou certidão).
2. **CRECI pessoa física.** Falta o número de inscrição de pessoa física do responsável, se a regra de anúncio exigir os dois. Enquanto não houver documento, nada foi acrescentado. Com o documento, entra como campo novo em cada UF do arquivo de configuração e no `rodapeHTML` de `territorial/identidade.js`.
3. **Credenciamento na Caixa.** O texto diz "corretor credenciado pela Caixa". Falta guardar o comprovante do credenciamento junto com os demais documentos.

Como trocar um número quando o documento chegar: editar só `territorial/config/identidade-profissional.json` (`numero`, `sufixo`, `registro_exibicao`, `origem_do_dado`). Os testes (`node --test tests/territorial.test.js`) recusam registro que cite a outra UF ou número repetido entre RS e SC.
