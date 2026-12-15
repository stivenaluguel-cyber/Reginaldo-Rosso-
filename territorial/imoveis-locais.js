"use strict";
// Monta a lista de imoveis a partir dos arquivos ja publicados no repositorio
// (imoveis-rs.json, imoveis-sc.json e paginas /imovel/*.html de imoveis
// encerrados). Serve para gerar e testar as paginas territoriais fora do CI,
// sem acesso ao banco. No CI, gerar-imoveis.js passa a lista vinda do banco.
const fs = require("fs");
const path = require("path");

function decodificar(s) {
  return String(s || "")
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'");
}

// Titulo das paginas encerradas (gerar-imoveis.js paginaEncerrada):
// "<tipo> em <Cidade>[ - <Bairro>]/<UF> - Encerrado | Reginaldo Rosso"
const RE_TITULO_ENC = /<title>(.*?) em (.*?)\/(RS|SC) - Encerrado \| Reginaldo Rosso<\/title>/;

function lerEncerrados(raiz) {
  const dir = path.join(raiz, "imovel");
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const f of fs.readdirSync(dir)) {
    if (!f.endsWith(".html")) continue;
    const html = fs.readFileSync(path.join(dir, f), "utf8");
    const m = html.slice(0, 6000).match(RE_TITULO_ENC);
    if (!m) continue;
    const local = decodificar(m[2]);
    const i = local.indexOf(" - ");
    out.push({
      id: f.replace(".html", ""),
      tipo: decodificar(m[1]),
      cidade: (i >= 0 ? local.slice(0, i) : local).toUpperCase(),
      bairro: i >= 0 ? local.slice(i + 3).toUpperCase() : "",
      uf: m[3],
      status: "Indisponivel",
    });
  }
  return out;
}

function lerAtivos(raiz) {
  const out = [];
  for (const uf of ["rs", "sc"]) {
    const arq = path.join(raiz, "imoveis-" + uf + ".json");
    if (!fs.existsSync(arq)) continue;
    for (const im of JSON.parse(fs.readFileSync(arq, "utf8"))) {
      out.push(Object.assign({}, im, { status: "Disponivel", tipo: im.tipo_real || im.tipo }));
    }
  }
  return out;
}

function carregarImoveisLocais(raiz) {
  const ativos = lerAtivos(raiz);
  const ids = new Set(ativos.map(function (i) { return String(i.id); }));
  const enc = lerEncerrados(raiz).filter(function (i) { return !ids.has(String(i.id)); });
  return ativos.concat(enc);
}

module.exports = { carregarImoveisLocais, lerEncerrados, lerAtivos };
