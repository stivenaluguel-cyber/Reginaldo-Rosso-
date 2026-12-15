#!/usr/bin/env node
"use strict";
// Exporta a ligacao imovel -> municipio -> localidade para regi_geo.imovel_localizacao
// (SQL de upsert). Usa os imoveis publicados no repositorio. Nao roda nada no banco.
// Uso: node territorial/scripts/exportar_imovel_localizacao.js [saida.sql]
const fs = require("fs");
const path = require("path");
const raiz = path.join(__dirname, "..", "..");
const { carregarImoveisLocais } = require("../imoveis-locais");
const { criarAssociador } = require("../associar");

function q(v) { return v == null || v === "" ? "null" : "'" + String(v).replace(/'/g, "''") + "'"; }

const saida = process.argv[2] || path.join(raiz, "_entrega_atlas_geo_2026-12-15", "supabase", "seed_imovel_localizacao.sql");
const a = criarAssociador();
const linhas = [];
for (const im of carregarImoveisLocais(raiz)) {
  if (!/^\d+$/.test(String(im.id))) continue;
  const r = a.associar(im);
  if (!r.municipio) continue;
  linhas.push("(" + [q(im.id), q(r.municipio.uf), q(r.municipio.codigo_ibge), q(r.localidade ? r.localidade.id : null), q(r.metodo || "sem_bairro"), q(im.cidade), q(im.bairro)].join(",") + ")");
}
linhas.sort();
let sql = "-- regi_geo.imovel_localizacao (gerado por territorial/scripts/exportar_imovel_localizacao.js)\nbegin;\n";
for (let i = 0; i < linhas.length; i += 500) {
  sql += "insert into regi_geo.imovel_localizacao (imovel_id, uf, municipio_codigo, localidade_id, metodo, cidade_caixa, bairro_caixa) values\n" +
    linhas.slice(i, i + 500).join(",\n") +
    "\non conflict (imovel_id) do update set uf = excluded.uf, municipio_codigo = excluded.municipio_codigo, localidade_id = excluded.localidade_id, metodo = excluded.metodo, cidade_caixa = excluded.cidade_caixa, bairro_caixa = excluded.bairro_caixa, atualizado_em = now();\n";
}
sql += "commit;\n";
fs.mkdirSync(path.dirname(saida), { recursive: true });
fs.writeFileSync(saida, sql);
console.log("imovel_localizacao=" + linhas.length + " -> " + saida);
