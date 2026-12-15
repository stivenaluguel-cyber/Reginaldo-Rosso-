# Pendências

Ordem: o que destrava mais primeiro.

| # | Pendência | Quem | Próximo passo |
|---|---|---|---|
| 1 | Revisar e aprovar o PR da branch `feat/atlas-geo-territorial` | dono | abrir o PR, revisar, fazer merge. O robô regenera tudo no primeiro run depois do merge. |
| 2 | Enviar `sitemap-territorial-rs.xml` e `sitemap-territorial-sc.xml` no Google Search Console | dono ou sessão com o conector do GSC | depois do merge e do deploy; medir indexação 7 e 30 dias depois |
| 3 | Aplicar a migration `regi_geo` no Supabase | dono (aceite explícito) | `supabase/migrations/20261215000000_regi_geo_territorial.sql`, depois a carga gerada por `gerar_seed_sql.py` e `exportar_imovel_localizacao.js` |
| 4 | Confirmar CRECI com documento (sufixo J, empresa titular, situação ativa, CRECI pessoa física se exigido) | dono | ver `CRECI-POR-UF.md` |
| 5 | 137 bairros escritos pela Caixa sem localidade na base | operação | revisar `territorial/dados/pendencias-associacao.json`; os primeiros: Vila Rural (Rio Grande, 7 à venda), Morro Santana (Viamão, 2), Estalagem (Viamão), Vila Floresta II (Criciúma, ambíguo entre dois registros). Cada um vira apelido de localidade existente ou localidade nova com fonte. |
| 6 | Bairros oficiais por lei: 294 de 792 municípios têm lista oficial; 89 leis procuradas e não achadas; 14 listas parciais; 668 municípios pequenos sem pesquisa | pesquisa | priorizar cidades com imóvel à venda e bairro "popular" (ver `COBERTURA.md`) |
| 7 | Alegrete/RS: na base de origem, o distrito-sede veio marcado como subdistrito | base de origem | a carga do banco já corrige pela regra do IBGE (código do município + 05); corrigir também na próxima importação |
| 8 | Linkar as páginas de estado a partir do menu ou do rodapé do site | dono decide | hoje elas recebem link das migalhas dos hubs e das páginas de imóvel; um link fixo no menu ajuda a descoberta |
| 9 | Testes Python do scraper | quem mantém o scraper | instalar pytest para rodar `scraper/tests` (não foram afetados por esta mudança) |

## Decisões tomadas sem perguntar (revisáveis)

- URLs no padrão existente `/leilao-caixa/...` em vez de `/leiloes/...` (evita duas URLs para a mesma busca; ver `README.md`).
- Corte B = 3 imóveis encerrados (cidade e bairro). Com 1, a página ficaria rasa. Ajustável em `territorial/config/indexacao.json`.
- Páginas C não viram arquivo: o 404.html mostra os dados com HTTP 404 e noindex, para não publicar páginas vazias em massa.
- `Disallow: /territorial/` no robots.txt: os JSONs da base são dados para a busca e o 404, não páginas.
- Os hubs regenerados localmente não entram no commit: o robô os reescreve várias vezes por dia e o commit daria conflito na hora do merge.
