#!/usr/bin/env node
"use strict";
// Gera as paginas territoriais a partir dos arquivos ja publicados no repositorio
// (imoveis-rs.json, imoveis-sc.json e /imovel/*.html), sem acesso ao banco.
// No CI, quem gera e o gerar-imoveis.js com a lista vinda do banco.
//
// Uso:
//   node territorial/gerar-local.js              paginas territoriais + 404 + sitemaps + indices
//   node territorial/gerar-local.js --hubs       tambem regrava os hubs de cidade ja existentes
//   node territorial/gerar-local.js --relatorio  tambem escreve docs/territorial/COBERTURA.md
const fs = require("fs");
const path = require("path");
const raiz = path.join(__dirname, "..");
const g = require("../gerar-imoveis.js");
const T = require("./gerar-territorial");
const { carregarImoveisLocais } = require("./imoveis-locais");
const { relatorioCobertura } = require("./relatorio");

const args = process.argv.slice(2);
const imoveis = carregarImoveisLocais(raiz);
const hubs = g.calcularHubCidades(imoveis, raiz);
const prep = T.prepararTerritorial({ imoveis: imoveis, hubs: hubs, raiz: raiz });

if (args.indexOf("--hubs") >= 0) {
  for (const hub of hubs) {
    const arq = path.join(raiz, "leilao-caixa", hub.uf.toLowerCase(), hub.slug + ".html");
    fs.mkdirSync(path.dirname(arq), { recursive: true });
    fs.writeFileSync(arq, g.gerarHubCidade(hub, imoveis, hubs, T.extrasDoHub(prep, hub) || undefined));
  }
}

const r = T.gerarTerritorial(prep, { gerarHub: g.gerarHubCidade, imoveis: imoveis, hubs: hubs });
if (args.indexOf("--relatorio") >= 0) {
  const md = relatorioCobertura(r.cobertura, prep);
  fs.mkdirSync(path.join(raiz, "docs", "territorial"), { recursive: true });
  fs.writeFileSync(path.join(raiz, "docs", "territorial", "COBERTURA.md"), md);
}

const t = prep.totais, c = r.cobertura;
console.log("Imoveis lidos: " + t.imoveis + " (" + t.ativos + " a venda)");
console.log("Ativos com municipio: " + t.ativos_com_municipio + " | com bairro/localidade: " + t.ativos_com_localidade);
console.log("Hubs existentes: " + hubs.length);
for (const uf of ["RS", "SC"]) {
  const u = c.por_uf[uf];
  console.log(uf + ": municipios A=" + u.municipios_A + " B=" + u.municipios_B + " C=" + u.municipios_C + " | com pagina=" + u.municipios_com_pagina + " | localidades A=" + u.localidades_A + " B=" + u.localidades_B);
}
console.log("Paginas no manifesto: " + r.paginas.length + " (indexaveis " + c.paginas.indexaveis + ", noindex " + c.paginas.noindex_mantidas + "); arquivos alterados: " + r.gravadas);
console.log("Bairros da Caixa sem localidade: " + c.associacao.bairros_da_caixa_sem_localidade + " | cidades sem municipio: " + c.associacao.cidades_da_caixa_sem_municipio.length);
