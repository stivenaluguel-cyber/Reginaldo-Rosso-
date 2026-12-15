"use strict";
// Relatorio de cobertura em Markdown (docs/territorial/COBERTURA.md).
// Os numeros saem da propria geracao; nada e digitado a mao.
const MUNICIPIOS_IBGE = { RS: 497, SC: 295 };

function n(x) { return Number(x || 0).toLocaleString("pt-BR"); }
function pct(a, b) { return b ? (Math.round(1000 * a / b) / 10).toLocaleString("pt-BR") + "%" : "—"; }

function relatorioCobertura(cob, prep) {
  const R = cob.por_uf.RS, S = cob.por_uf.SC;
  const soma = function (k, sub) { return sub ? (R[k][sub] || 0) + (S[k][sub] || 0) : (R[k] || 0) + (S[k] || 0); };
  const linha = function (rot, a, b, t) { return "| " + rot + " | " + a + " | " + b + " | " + t + " |"; };
  // status vindos da pesquisa de leis: lei_encontrada, lista_oficial_prefeitura, lista_parcial, nao_encontrado
  const leis = { encontrada: 0, parcial: 0, nao_encontrada: 0, nao_pesquisada: 0 };
  for (const reg of prep.muns.values()) {
    const st = (reg.m.pesquisa_lei_municipal || []).map(function (x) { return x.status; });
    if (!st.length) leis.nao_pesquisada++;
    else if (st.indexOf("lei_encontrada") >= 0 || st.indexOf("lista_oficial_prefeitura") >= 0) leis.encontrada++;
    else if (st.indexOf("lista_parcial") >= 0) leis.parcial++;
    else leis.nao_encontrada++;
  }
  const a = cob.associacao;
  const out = [];
  out.push("# Cobertura territorial RS + SC — Reginaldo Rosso");
  out.push("");
  out.push("Gerado por `node territorial/gerar-local.js --relatorio`. Não editar à mão: os números saem da geração.");
  out.push("");
  out.push("## Base territorial");
  out.push("");
  out.push("| Item | RS | SC | Total |");
  out.push("|---|---:|---:|---:|");
  out.push(linha("Municípios no IBGE", n(MUNICIPIOS_IBGE.RS), n(MUNICIPIOS_IBGE.SC), n(MUNICIPIOS_IBGE.RS + MUNICIPIOS_IBGE.SC)));
  out.push(linha("Municípios na base", n(R.municipios_na_base), n(S.municipios_na_base), n(soma("municipios_na_base"))));
  out.push(linha("Localidades na base (todas)", n(R.localidades_na_base), n(S.localidades_na_base), n(soma("localidades_na_base"))));
  const cats = [["bairro_oficial", "Bairros oficiais"], ["bairro_popular", "Bairros por denominação popular"], ["distrito", "Distritos e subdistritos (IBGE)"], ["localidade_rural", "Localidades rurais (linhas, colônias, comunidades...)"], ["loteamento_condominio", "Loteamentos, condomínios, residenciais"], ["praia_balneario", "Praias e balneários"]];
  for (const c of cats) out.push(linha(c[1], n(R.por_categoria[c[0]]), n(S.por_categoria[c[0]]), n(soma("por_categoria", c[0]))));
  out.push(linha("Confiança alta", n(R.por_confianca.alta), n(S.por_confianca.alta), n(soma("por_confianca", "alta"))));
  out.push(linha("Confiança média", n(R.por_confianca.media), n(S.por_confianca.media), n(soma("por_confianca", "media"))));
  out.push(linha("Confiança baixa", n(R.por_confianca.baixa), n(S.por_confianca.baixa), n(soma("por_confianca", "baixa"))));
  out.push(linha("Municípios com bairros oficiais", n(R.municipios_com_bairros_oficiais), n(S.municipios_com_bairros_oficiais), n(soma("municipios_com_bairros_oficiais"))));
  out.push(linha("Municípios só com bairros não oficiais", n(R.municipios_so_com_bairros_nao_oficiais), n(S.municipios_so_com_bairros_nao_oficiais), n(soma("municipios_so_com_bairros_nao_oficiais"))));
  out.push(linha("Municípios só com distritos e localidades rurais", n(R.municipios_sem_bairros), n(S.municipios_sem_bairros), n(soma("municipios_sem_bairros"))));
  out.push("");
  out.push("## Páginas");
  out.push("");
  out.push("| Item | RS | SC | Total |");
  out.push("|---|---:|---:|---:|");
  out.push(linha("Imóveis da Caixa à venda", n(R.imoveis_ativos), n(S.imoveis_ativos), n(soma("imoveis_ativos"))));
  out.push(linha("Municípios A (com imóvel à venda)", n(R.municipios_A), n(S.municipios_A), n(soma("municipios_A"))));
  out.push(linha("Municípios B (sem imóvel agora, com histórico)", n(R.municipios_B), n(S.municipios_B), n(soma("municipios_B"))));
  out.push(linha("Municípios C (sem página; 404 com dados da base)", n(R.municipios_C), n(S.municipios_C), n(soma("municipios_C"))));
  out.push(linha("Municípios com página publicada", n(R.municipios_com_pagina), n(S.municipios_com_pagina), n(soma("municipios_com_pagina"))));
  out.push(linha("Localidades com imóvel associado (ativo ou encerrado)", n(R.localidades_com_imovel_associado), n(S.localidades_com_imovel_associado), n(soma("localidades_com_imovel_associado"))));
  out.push(linha("Localidades A (página com imóvel à venda)", n(R.localidades_A), n(S.localidades_A), n(soma("localidades_A"))));
  out.push(linha("Localidades B (página com histórico)", n(R.localidades_B), n(S.localidades_B), n(soma("localidades_B"))));
  out.push("");
  const p = cob.paginas;
  out.push("Manifesto: " + n(p.estado) + " páginas de estado, " + n(p.municipio_hub) + " hubs de cidade que já existiam, " + n(p.municipio_novas) + " páginas novas de cidade, " + n(p.localidade) + " páginas de bairro ou localidade. Indexáveis: " + n(p.indexaveis) + ". Mantidas no ar com noindex ou redirecionamento: " + n(p.noindex_mantidas) + ".");
  out.push("");
  out.push("Regras usadas (territorial/config/indexacao.json): município A com " + cob.regras.municipio.A_min_ativos + "+ imóvel à venda, B com " + cob.regras.municipio.B_min_encerrados + "+ imóveis encerrados; localidade A com " + cob.regras.localidade.A_min_ativos + "+ à venda, B com " + cob.regras.localidade.B_min_encerrados + "+ encerrados.");
  out.push("");
  out.push("## Associação imóvel → município → bairro");
  out.push("");
  out.push("- Imóveis lidos: " + n(a.imoveis_lidos) + " (" + n(a.imoveis_ativos) + " à venda).");
  out.push("- À venda com município identificado: " + n(a.ativos_com_municipio) + " (" + pct(a.ativos_com_municipio, a.imoveis_ativos) + ").");
  out.push("- À venda com bairro ou localidade identificado: " + n(a.ativos_com_localidade) + " (" + pct(a.ativos_com_localidade, a.imoveis_ativos) + ").");
  out.push("- Bairros escritos pela Caixa sem localidade correspondente: " + n(a.bairros_da_caixa_sem_localidade) + " (lista em `territorial/dados/pendencias-associacao.json`).");
  out.push("- Cidades escritas pela Caixa sem município: " + (a.cidades_da_caixa_sem_municipio.length ? a.cidades_da_caixa_sem_municipio.map(function (x) { return x.cidade_caixa + "/" + x.uf + " (" + x.imoveis + ")"; }).join(", ") : "nenhuma") + ".");
  out.push("");
  out.push("| Método de associação | Imóveis |");
  out.push("|---|---:|");
  for (const k of Object.keys(a.metodos)) out.push("| " + k + " | " + n(a.metodos[k]) + " |");
  out.push("");
  if (prep.pendencias.length) {
    out.push("### Bairros da Caixa sem localidade (20 primeiros)");
    out.push("");
    out.push("| UF | Município | Bairro na Caixa | À venda | Total | Motivo |");
    out.push("|---|---|---|---:|---:|---|");
    for (const x of prep.pendencias.slice(0, 20)) out.push("| " + x.uf + " | " + x.municipio + " | " + x.bairro_caixa.replace(/\|/g, "/") + " | " + x.ativos + " | " + x.total + " | " + x.metodo + (x.candidatos ? " (" + x.candidatos.join(", ") + ")" : "") + " |");
    out.push("");
  }
  out.push("## O que esta base NÃO garante");
  out.push("");
  out.push("- Bairro oficial só existe onde há lei municipal ou malha de bairros do IBGE. " + n(soma("municipios_com_bairros_oficiais")) + " dos " + n(soma("municipios_na_base")) + " municípios têm essa lista (" + pct(soma("municipios_com_bairros_oficiais"), soma("municipios_na_base")) + "). Nos demais, os nomes de bairro vêm do OpenStreetMap e de CEPs e são marcados como denominação popular.");
  out.push("- Pesquisa de lei ou lista oficial de bairros na prefeitura: lista completa achada em " + n(leis.encontrada) + " municípios, lista parcial em " + n(leis.parcial) + ", procurada e não achada em " + n(leis.nao_encontrada) + ", não pesquisada em " + n(leis.nao_pesquisada) + " (municípios pequenos, sem bairros na malha do IBGE).");
  out.push("- " + pct(soma("por_confianca", "baixa"), soma("localidades_na_base")) + " das localidades têm confiança baixa (uma fonte só, sem documento oficial). Elas só ganham página quando a Caixa anuncia imóvel com aquele nome de bairro.");
  out.push("- Loteamentos, condomínios e residenciais vêm do OpenStreetMap e não são uma lista completa.");
  out.push("- A cobertura de 100% vale para municípios (" + n(soma("municipios_na_base")) + " de " + n(MUNICIPIOS_IBGE.RS + MUNICIPIOS_IBGE.SC) + ") e distritos do IBGE. Para bairros e localidades rurais, não existe lista oficial completa para comparar.");
  out.push("");
  return out.join("\n") + "\n";
}

module.exports = { relatorioCobertura, MUNICIPIOS_IBGE };
