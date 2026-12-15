"use strict";
// Normalizacao de nomes de municipios e localidades para associar o texto da
// Caixa (ex.: "LOT PQ RES SÃO PEDRO", "JD ALGARVE") aos nomes da base
// geografica (IBGE, OSM, CEP, leis municipais).

function normalizar(texto) {
  return String(texto == null ? "" : texto)
    .normalize("NFD").replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function slugify(texto) {
  return normalizar(texto).replace(/ /g, "-");
}

// Abreviacoes comuns nos cadastros da Caixa e dos Correios. So tokens
// inteiros; "s" sozinho nao vira "sao" (ambiguo), mas "n s" vira
// "nossa senhora".
const ABREV = {
  jd: "jardim", jdm: "jardim", jar: "jardim", jardins: "jardins",
  vl: "vila", v: "vila",
  pq: "parque", prq: "parque", pque: "parque",
  res: "residencial", resid: "residencial", rsd: "residencial",
  lot: "loteamento", lote: "loteamento", lotm: "loteamento", loteam: "loteamento",
  cj: "conjunto", conj: "conjunto", cjto: "conjunto",
  hab: "habitacional",
  cond: "condominio", condom: "condominio",
  sta: "santa", sto: "santo",
  bal: "balneario", baln: "balneario", balnear: "balneario",
  prof: "professor", profa: "professora",
  dr: "doutor", eng: "engenheiro", cel: "coronel", gen: "general", gal: "general",
  mal: "marechal", pres: "presidente", sen: "senador", dep: "deputado", gov: "governador",
  ver: "vereador", pe: "padre", fr: "frei",
  nsa: "nossa", sra: "senhora", sr: "senhor",
  sao: "sao", s: "s",
  ctr: "centro", cto: "centro",
  b: "bairro", bo: "bairro",
  com: "comunidade", loc: "localidade", lin: "linha",
};

function expandir(norm) {
  let t = norm.split(" ").filter(Boolean).map(function (w) { return ABREV[w] || w; }).join(" ");
  t = t.replace(/\bn s\b/g, "nossa senhora").replace(/\bnossa sra\b/g, "nossa senhora");
  return t;
}

// Prefixos genericos que a Caixa as vezes acrescenta ou omite.
const PREFIXOS_GENERICOS = [
  "bairro ", "loteamento ", "residencial ", "condominio ", "conjunto habitacional ",
  "conjunto residencial ", "conjunto ", "localidade ", "comunidade ", "distrito de ", "distrito ",
  "balneario ", "praia de ", "praia da ", "praia do ",
];

function semPrefixo(t) {
  let mudou = true;
  while (mudou) {
    mudou = false;
    for (const p of PREFIXOS_GENERICOS) {
      if (t.startsWith(p) && t.length > p.length + 1) { t = t.slice(p.length); mudou = true; }
    }
  }
  return t;
}

// Nucleo: sem palavras genericas em qualquer posicao. So e usado quando o
// resultado aponta para uma unica localidade do municipio.
const GENERICAS = new Set(["bairro", "loteamento", "residencial", "condominio", "conjunto",
  "habitacional", "localidade", "comunidade", "de", "da", "do", "das", "dos", "e"]);

function nucleo(t) {
  return t.split(" ").filter(function (w) { return w && !GENERICAS.has(w); }).join(" ");
}

// Chaves em ordem de forca (da mais exata para a mais solta).
function chaves(texto) {
  const n = normalizar(texto);
  const e = expandir(n);
  const p = semPrefixo(e);
  const c = nucleo(e);
  return { exata: n, expandida: e, sem_prefixo: p, nucleo: c };
}

module.exports = { normalizar, slugify, expandir, semPrefixo, nucleo, chaves };
