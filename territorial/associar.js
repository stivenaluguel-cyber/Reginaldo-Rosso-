"use strict";
// Associa cada imovel (cidade/bairro do cadastro da Caixa) ao municipio do
// IBGE e, quando possivel, a uma localidade da base. Nada e criado aqui:
// bairro sem correspondencia vira pendencia ("candidato a localidade nova").
const fs = require("fs");
const path = require("path");
const { normalizar, chaves } = require("./normalizar");

const DADOS = path.join(__dirname, "dados");

// Grafias da Caixa/Correios que diferem do nome oficial do IBGE.
// Chave: "UF|nome normalizado como vem da Caixa" -> slug do municipio.
const ALIAS_MUNICIPIO = {
  "SC|picarras": "balneario-picarras",
  "SC|balneario de picarras": "balneario-picarras",
  "SC|presidente castelo branco": "presidente-castello-branco",
  "SC|grao para": "grao-para",
  "SC|herval d oeste": "herval-d-oeste",
  "SC|herval do oeste": "herval-d-oeste",
  "SC|sao lourenco d oeste": "sao-lourenco-do-oeste",
  "SC|sao miguel d oeste": "sao-miguel-do-oeste",
  "SC|balneario rincao": "balneario-rincao",
  "SC|lajeado grande": "lajeado-grande",
  "SC|bom jesus": "bom-jesus",
  "RS|santana do livramento": "sant-ana-do-livramento",
  "RS|sant ana do livramento": "sant-ana-do-livramento",
  "RS|livramento": "sant-ana-do-livramento",
  "RS|chui": "chui",
  "RS|vespasiano correa": "vespasiano-correa",
  "RS|restinga seca": "restinga-seca",
  "RS|entre ijuis": "entre-ijuis",
  "RS|xangri la": "xangri-la",
  "RS|santo antonio da patrulha": "santo-antonio-da-patrulha",
};

function carregarMunicipios(dir) {
  return JSON.parse(fs.readFileSync(path.join(dir || DADOS, "municipios.json"), "utf8"));
}

function carregarLocalidades(uf, slug, dir) {
  const arq = path.join(dir || DADOS, "localidades", uf.toLowerCase(), slug + ".json");
  if (!fs.existsSync(arq)) return [];
  return JSON.parse(fs.readFileSync(arq, "utf8")).localidades;
}

// Indice de localidades de um municipio por chave, guardando todas as
// localidades que respondem a cada chave (para detectar ambiguidade).
function indexarLocalidades(lista) {
  const idx = { exata: new Map(), expandida: new Map(), sem_prefixo: new Map(), nucleo: new Map() };
  const add = function (mapa, k, loc) {
    if (!k) return;
    const arr = mapa.get(k) || [];
    if (arr.indexOf(loc) < 0) arr.push(loc);
    mapa.set(k, arr);
  };
  for (const loc of lista) {
    const nomes = [loc.nome].concat(loc.nomes_alternativos || []);
    for (const n of nomes) {
      const k = chaves(n);
      add(idx.exata, k.exata, loc);
      add(idx.expandida, k.expandida, loc);
      add(idx.sem_prefixo, k.sem_prefixo, loc);
      add(idx.nucleo, k.nucleo, loc);
    }
  }
  return idx;
}

// Entre varias localidades com a mesma chave, prefere bairro oficial, depois
// maior confianca. Se ainda empatar, devolve null (ambiguo).
const PESO_CAT = { bairro: 3, loteamento_condominio: 2, praia_balneario: 2, distrito: 1, localidade_rural: 0 };
const PESO_CONF = { alta: 3, media: 2, baixa: 1 };
function escolher(arr) {
  if (!arr || !arr.length) return null;
  if (arr.length === 1) return arr[0];
  const pont = function (l) { return (l.oficial_ibge ? 100 : 0) + (PESO_CAT[l.categoria] || 0) * 10 + (PESO_CONF[l.confianca] || 0); };
  const ord = arr.slice().sort(function (a, b) { return pont(b) - pont(a); });
  if (pont(ord[0]) === pont(ord[1])) return null;
  return ord[0];
}

function criarAssociador(opcoes) {
  const dir = (opcoes && opcoes.dir) || DADOS;
  const municipios = (opcoes && opcoes.municipios) || carregarMunicipios(dir);
  const porChave = new Map();
  const porSlug = new Map();
  for (const m of municipios) {
    porChave.set(m.uf + "|" + normalizar(m.nome), m);
    porSlug.set(m.uf + "|" + m.slug, m);
  }
  const cacheLoc = new Map();
  function locsDe(m) {
    const k = m.uf + "|" + m.slug;
    if (!cacheLoc.has(k)) {
      const lista = (opcoes && opcoes.carregarLocalidades ? opcoes.carregarLocalidades(m.uf, m.slug) : carregarLocalidades(m.uf, m.slug, dir));
      cacheLoc.set(k, { lista: lista, idx: indexarLocalidades(lista) });
    }
    return cacheLoc.get(k);
  }

  function municipioDe(cidade, uf) {
    const u = String(uf || "").toUpperCase();
    const n = normalizar(cidade);
    if (!n) return null;
    const alias = ALIAS_MUNICIPIO[u + "|" + n];
    if (alias && porSlug.has(u + "|" + alias)) return porSlug.get(u + "|" + alias);
    return porChave.get(u + "|" + n) || porSlug.get(u + "|" + n.replace(/ /g, "-")) || null;
  }

  // A Caixa as vezes poe o bairro "de verdade" entre parenteses:
  // "POSTO 9 (CAPAO NOVO)", "NOVA TRAMANDAI PLANO B (NOVA TRAMANDAI)".
  function localidadeDe(m, bairro) {
    const txt = String(bairro || "");
    const tentativas = [txt];
    const mp = txt.match(/^(.*?)\(([^)]+)\)\s*$/);
    if (mp) {
      const fora = mp[1].trim(), dentro = mp[2].trim();
      if (fora) tentativas.push(fora);
      if (dentro && !/^(distrito|sede|zona urbana|zona rural)$/i.test(dentro)) tentativas.push(dentro);
    }
    let ultimo = null;
    for (let i = 0; i < tentativas.length; i++) {
      const r = localidadeDeTexto(m, tentativas[i]);
      if (r.localidade) {
        if (i > 0) r.metodo = "parenteses_" + r.metodo;
        return r;
      }
      if (!ultimo || (ultimo.metodo === "sem_correspondencia" && r.metodo !== "sem_correspondencia")) ultimo = r;
    }
    return ultimo;
  }

  function localidadeDeTexto(m, bairro) {
    const k = chaves(bairro);
    if (!k.exata) return { localidade: null, metodo: "sem_bairro" };
    const { idx } = locsDe(m);
    for (const nivel of ["exata", "expandida", "sem_prefixo"]) {
      const arr = idx[nivel].get(k[nivel]);
      if (arr && arr.length) {
        const l = escolher(arr);
        if (l) return { localidade: l, metodo: nivel };
        return { localidade: null, metodo: "ambiguo_" + nivel, candidatos: arr.map(function (x) { return x.slug; }) };
      }
    }
    // Cruzado: chave sem prefixo do imovel contra a chave sem prefixo da base
    // ("Loteamento X" na Caixa e "X" na base, ou o contrario).
    const arrP = idx.sem_prefixo.get(k.expandida) || idx.expandida.get(k.sem_prefixo);
    if (arrP && arrP.length === 1) return { localidade: arrP[0], metodo: "sem_prefixo" };
    if (k.nucleo && k.nucleo.length >= 4) {
      const arrN = idx.nucleo.get(k.nucleo);
      if (arrN && arrN.length === 1) return { localidade: arrN[0], metodo: "nucleo" };
      if (arrN && arrN.length > 1) return { localidade: null, metodo: "ambiguo_nucleo", candidatos: arrN.map(function (x) { return x.slug; }) };
    }
    return { localidade: null, metodo: "sem_correspondencia" };
  }

  function associar(im) {
    const m = municipioDe(im.cidade, im.uf);
    if (!m) return { municipio: null, localidade: null, metodo_municipio: "sem_correspondencia", metodo: null };
    const r = localidadeDe(m, im.bairro);
    return { municipio: m, localidade: r.localidade, metodo_municipio: "nome", metodo: r.metodo, candidatos: r.candidatos || null };
  }

  return { municipios, municipioDe, localidadeDe, associar, locsDe, porSlug };
}

module.exports = { criarAssociador, carregarMunicipios, carregarLocalidades, indexarLocalidades, ALIAS_MUNICIPIO };
