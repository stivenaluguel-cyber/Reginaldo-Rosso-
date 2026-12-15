# Cobertura territorial RS + SC — Reginaldo Rosso

Gerado por `node territorial/gerar-local.js --relatorio`. Não editar à mão: os números saem da geração.

## Base territorial

| Item | RS | SC | Total |
|---|---:|---:|---:|
| Municípios no IBGE | 497 | 295 | 792 |
| Municípios na base | 497 | 295 | 792 |
| Localidades na base (todas) | 12.045 | 8.713 | 20.758 |
| Bairros oficiais | 2.301 | 1.878 | 4.179 |
| Bairros por denominação popular | 2.529 | 1.585 | 4.114 |
| Distritos e subdistritos (IBGE) | 2.820 | 948 | 3.768 |
| Localidades rurais (linhas, colônias, comunidades...) | 5.346 | 3.986 | 9.332 |
| Loteamentos, condomínios, residenciais | 832 | 1.422 | 2.254 |
| Praias e balneários | 86 | 158 | 244 |
| Confiança alta | 3.711 | 2.352 | 6.063 |
| Confiança média | 319 | 245 | 564 |
| Confiança baixa | 8.015 | 6.116 | 14.131 |
| Municípios com bairros oficiais | 163 | 131 | 294 |
| Municípios só com bairros não oficiais | 334 | 164 | 498 |
| Municípios só com distritos e localidades rurais | 0 | 0 | 0 |

## Páginas

| Item | RS | SC | Total |
|---|---:|---:|---:|
| Imóveis da Caixa à venda | 1.186 | 187 | 1.373 |
| Municípios A (com imóvel à venda) | 95 | 58 | 153 |
| Municípios B (sem imóvel agora, com histórico) | 5 | 3 | 8 |
| Municípios C (sem página; 404 com dados da base) | 397 | 234 | 631 |
| Municípios com página publicada | 100 | 61 | 161 |
| Localidades com imóvel associado (ativo ou encerrado) | 569 | 259 | 828 |
| Localidades A (página com imóvel à venda) | 349 | 126 | 475 |
| Localidades B (página com histórico) | 11 | 10 | 21 |

Manifesto: 2 páginas de estado, 26 hubs de cidade que já existiam, 135 páginas novas de cidade, 496 páginas de bairro ou localidade. Indexáveis: 659. Mantidas no ar com noindex ou redirecionamento: 0.

Regras usadas (territorial/config/indexacao.json): município A com 1+ imóvel à venda, B com 3+ imóveis encerrados; localidade A com 1+ à venda, B com 3+ encerrados.

## Associação imóvel → município → bairro

- Imóveis lidos: 2.873 (1.373 à venda).
- À venda com município identificado: 1.373 (100%).
- À venda com bairro ou localidade identificado: 1.316 (95,8%).
- Bairros escritos pela Caixa sem localidade correspondente: 137 (lista em `territorial/dados/pendencias-associacao.json`).
- Cidades escritas pela Caixa sem município: nenhuma.

| Método de associação | Imóveis |
|---|---:|
| ambiguo_exata | 5 |
| exata | 2.684 |
| expandida | 3 |
| nucleo | 2 |
| parenteses_exata | 10 |
| parenteses_sem_prefixo | 1 |
| sem_correspondencia | 145 |
| sem_prefixo | 23 |

### Bairros da Caixa sem localidade (20 primeiros)

| UF | Município | Bairro na Caixa | À venda | Total | Motivo |
|---|---|---|---:|---:|---|
| RS | Rio Grande | VILA RURAL | 7 | 7 | sem_correspondencia |
| RS | Viamão | MORRO SANTANA | 2 | 2 | sem_correspondencia |
| RS | Viamão | ESTALAGEM | 1 | 2 | sem_correspondencia |
| SC | Criciúma | VILA FLORESTA II | 1 | 2 | ambiguo_exata (vila-floresta-i, vila-floresta-ii) |
| RS | Alvorada | LOT PQ RES SÃO PEDRO | 1 | 1 | sem_correspondencia |
| RS | Alvorada | PQ RES UMBU | 1 | 1 | sem_correspondencia |
| RS | Alvorada | VILA DUAS FIGUEIRAS | 1 | 1 | sem_correspondencia |
| RS | Alvorada | VILA MORUMBY | 1 | 1 | sem_correspondencia |
| RS | Bagé | VILA BRUNO | 1 | 1 | sem_correspondencia |
| RS | Cachoeirinha | Parque da Matriz I | 1 | 1 | sem_correspondencia |
| RS | Capão da Canoa | PRAIA ZONA NORTE | 1 | 1 | sem_correspondencia |
| RS | Carazinho | Floresta | 1 | 1 | sem_correspondencia |
| RS | Carazinho | Vila Oriental | 1 | 1 | sem_correspondencia |
| RS | Carazinho | VILA PRINCESA | 1 | 1 | sem_correspondencia |
| RS | Charqueadas | PQ RES MANOEL JOAO | 1 | 1 | sem_correspondencia |
| RS | Eldorado do Sul | Flor do Conde | 1 | 1 | sem_correspondencia |
| RS | Eldorado do Sul | LOT PQ CIDADE VERDE | 1 | 1 | sem_correspondencia |
| RS | Gravataí | BOM SUCESSO | 1 | 1 | ambiguo_exata (bom-sucesso, bonsucesso) |
| RS | Guaíba | ZONA URBANA | 1 | 1 | sem_correspondencia |
| RS | Igrejinha | XV de Novembro | 1 | 1 | sem_correspondencia |

## O que esta base NÃO garante

- Bairro oficial só existe onde há lei municipal ou malha de bairros do IBGE. 294 dos 792 municípios têm essa lista (37,1%). Nos demais, os nomes de bairro vêm do OpenStreetMap e de CEPs e são marcados como denominação popular.
- Pesquisa de lei ou lista oficial de bairros na prefeitura: lista completa achada em 21 municípios, lista parcial em 12, procurada e não achada em 87, não pesquisada em 672 (municípios pequenos, sem bairros na malha do IBGE).
- 68,1% das localidades têm confiança baixa (uma fonte só, sem documento oficial). Elas só ganham página quando a Caixa anuncia imóvel com aquele nome de bairro.
- Loteamentos, condomínios e residenciais vêm do OpenStreetMap e não são uma lista completa.
- A cobertura de 100% vale para municípios (792 de 792) e distritos do IBGE. Para bairros e localidades rurais, não existe lista oficial completa para comparar.

