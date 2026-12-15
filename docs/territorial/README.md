# Camada territorial RS + SC (Atlas Geo)

Páginas de estado, cidade e bairro para o site Reginaldo Rosso, ligadas aos imóveis da Caixa, com base territorial própria (IBGE, OpenStreetMap, CEPs e leis municipais) e CRECI separado por estado.

Documentos desta pasta:

| Arquivo | O que tem |
|---|---|
| `README.md` | Arquitetura, regras de publicação, como rodar e como atualizar |
| `COBERTURA.md` | Números da base e das páginas (gerado, não editar) |
| `CRECI-POR-UF.md` | Como o CRECI é exibido por estado e o que falta confirmar |
| `QUALIDADE.md` | Testes e checagens feitas |
| `PENDENCIAS.md` | O que ficou aberto, com dono e próximo passo |

## 1. Como o site funciona (ponto de partida)

- Site estático no GitHub Pages, com Cloudflare na frente. Não é Next.js nem Vercel.
- O robô `.github/workflows/gerar-imoveis.yml` roda `node gerar-imoveis.js` várias vezes por dia, lê os imóveis do banco (Neon, `imoveis_caixa`), gera as páginas e faz commit na `main`.
- Antes desta camada existiam 26 páginas de cidade (`/leilao-caixa/{uf}/{cidade}.html`), já indexadas.

## 2. URLs

| Nível | URL | Quem gera |
|---|---|---|
| Estado | `/leilao-caixa/rs.html`, `/leilao-caixa/sc.html` | `territorial/gerar-territorial.js` |
| Cidade (já existia) | `/leilao-caixa/{uf}/{cidade}.html` | `gerarHubCidade` em `gerar-imoveis.js`, agora com a seção territorial |
| Cidade nova | mesma forma acima | mesmo modelo dos hubs (com estoque) ou modelo próprio (só histórico) |
| Bairro ou localidade | `/leilao-caixa/{uf}/{cidade}/{bairro}.html` | `territorial/gerar-territorial.js` |
| Sem página (estado C) | qualquer uma das formas acima | `404.html` responde com HTTP 404 e noindex, mostrando os dados da base |

Por que não `/leiloes/rs/alvorada/centro` (exemplo do pedido): o site já tinha 26 cidades indexadas em `/leilao-caixa/...`. Criar outro padrão faria duas URLs disputarem a mesma busca. A camada nova estende o padrão que já ranqueia.

O slug da cidade nova é o mesmo que o hub teria (nome da cidade como a Caixa escreve). Assim, quando uma cidade entra no top 10 e vira hub, a URL não muda. Se uma URL publicada deixar de ser gerada, ela vira redirecionamento noindex para a página certa (nada some).

## 3. Regras de publicação (A, B, C)

Arquivo: `territorial/config/indexacao.json`.

| Estado | Cidade | Bairro ou localidade | O que acontece |
|---|---|---|---|
| A | 1+ imóvel à venda | 1+ imóvel à venda | página publicada, indexável, no sitemap |
| B | 0 à venda e 3+ encerrados | 0 à venda e 3+ encerrados | página publicada com histórico real, indexável |
| C | o resto | o resto | nenhum arquivo; `404.html` mostra a base (HTTP 404, noindex) |

- Bairro só ganha página se a cidade tem página.
- Associação ambígua (dois bairros possíveis) não gera página de bairro.
- Página que já foi publicada e caiu para C continua no ar com `noindex,follow`. O manifesto `territorial/dados/paginas.json` guarda o que já saiu.

## 4. Conteúdo de cada página (só dado verificável)

- Estado: total de imóveis, tabela de cidades com estoque, cidades por região do IBGE, busca de cidade e bairro, cidades com histórico.
- Cidade: imóveis, faixa de preço, mediana, desconto, quantos aceitam financiamento, tipos e modalidades, bairros com imóveis, população e região (IBGE), distritos, localidades da base, cidades próximas com imóveis (distância em linha reta), perguntas frequentes respondidas com os números da própria página.
- Bairro: imóveis, resumo, histórico de imóveis encerrados, classificação na base (oficial, popular, distrito, rural...), fonte e nível de confiança, CEPs, outros bairros próximos com imóveis.
- Nada de texto inventado: quando não há dado, a seção não aparece.
- Schema.org: BreadcrumbList, ItemList, FAQPage, Place/City.

## 5. Arquivos

| Arquivo | Papel |
|---|---|
| `territorial/dados/municipios.json` | 792 municípios (IBGE) com contagens e status de cobertura |
| `territorial/dados/localidades/{uf}/{municipio}.json` | localidades de cada município (versão enxuta) |
| `territorial/dados/export/*.csv` | base completa em CSV, com todas as fontes e referências |
| `territorial/dados/proveniencia.json` | sha256 de cada arquivo de origem |
| `territorial/normalizar.js` | normalização de nomes (acento, abreviação, prefixo) |
| `territorial/associar.js` | imóvel da Caixa → município → localidade |
| `territorial/identidade.js` + `config/identidade-profissional.json` | CRECI e contato por UF |
| `territorial/gerar-territorial.js` | decide A/B/C e escreve páginas, 404, índices, sitemaps, manifesto, cobertura |
| `territorial/html.js` | cabeçalho, menu, migalhas, cards e rodapé por UF |
| `territorial/gerar-local.js` | gera tudo sem banco, a partir dos arquivos publicados |
| `territorial/relatorio.js` | escreve `COBERTURA.md` |
| `territorial/scripts/importar_base.py` | importa a base de localidades para `territorial/dados` |
| `territorial/scripts/gerar_seed_sql.py` | SQL de carga do schema `regi_geo` |
| `territorial/scripts/exportar_imovel_localizacao.js` | SQL da ligação imóvel → território |
| `territorial/scripts/revalidar-ibge.js` | confere a base contra a API do IBGE (só leitura) |
| `supabase/migrations/20261215000000_regi_geo_territorial.sql` | cria o schema `regi_geo` |
| `supabase/rollback/20261215000000_regi_geo_territorial_down.sql` | desfaz (não roda sozinho) |
| `sitemap-territorial-rs.xml`, `sitemap-territorial-sc.xml` | páginas territoriais indexáveis (os hubs seguem no `sitemap.xml`) |
| `territorial/dados/indice-{uf}.json` | índice leve para a busca do estado e para o 404 |
| `territorial/dados/pendencias-associacao.json` | bairros da Caixa sem localidade na base |
| `.github/workflows/territorial-revalidar.yml` | toda segunda: testes + IBGE, só relatório |

## 6. Como rodar

```bash
node territorial/gerar-local.js --relatorio
```

```bash
node --test tests/territorial.test.js
```

```bash
node territorial/gerar-local.js --hubs
```

O primeiro gera as páginas territoriais sem banco e reescreve `COBERTURA.md`. O segundo roda os testes. O terceiro também reescreve os 26 hubs, só para pré-visualizar (no CI o robô reescreve os hubs a cada execução).

No CI nada muda no fluxo: `gerar-imoveis.js` chama a camada territorial depois dos hubs. Se ela falhar, o erro vai para o log e o resto do site é gerado como antes.

## 7. Atualizar a base

1. Gerar a base de origem nova (sessão de localidades, pasta `data/localidades-rs-sc/`).
2. Copiar `bairros.json`, `municipios.json`, `fontes_leis_municipais.csv` e `relatorio.md` para uma pasta de entrega.
3. Rodar `python3 territorial/scripts/importar_base.py` apontando para essa pasta (ver `--help`).
4. Rodar `node --test tests/territorial.test.js` e `node territorial/scripts/revalidar-ibge.js`.
5. Rodar `node territorial/gerar-local.js --relatorio` e revisar `COBERTURA.md` e `pendencias-associacao.json`.
6. Para o banco: `python3 territorial/scripts/gerar_seed_sql.py` e aplicar o SQL (só com OK do dono).

## 8. Banco (Supabase)

- Schema próprio `regi_geo`: `estados`, `municipios`, `distritos`, `localidades`, `localidade_aliases`, `localidade_fontes`, `imovel_localizacao` e a visão `cobertura_municipio`.
- O projeto Supabase é compartilhado com outro site: a migration só cria objetos dentro de `regi_geo`.
- RLS ligado em todas as tabelas, sem policy: só o service role acessa.
- Testado em Postgres 17 local (banco descartável `atlas_geo_teste_20261215`): aplica, reaplica sem erro, carga dupla sem duplicar, desfaz e refaz.
- **Não aplicado em produção.** Depende do aceite do dono.
