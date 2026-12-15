# Qualidade: o que foi testado

Data das checagens: 15/12/2026, branch `feat/atlas-geo-territorial`.

## Testes automatizados (`node --test`)

| Arquivo | Testes | Resultado |
|---|---:|---|
| `tests/territorial.test.js` (novo) | 22 | todos passam |
| demais testes do projeto (8 arquivos) | 77 | todos passam, sem mudança |

O que `tests/territorial.test.js` cobre:

- Normalização de nomes e abreviações da Caixa (Jd, Pq, Lot, Res, Balneário...).
- Associação cidade e bairro da Caixa → município e localidade (casos reais, incluindo nome entre parênteses e prefixo de balneário).
- Município não cruza UF; cidade inexistente não associa.
- Todo imóvel à venda tem município; pelo menos 90% têm bairro (hoje 95,8%).
- Associação ambígua nunca gera página de bairro.
- CRECI: cada UF só mostra o próprio registro; validação recusa registro que cita a outra UF ou número repetido; `gerar-imoveis.js` não tem mais CRECI fixo; nenhuma página territorial, de cidade (incluindo as geradas com o modelo dos hubs) ou artigo por cidade mostra o CRECI da outra UF.
- Regras A/B/C batem com `config/indexacao.json`.
- Canonical próprio, `index,follow` em A/B e `noindex,follow` em C.
- Títulos e descrições únicos em todas as páginas territoriais.
- JSON-LD válido.
- Geração determinística (mesma entrada, mesmo HTML; nenhuma data da execução).
- URLs únicas.
- Sitemaps territoriais só com páginas indexáveis, da UF certa, que existem no disco.
- `robots.txt` anuncia os sitemaps novos.
- `404.html` é noindex e manda o que não é territorial para a vitrine.
- Base: 497 municípios do RS e 295 de SC, códigos IBGE únicos e com prefixo da UF certo; localidades com id e slug únicos, fonte e nível de confiança em todo registro.

## Checagens fora dos testes

| Checagem | Resultado |
|---|---|
| Base contra a API do IBGE (`revalidar-ibge.js`) | RS 497 municípios e 1.255 distritos; SC 295 e 474. Tudo confere. |
| Migration em Postgres 17 local (banco descartável) | aplica; reaplica sem erro; carga dupla sem duplicar; desfazer remove só `regi_geo`; refaz |
| Restrições do banco | recusam município com código de outra UF, confiança fora da lista e id repetido |
| RLS | 7 tabelas com RLS, 0 policies |
| Integridade da carga | 792 municípios, 1.729 distritos (todos com sede), 20.758 localidades, 2.218 apelidos, 37.616 fontes; 0 localidade sem fonte; 0 data de validação em registro de confiança baixa |
| Navegador (servidor local que devolve o 404.html, como o GitHub Pages) | página de bairro, página de estado com busca, página de cidade nova e 404 de bairro sem página (HTTP 404, dados da base, CRECI só da UF) conferidas na tela |
| URL que não é territorial no 404 | redireciona para `/imoveis.html`, como antes |

## Limites desta verificação

- O CI real (com banco) não rodou: a geração foi feita com os imóveis já publicados no repositório (`territorial/gerar-local.js`). No primeiro run do robô depois do merge, hubs e páginas de imóvel são regenerados com a seção territorial e o CRECI por UF.
- Os testes Python do scraper não rodaram (pytest não instalado no Mac); o scraper não foi alterado.
- Google Search Console não foi consultado (conector indisponível nesta sessão).
- Os cards dos hubs mostram contagem regressiva de encerramento, que muda com a data. Isso já era assim e vale também para as cidades novas geradas com o mesmo modelo.
