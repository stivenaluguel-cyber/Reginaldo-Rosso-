#!/usr/bin/env node
"use strict";
// Revalidacao da base territorial contra a API de Localidades do IBGE.
// So le e relata: nao altera arquivo nenhum. Sai com codigo 1 se algum
// municipio ou distrito do IBGE estiver faltando na base (ou sobrando).
// Uso: node territorial/scripts/revalidar-ibge.js [--markdown arquivo.md]
const fs = require("fs");
const path = require("path");
const DADOS = path.join(__dirname, "..", "dados");
const API = "https://servicodados.ibge.gov.br/api/v1/localidades/estados/";

async function baixar(url) {
  for (let t = 1; t <= 3; t++) {
    try {
      const r = await fetch(url, { headers: { "User-Agent": "revalidacao-base-territorial" } });
      if (!r.ok) throw new Error("HTTP " + r.status);
      return await r.json();
    } catch (e) {
      if (t === 3) throw e;
      await new Promise(function (ok) { setTimeout(ok, 2000 * t); });
    }
  }
}

function norm(s) { return String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim(); }

async function main() {
  const args = process.argv.slice(2);
  const iMd = args.indexOf("--markdown");
  const base = JSON.parse(fs.readFileSync(path.join(DADOS, "municipios.json"), "utf8"));
  const linhas = ["# Revalidação da base territorial (IBGE)", ""];
  let problemas = 0;
  for (const uf of ["RS", "SC"]) {
    const ibgeMun = await baixar(API + uf + "/municipios");
    const ibgeDist = await baixar(API + uf + "/distritos");
    const daBase = base.filter(function (m) { return m.uf === uf; });
    const porCod = new Map(daBase.map(function (m) { return [m.codigo_ibge, m]; }));
    const codIbge = new Set(ibgeMun.map(function (m) { return String(m.id); }));
    const faltam = ibgeMun.filter(function (m) { return !porCod.has(String(m.id)); });
    const sobram = daBase.filter(function (m) { return !codIbge.has(m.codigo_ibge); });
    const nomeMudou = ibgeMun.filter(function (m) { const b = porCod.get(String(m.id)); return b && norm(b.nome) !== norm(m.nome); });

    // distritos: compara com as localidades categoria "distrito" (sede ou distrito)
    const codDistBase = new Set();
    for (const m of daBase) {
      const arq = path.join(DADOS, "localidades", uf.toLowerCase(), m.slug + ".json");
      const d = JSON.parse(fs.readFileSync(arq, "utf8"));
      for (const l of d.localidades) if (l.codigo_distrito) codDistBase.add(String(l.codigo_distrito));
    }
    const distFaltam = ibgeDist.filter(function (d) { return !codDistBase.has(String(d.id)); });

    problemas += faltam.length + sobram.length + distFaltam.length;
    linhas.push("## " + uf);
    linhas.push("");
    linhas.push("| Item | IBGE | Base | Situação |");
    linhas.push("|---|---:|---:|---|");
    linhas.push("| Municípios | " + ibgeMun.length + " | " + daBase.length + " | " + (faltam.length || sobram.length ? "DIVERGE" : "ok") + " |");
    linhas.push("| Distritos | " + ibgeDist.length + " | " + codDistBase.size + " | " + (distFaltam.length ? distFaltam.length + " faltando" : "ok") + " |");
    linhas.push("");
    if (faltam.length) linhas.push("- Municípios do IBGE fora da base: " + faltam.map(function (m) { return m.nome + " (" + m.id + ")"; }).join(", "));
    if (sobram.length) linhas.push("- Municípios da base que o IBGE não lista mais: " + sobram.map(function (m) { return m.nome + " (" + m.codigo_ibge + ")"; }).join(", "));
    if (nomeMudou.length) linhas.push("- Nome diferente do IBGE (conferir grafia): " + nomeMudou.map(function (m) { return porCod.get(String(m.id)).nome + " → " + m.nome; }).join(", "));
    if (distFaltam.length) linhas.push("- Distritos do IBGE sem registro na base: " + distFaltam.slice(0, 30).map(function (d) { return d.nome + " (" + d.id + ")"; }).join(", ") + (distFaltam.length > 30 ? " e mais " + (distFaltam.length - 30) : ""));
    linhas.push("");
  }
  linhas.push(problemas ? "**Há divergências: atualizar a base (ver docs/territorial/README.md, seção Atualizar a base).**" : "Base confere com o IBGE.");
  const md = linhas.join("\n") + "\n";
  if (iMd >= 0 && args[iMd + 1]) fs.writeFileSync(args[iMd + 1], md);
  process.stdout.write(md);
  process.exitCode = problemas ? 1 : 0;
}

main().catch(function (e) { console.error("Falha ao consultar o IBGE: " + e.message); process.exitCode = 2; });
