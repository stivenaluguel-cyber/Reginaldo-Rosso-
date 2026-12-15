"use strict";
// Identificacao profissional por UF. Uma pagina do RS so mostra o registro
// do RS; uma pagina de SC so mostra o de SC. Fonte: config/identidade-profissional.json.
const fs = require("fs");
const path = require("path");

const ARQ = path.join(__dirname, "config", "identidade-profissional.json");
const UFS = ["RS", "SC"];
let _cache = null;

function carregar(arquivo) {
  if (!arquivo && _cache) return _cache;
  const cfg = JSON.parse(fs.readFileSync(arquivo || ARQ, "utf8"));
  const erros = validar(cfg);
  if (erros.length) throw new Error("identidade-profissional.json invalido: " + erros.join("; "));
  if (!arquivo) _cache = cfg;
  return cfg;
}

// Regras: cada UF tem o proprio registro; o registro exibido cita a propria
// UF e nunca a outra; numero so com digitos; numero de uma UF nao aparece na outra.
function validar(cfg) {
  const erros = [];
  if (!cfg || !cfg.por_uf) return ["sem por_uf"];
  for (const uf of UFS) {
    const e = cfg.por_uf[uf];
    if (!e) { erros.push("falta " + uf); continue; }
    if (e.uf !== uf) erros.push(uf + ": campo uf diferente");
    if (e.numero != null && e.numero !== "" && !/^\d+$/.test(String(e.numero))) erros.push(uf + ": numero com caractere nao numerico");
    if (e.registro_exibicao) {
      if (e.registro_exibicao.indexOf("CRECI/" + uf) !== 0) erros.push(uf + ": registro_exibicao nao comeca com CRECI/" + uf);
      if (e.numero && e.registro_exibicao.indexOf(String(e.numero)) < 0) erros.push(uf + ": registro_exibicao nao contem o numero");
      for (const outra of UFS) {
        if (outra !== uf && e.registro_exibicao.indexOf("CRECI/" + outra) >= 0) erros.push(uf + ": registro cita " + outra);
      }
    }
  }
  const a = cfg.por_uf.RS, b = cfg.por_uf.SC;
  if (a && b && a.numero && b.numero && String(a.numero) === String(b.numero)) erros.push("RS e SC com o mesmo numero");
  return erros;
}

function daUF(uf, cfg) {
  const c = cfg || carregar();
  const u = String(uf || "").toUpperCase();
  if (UFS.indexOf(u) < 0) throw new Error("UF fora da cobertura: " + uf);
  const e = c.por_uf[u];
  const pendente = !e.numero || !e.registro_exibicao;
  return {
    uf: u,
    estado: e.estado,
    responsavel: c.responsavel,
    atividade: c.atividade,
    aviso_leiloeiro: c.aviso_leiloeiro,
    conselho: e.conselho,
    registro: pendente ? null : e.registro_exibicao,
    pendente: pendente,
    whatsapp: e.whatsapp,
    telefone: e.telefone_exibicao,
  };
}

function esc(s) {
  return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

// Texto curto: "Reginaldo Rosso - Corretor de Imóveis · CRECI/RS 28565J"
function linhaCurta(uf, cfg) {
  const i = daUF(uf, cfg);
  return i.registro
    ? esc(i.responsavel) + " - Corretor de Imóveis &middot; " + esc(i.registro)
    : esc(i.responsavel) + " - Corretor de Imóveis &middot; registro no " + esc(i.conselho) + " em atualização";
}

function rodapeHTML(uf, cfg) {
  const i = daUF(uf, cfg);
  return '<b>' + esc(i.responsavel) + '</b> - Corretor de Imóveis &middot; ' +
    (i.registro ? esc(i.registro) : 'registro no ' + esc(i.conselho) + ' em atualização') + '<br>' +
    'Valores e situação sujeitos a alteração &mdash; confirme sempre no edital e na ficha oficial da Caixa. ' +
    'Site de um corretor credenciado; não é um site oficial da CAIXA. ' + esc(i.aviso_leiloeiro);
}

module.exports = { carregar, validar, daUF, linhaCurta, rodapeHTML, UFS };
