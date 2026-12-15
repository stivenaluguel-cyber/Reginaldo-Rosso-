"use strict";
// Paginas territoriais do Reginaldo Rosso: estado > municipio > bairro/localidade.
//
// Regras de publicacao (config/indexacao.json):
//   A = tem imovel da Caixa a venda agora  -> pagina publicada, indexavel
//   B = sem imovel agora, com historico real de imoveis da Caixa no lugar -> publicada, indexavel
//   C = sem conteudo suficiente -> nenhum arquivo; o 404.html atende a URL (HTTP 404, noindex)
// Pagina que ja foi publicada e caiu para C continua no ar, com noindex,follow.
//
// Nada aqui usa data/hora da execucao: a mesma lista de imoveis gera os mesmos arquivos.
const fs = require("fs");
const path = require("path");
const H = require("./html");
const identidade = require("./identidade");
const { criarAssociador } = require("./associar");
const { normalizar } = require("./normalizar");

const RAIZ_PADRAO = path.join(__dirname, "..");
const BASE = H.BASE;
const esc = H.esc, brl = H.brl;

function lerConfig(raiz) {
  return JSON.parse(fs.readFileSync(path.join(raiz || RAIZ_PADRAO, "territorial", "config", "indexacao.json"), "utf8"));
}

const NOME_UF = { RS: "Rio Grande do Sul", SC: "Santa Catarina" };
const PREP_UF = { RS: "no", SC: "em" };

function ativo(im) { return (im.status || "Disponivel") === "Disponivel"; }
function num(x) { const n = Number(x); return isFinite(n) ? n : 0; }
function cmpTexto(a, b) { return String(a).localeCompare(String(b), "pt-BR"); }
function cap(s) {
  s = String(s || "").toLowerCase();
  const part = new Set(["do", "da", "de", "dos", "das", "e", "em", "no", "na", "nos", "nas"]);
  return s.replace(/(^|[\s\-\/(])(\p{L}+)/gu, function (m, a, b) { return a + (part.has(b) && a ? b : b.charAt(0).toUpperCase() + b.slice(1)); });
}
// A Caixa e o classificador do site escrevem sem acento ("Imovel", "Galpao").
const ACENTO_TIPO = { "imovel": "Imóvel", "imovel comercial": "Imóvel comercial", "imovel rural": "Imóvel rural", "predio": "Prédio", "galpao": "Galpão" };
function tipoDe(im) {
  const t = String((im._det && im._det.tipo_real) || im.tipo_real || im.tipo || "").trim();
  if (!t) return "Imóvel";
  return ACENTO_TIPO[t.toLowerCase()] || t;
}
function pluralPalavra(w) {
  const l = w.toLowerCase();
  if (["de", "da", "do", "com", "e"].indexOf(l) >= 0) return w;
  if (/ão$/.test(l)) return w.slice(0, -2) + "ões";
  if (/[aeiou]l$/.test(l)) return w.slice(0, -1) + "is";
  if (/m$/.test(l)) return w.slice(0, -1) + "ns";
  if (/[rsz]$/.test(l)) return w + "es";
  return w + "s";
}
// "3 apartamentos", "1 terreno", "2 imóveis comerciais"
function qtdTipo(qtd, tipo) {
  const t = String(tipo).toLowerCase();
  return qtd + " " + (qtd === 1 ? t : t.split(" ").map(pluralPalavra).join(" "));
}
function modalidadeDe(im) {
  const m = String(im.modalidade || "");
  if (/leil/i.test(m)) return "Leilão";
  if (/venda direta/i.test(m)) return "Venda Direta Online";
  if (/venda online/i.test(m)) return "Venda Online";
  if (/licita/i.test(m)) return "Licitação Aberta";
  return m ? "Outra modalidade" : "Modalidade não informada";
}
function financiavelDe(im) {
  if (typeof im._financiavel === "boolean") return im._financiavel;
  if (im.financiamento === true) return true;
  if (im.financiamento === false) return false;
  return null;
}
function fotoPadrao(im) {
  if (im.excluir_foto) return "/og-image.png";
  return "https://venda-imoveis.caixa.gov.br/fotos/F" + im.id + "21.jpg";
}
// Mesmo slug que gerar-imoveis.js (hubSlugify) daria se a cidade virasse hub:
// assim a URL da cidade nao muda quando ela entra no top 10.
function slugCaixa(cidadeUpper) {
  return String(cidadeUpper || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}
function haversineKm(a, b) {
  if (a.lat == null || b.lat == null) return null;
  const R = 6371, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLon = (b.lon - a.lon) * rad;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}
function contar(lista, fn) {
  const c = new Map();
  for (const x of lista) { const k = fn(x); c.set(k, (c.get(k) || 0) + 1); }
  return Array.from(c.entries()).sort(function (a, b) { return b[1] - a[1] || cmpTexto(a[0], b[0]); });
}
function mediana(v) {
  if (!v.length) return 0;
  const s = v.slice().sort(function (a, b) { return a - b; });
  const i = Math.floor(s.length / 2);
  return s.length % 2 ? s[i] : (s[i - 1] + s[i]) / 2;
}
function ordenarImoveis(lista) {
  return lista.slice().sort(function (a, b) { return num(b.desconto) - num(a.desconto) || num(a.preco) - num(b.preco) || cmpTexto(a.id, b.id); });
}
function listaTexto(pares, max) {
  const p = pares.slice(0, max || 4).map(function (x) { return qtdTipo(x[1], x[0]); });
  if (p.length <= 1) return p.join("");
  return p.slice(0, -1).join(", ") + " e " + p[p.length - 1];
}
function estatisticas(ativos) {
  const precos = ativos.map(function (i) { return num(i.preco); }).filter(function (x) { return x > 0; });
  const desc = ativos.map(function (i) { return num(i.desconto); }).filter(function (x) { return x > 0; });
  return {
    n: ativos.length,
    tipos: contar(ativos, tipoDe),
    modalidades: contar(ativos, modalidadeDe),
    preco_min: precos.length ? Math.min.apply(null, precos) : 0,
    preco_max: precos.length ? Math.max.apply(null, precos) : 0,
    preco_mediano: mediana(precos),
    desconto_max: desc.length ? Math.max.apply(null, desc) : 0,
    desconto_medio: desc.length ? desc.reduce(function (s, x) { return s + x; }, 0) / desc.length : 0,
    com_desconto: desc.length,
    financiaveis: ativos.filter(function (i) { return financiavelDe(i) === true; }).length,
    financiamento_informado: ativos.filter(function (i) { return financiavelDe(i) !== null; }).length,
  };
}

const ROTULO_CATEGORIA = {
  "bairro/oficial": "Bairro oficial",
  "bairro/denominacao_popular": "Bairro (denominação popular, sem lei de bairros localizada)",
  "distrito/sede": "Sede de distrito (IBGE)",
  "distrito/distrito": "Distrito (IBGE)",
  "distrito/subdistrito": "Subdistrito (IBGE)",
  "praia_balneario/praia_balneario": "Praia ou balneário",
  "loteamento_condominio/loteamento": "Loteamento",
  "loteamento_condominio/condominio": "Condomínio",
  "loteamento_condominio/residencial": "Residencial",
  "loteamento_condominio/conjunto_habitacional": "Conjunto habitacional",
  "loteamento_condominio/loteamento_ou_condominio": "Loteamento ou condomínio",
};
function rotuloCategoria(l) {
  const k = l.categoria + "/" + l.subcategoria;
  if (ROTULO_CATEGORIA[k]) return ROTULO_CATEGORIA[k];
  if (l.categoria === "localidade_rural") {
    const s = String(l.subcategoria || "").replace(/_/g, " ");
    return "Localidade rural" + (s && s !== "comunidade ou localidade" ? " (" + s + ")" : "");
  }
  return "Localidade";
}
const ROTULO_CONFIANCA = { alta: "alta", media: "média", baixa: "baixa" };

// ------------------------------------------------------------------
// 1. Preparacao: associa cada imovel a municipio e localidade e decide A/B/C
// ------------------------------------------------------------------
function prepararTerritorial(opcoes) {
  const raiz = opcoes.raiz || RAIZ_PADRAO;
  const cfg = opcoes.config || lerConfig(raiz);
  const assoc = opcoes.associador || criarAssociador({ dir: path.join(raiz, "territorial", "dados") });
  const hubs = opcoes.hubs || [];
  const metodosAceitos = new Set(cfg.localidade.metodos_aceitos);

  const muns = new Map(); // uf|slug -> registro
  function regMun(m) {
    const k = m.uf + "|" + m.slug;
    if (!muns.has(k)) muns.set(k, { m: m, ativos: [], encerrados: [], locs: new Map(), semLocalidade: [] });
    return muns.get(k);
  }
  for (const m of assoc.municipios) regMun(m);

  const vinculos = new Map();
  const semMunicipio = new Map();
  const pend = new Map();
  let nAtivos = 0, nAtivosMun = 0, nAtivosLoc = 0, nTotal = 0, nTotalLoc = 0;
  const metodos = {};

  for (const im of opcoes.imoveis) {
    if (!im || !im.id || (im.uf !== "RS" && im.uf !== "SC")) continue;
    nTotal++;
    const at = ativo(im);
    if (at) nAtivos++;
    const r = assoc.associar(im);
    if (!r.municipio) {
      const k = im.uf + "|" + String(im.cidade || "").toUpperCase();
      semMunicipio.set(k, (semMunicipio.get(k) || 0) + 1);
      continue;
    }
    if (at) nAtivosMun++;
    const reg = regMun(r.municipio);
    (at ? reg.ativos : reg.encerrados).push(im);
    metodos[r.metodo] = (metodos[r.metodo] || 0) + 1;
    let loc = null;
    if (r.localidade && metodosAceitos.has(r.metodo)) {
      loc = r.localidade;
      if (!reg.locs.has(loc.id)) reg.locs.set(loc.id, { l: loc, ativos: [], encerrados: [] });
      const rl = reg.locs.get(loc.id);
      (at ? rl.ativos : rl.encerrados).push(im);
      nTotalLoc++;
      if (at) nAtivosLoc++;
    } else {
      reg.semLocalidade.push(im);
      if (r.metodo !== "sem_bairro") {
        const kp = r.municipio.uf + "|" + r.municipio.slug + "|" + normalizar(im.bairro);
        if (!pend.has(kp)) pend.set(kp, { uf: r.municipio.uf, municipio: r.municipio.nome, codigo_ibge: r.municipio.codigo_ibge, bairro_caixa: String(im.bairro || "").trim(), metodo: r.metodo, candidatos: r.candidatos || null, ativos: 0, total: 0, ids: [] });
        const p = pend.get(kp);
        p.total++; if (at) p.ativos++;
        if (p.ids.length < 5) p.ids.push(String(im.id));
      }
    }
    vinculos.set(String(im.id), { municipio: r.municipio, localidade: loc, metodo: r.metodo });
  }

  // Hubs existentes (paginas de cidade ja indexadas) mantem a URL deles.
  const hubDe = new Map();
  for (const h of hubs) {
    const m = assoc.municipioDe(h.cidade, h.uf);
    if (m) hubDe.set(m.uf + "|" + m.slug, h);
  }

  // Slug da URL: o do hub, se houver; senao o que o hub teria (nome da cidade na Caixa);
  // sem imovel, o slug do IBGE. Colisao dentro da UF cai no slug do IBGE.
  const usados = new Set();
  for (const reg of muns.values()) {
    reg.hub = hubDe.get(reg.m.uf + "|" + reg.m.slug) || null;
    if (reg.hub) usados.add(reg.m.uf + "|" + reg.hub.slug);
  }
  const ordenados = Array.from(muns.values()).sort(function (a, b) { return cmpTexto(a.m.uf + a.m.slug, b.m.uf + b.m.slug); });
  for (const reg of ordenados) {
    if (reg.hub) { reg.pslug = reg.hub.slug; continue; }
    const nomes = contar(reg.ativos.concat(reg.encerrados), function (i) { return String(i.cidade || "").toUpperCase().trim(); }).filter(function (x) { return x[0]; });
    let p = nomes.length ? slugCaixa(nomes[0][0]) : reg.m.slug;
    if (!p || usados.has(reg.m.uf + "|" + p)) p = reg.m.slug;
    usados.add(reg.m.uf + "|" + p);
    reg.pslug = p;
  }

  // Estado A/B/C de cada municipio e localidade
  for (const reg of muns.values()) {
    reg.url = "/leilao-caixa/" + reg.m.uf.toLowerCase() + "/" + reg.pslug + ".html";
    reg.ativos = ordenarImoveis(reg.ativos);
    reg.encerrados = reg.encerrados.slice().sort(function (a, b) { return cmpTexto(a.id, b.id); });
    reg.estado = reg.ativos.length >= cfg.municipio.A_min_ativos ? "A"
      : (reg.encerrados.length >= cfg.municipio.B_min_encerrados ? "B" : "C");
    // hub sempre tem pagina (gerada por gerar-imoveis.js), mesmo sem estoque
    reg.temPagina = !!reg.hub || reg.estado !== "C";
    for (const rl of reg.locs.values()) {
      rl.ativos = ordenarImoveis(rl.ativos);
      rl.encerrados = rl.encerrados.slice().sort(function (a, b) { return cmpTexto(a.id, b.id); });
      rl.estado = !reg.temPagina ? "C"
        : rl.ativos.length >= cfg.localidade.A_min_ativos ? "A"
        : (rl.encerrados.length >= cfg.localidade.B_min_encerrados ? "B" : "C");
      rl.url = "/leilao-caixa/" + reg.m.uf.toLowerCase() + "/" + reg.pslug + "/" + rl.l.slug + ".html";
    }
  }

  const pendencias = Array.from(pend.values()).sort(function (a, b) { return b.ativos - a.ativos || b.total - a.total || cmpTexto(a.uf + a.municipio + a.bairro_caixa, b.uf + b.municipio + b.bairro_caixa); });
  const semMun = Array.from(semMunicipio.entries()).map(function (e) { const p = e[0].split("|"); return { uf: p[0], cidade_caixa: p[1], imoveis: e[1] }; })
    .sort(function (a, b) { return b.imoveis - a.imoveis || cmpTexto(a.cidade_caixa, b.cidade_caixa); });

  return {
    raiz: raiz, cfg: cfg, assoc: assoc, muns: muns, vinculos: vinculos,
    pendencias: pendencias, semMunicipio: semMun,
    totais: { imoveis: nTotal, ativos: nAtivos, ativos_com_municipio: nAtivosMun, ativos_com_localidade: nAtivosLoc, imoveis_com_localidade: nTotalLoc, metodos: metodos },
  };
}

// Links para a pagina de imovel (migalhas): municipio e localidade com pagina.
function linksDoImovel(prep, id) {
  const v = prep.vinculos.get(String(id));
  if (!v) return null;
  const reg = prep.muns.get(v.municipio.uf + "|" + v.municipio.slug);
  if (!reg || !reg.temPagina) return null;
  const out = { municipio: { nome: reg.m.nome, url: reg.url }, localidade: null };
  if (v.localidade) {
    const rl = reg.locs.get(v.localidade.id);
    if (rl && (rl.estado === "A" || rl.estado === "B")) out.localidade = { nome: rl.l.nome, url: rl.url };
  }
  return out;
}

// ------------------------------------------------------------------
// 2. Blocos de conteudo
// ------------------------------------------------------------------
function cidadesProximas(prep, m, max) {
  const out = [];
  for (const reg of prep.muns.values()) {
    if (reg.m === m || reg.estado !== "A") continue;
    const d = haversineKm(m, reg.m);
    if (d == null) continue;
    out.push({ reg: reg, km: d });
  }
  out.sort(function (a, b) { return a.km - b.km || cmpTexto(a.reg.m.nome, b.reg.m.nome); });
  return out.slice(0, max);
}

function blocoCidadesProximas(prep, m, titulo) {
  const prox = cidadesProximas(prep, m, prep.cfg.cidades_proximas);
  if (!prox.length) return "";
  return `<h2>${esc(titulo)}</h2>
<table class="tabela"><thead><tr><th>Cidade</th><th>Distância aproximada</th><th class="n">Imóveis à venda</th></tr></thead><tbody>
${prox.map(function (p) { return `<tr><td><a href="${p.reg.url}">${esc(p.reg.m.nome)}/${p.reg.m.uf}</a></td><td>${Math.round(p.km)} km (em linha reta)</td><td class="n">${p.reg.ativos.length}</td></tr>`; }).join("\n")}
</tbody></table>`;
}

function blocoTerritorio(m, locsResumo) {
  const c = m.contagem || {};
  const fatos = [];
  if (m.populacao_2022) fatos.push(`<div class="fato"><b>${Number(m.populacao_2022).toLocaleString("pt-BR")}</b>habitantes no Censo 2022 (IBGE)</div>`);
  if (m.regiao_imediata) fatos.push(`<div class="fato"><b>${esc(m.regiao_imediata)}</b>região geográfica imediata (IBGE)</div>`);
  if (m.distritos && m.distritos.length) fatos.push(`<div class="fato"><b>${m.distritos.length} ${m.distritos.length === 1 ? "distrito" : "distritos"}</b>${esc(m.distritos.slice(0, 6).join(", "))}${m.distritos.length > 6 ? "…" : ""}</div>`);
  const partes = [
    [c.bairro_oficial, "bairro oficial", "bairros oficiais"],
    [c.bairro_popular, "bairro por denominação popular", "bairros por denominação popular"],
    [c.distrito, "distrito ou subdistrito do IBGE", "distritos e subdistritos do IBGE"],
    [c.localidade_rural, "localidade rural", "localidades rurais"],
    [c.loteamento_condominio, "loteamento ou condomínio", "loteamentos e condomínios"],
    [c.praia_balneario, "praia ou balneário", "praias e balneários"],
  ].filter(function (x) { return x[0] > 0; }).map(function (x) { return x[0].toLocaleString("pt-BR") + " " + (x[0] === 1 ? x[1] : x[2]); });
  fatos.push(`<div class="fato"><b>${(c.total || 0).toLocaleString("pt-BR")} ${c.total === 1 ? "localidade" : "localidades"} na base</b>${esc(partes.join(", "))}</div>`);
  const status = {
    bairros_oficiais: "Os bairros oficiais vêm da lei municipal ou da malha de bairros do IBGE (Censo 2022).",
    bairros_nao_oficiais: "Não localizamos lei municipal de bairros com lista completa; os nomes de bairro vêm de mapas colaborativos (OpenStreetMap) e de CEPs, e são marcados como denominação popular.",
    distritos_e_localidades_rurais: "O município não tem bairros oficiais publicados na malha do IBGE; a base usa distritos do IBGE e localidades rurais.",
    so_distritos: "Para este município a base só tem os distritos do IBGE.",
  }[m.status_cobertura] || "";
  return `<div class="fatos">${fatos.join("")}</div>
<p class="fonte">${esc(status)} Fontes: <a href="https://servicodados.ibge.gov.br/api/docs/localidades" rel="nofollow noopener" target="_blank">IBGE Localidades</a>, <a href="https://www.ibge.gov.br/geociencias/organizacao-do-territorio/malhas-territoriais.html" rel="nofollow noopener" target="_blank">malhas do IBGE</a>, OpenStreetMap e OpenCEP.${locsResumo ? " " + locsResumo : ""}</p>`;
}

function chipsLocalidades(reg) {
  const comPagina = Array.from(reg.locs.values()).filter(function (rl) { return rl.estado === "A" || rl.estado === "B"; })
    .sort(function (a, b) { return b.ativos.length - a.ativos.length || b.encerrados.length - a.encerrados.length || cmpTexto(a.l.nome, b.l.nome); });
  if (!comPagina.length) return "";
  return `<div class="chips">${comPagina.map(function (rl) {
    return `<a class="chip" href="${rl.url}">${esc(rl.l.nome)}${rl.ativos.length ? " (" + rl.ativos.length + ")" : ""}</a>`;
  }).join("")}</div>`;
}

function tabelaResumo(st) {
  const linhas = [];
  linhas.push(`<tr><td>Faixa de preço</td><td class="n">${st.preco_min > 0 ? brl(st.preco_min) + " a " + brl(st.preco_max) : "—"}</td></tr>`);
  if (st.preco_mediano > 0 && st.n > 2) linhas.push(`<tr><td>Preço mediano</td><td class="n">${brl(st.preco_mediano)}</td></tr>`);
  if (st.com_desconto) linhas.push(`<tr><td>Imóveis abaixo da avaliação</td><td class="n">${st.com_desconto} de ${st.n} (até ${Math.round(st.desconto_max)}%, média ${Math.round(st.desconto_medio)}%)</td></tr>`);
  if (st.financiamento_informado) linhas.push(`<tr><td>Aceitam financiamento (segundo a Caixa)</td><td class="n">${st.financiaveis} de ${st.n}</td></tr>`);
  linhas.push(`<tr><th colspan="2">Por tipo</th></tr>`);
  for (const t of st.tipos.slice(0, 6)) linhas.push(`<tr><td>${esc(t[0])}</td><td class="n">${t[1]}</td></tr>`);
  linhas.push(`<tr><th colspan="2">Por modalidade</th></tr>`);
  for (const t of st.modalidades) linhas.push(`<tr><td>${esc(t[0])}</td><td class="n">${t[1]}</td></tr>`);
  return `<table class="tabela"><tbody>${linhas.join("\n")}</tbody></table>`;
}

function listaEncerrados(lista, max, rotulo) {
  if (!lista.length) return "";
  const mostra = lista.slice(0, max);
  return `<ul style="line-height:1.9;font-size:.9rem;padding-left:1.2rem">${mostra.map(function (im) {
    return `<li><a href="/imovel/${esc(im.id)}.html">${esc(tipoDe(im))}${rotulo(im) ? " - " + esc(rotulo(im)) : ""} (cód. ${esc(im.id)})</a></li>`;
  }).join("")}</ul>${lista.length > max ? `<p class="fonte">E mais ${lista.length - max} imóveis encerrados.</p>` : ""}`;
}

function faqHTML(itens) {
  return itens.map(function (f, i) {
    return `<details class="faq-item"${i === 0 ? " open" : ""}><summary class="faq-q">${esc(f.q)}</summary><p class="faq-a">${esc(f.a)}</p></details>`;
  }).join("\n");
}
function ldFaq(itens) {
  return { "@context": "https://schema.org", "@type": "FAQPage", mainEntity: itens.map(function (f) { return { "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } }; }) };
}
function ldLista(nome, url, ativos, rotulo) {
  return {
    "@context": "https://schema.org", "@type": "ItemList", name: nome, url: BASE + url, numberOfItems: ativos.length,
    itemListElement: ativos.slice(0, 10).map(function (im, i) { return { "@type": "ListItem", position: i + 1, url: BASE + "/imovel/" + im.id + ".html", name: tipoDe(im) + " em " + rotulo + " — " + brl(im.preco) }; }),
  };
}

// FAQ com dados do proprio estoque (resposta direta para buscadores e IAs)
function faqMunicipio(reg) {
  const m = reg.m, st = estatisticas(reg.ativos), nome = m.nome + "/" + m.uf;
  const itens = [];
  if (st.n) {
    itens.push({ q: "Quantos imóveis da Caixa estão à venda em " + nome + "?", a: "Na atualização mais recente desta página havia " + st.n + (st.n === 1 ? " imóvel" : " imóveis") + " da Caixa à venda em " + m.nome + ": " + listaTexto(st.tipos) + "." });
    const barato = reg.ativos.filter(function (i) { return num(i.preco) > 0; }).sort(function (a, b) { return num(a.preco) - num(b.preco) || cmpTexto(a.id, b.id); })[0];
    if (barato) itens.push({ q: "Qual é o imóvel da Caixa mais barato em " + nome + "?", a: "O menor preço da lista é " + brl(barato.preco) + ", " + (tipoDe(barato).toLowerCase()) + (barato.bairro ? " no bairro " + cap(barato.bairro) : "") + " (código " + barato.id + "). Preço e condições podem mudar: confirme no edital e na ficha da Caixa." });
    const bairros = contar(reg.ativos.filter(function (i) { return i.bairro; }), function (i) { return cap(i.bairro); });
    if (bairros.length > 1) itens.push({ q: "Em quais bairros de " + m.nome + " há imóveis da Caixa?", a: "Os bairros com mais imóveis na lista atual são " + bairros.slice(0, 6).map(function (b) { return b[0] + " (" + b[1] + ")"; }).join(", ") + "." });
    if (st.financiamento_informado) itens.push({ q: "Dá para financiar imóvel da Caixa em " + nome + "?", a: "Segundo a ficha da Caixa, " + st.financiaveis + " dos " + st.n + " imóveis listados aceitam financiamento. A regra vale imóvel a imóvel e está no edital." });
  } else {
    itens.push({ q: "Tem imóvel da Caixa à venda em " + nome + " agora?", a: "Não na atualização mais recente desta página. A base registra " + reg.encerrados.length + " imóveis da Caixa em " + m.nome + " que já foram vendidos ou retirados da lista. A lista da Caixa muda várias vezes por semana." });
  }
  itens.push({ q: "Quem é o corretor desta página?", a: "Reginaldo Rosso, corretor de imóveis credenciado pela Caixa (" + (identidade.daUF(m.uf).registro || "registro em atualização") + "). Ele não é leiloeiro: os leilões são conduzidos por leiloeiros oficiais matriculados na Junta Comercial." });
  return itens;
}

// Secao extra das paginas de cidade (hubs e paginas A geradas por gerarHubCidade)
function extrasMunicipio(prep, reg) {
  const m = reg.m, st = estatisticas(reg.ativos);
  const chips = chipsLocalidades(reg);
  const html = `<h2>Retrato dos imóveis da Caixa em ${esc(m.nome)}</h2>
${st.n ? tabelaResumo(st) : ""}
${chips ? `<h2>Bairros e localidades de ${esc(m.nome)} com imóveis da Caixa</h2>${chips}` : ""}
<h2>Sobre o território de ${esc(m.nome)}</h2>
${blocoTerritorio(m)}
${blocoCidadesProximas(prep, m, "Cidades perto de " + m.nome + " com imóveis da Caixa")}`;
  return {
    disponiveis: reg.ativos,
    secaoTerritorial: html,
    faq: faqMunicipio(reg),
    estado: { nome: NOME_UF[m.uf], url: "/leilao-caixa/" + m.uf.toLowerCase() + ".html" },
    ldPlace: ldPlaceMunicipio(m, reg.url),
  };
}

// Extras de um hub ja existente (mesmo objeto passado em opcoes.hubs)
function extrasDoHub(prep, hub) {
  for (const reg of prep.muns.values()) if (reg.hub === hub) return extrasMunicipio(prep, reg);
  return null;
}

function ldPlaceMunicipio(m, url) {
  const o = { "@context": "https://schema.org", "@type": "City", name: m.nome, url: BASE + url, containedInPlace: { "@type": "State", name: NOME_UF[m.uf] }, identifier: "IBGE " + m.codigo_ibge };
  if (m.lat != null) o.geo = { "@type": "GeoCoordinates", latitude: m.lat, longitude: m.lon };
  return o;
}

// ------------------------------------------------------------------
// 3. Templates
// ------------------------------------------------------------------
function paginaMunicipioB(prep, reg) {
  const m = reg.m, uf = m.uf, nomeUF = m.nome + "/" + uf;
  const enc = reg.encerrados;
  const tipos = contar(enc, tipoDe);
  const titulo = "Imóveis da Caixa em " + nomeUF + ": histórico e avisos | Reginaldo Rosso";
  const desc = "Sem imóvel da Caixa à venda em " + nomeUF + " agora. " + enc.length + " imóveis da Caixa já passaram pela lista na cidade (" + listaTexto(tipos, 3) + "). Veja cidades próximas com imóveis.";
  const crumbs = [{ nome: "Início", url: "/" }, { nome: "Imóveis Caixa", url: "/imoveis.html" }, { nome: NOME_UF[uf], url: "/leilao-caixa/" + uf.toLowerCase() + ".html" }, { nome: m.nome, url: null }];
  const faq = faqMunicipio(reg);
  const wa = "Olá Reginaldo! Quero ser avisado quando surgir imóvel da Caixa em " + m.nome + "/" + uf + ".";
  return H.cabeca({ titulo: titulo, descricao: desc, canonical: BASE + reg.url, robots: "index,follow", uf: uf, pageType: "municipio_b", cidade: m.nome,
    lds: [H.ldMigalhas(crumbs.slice(0, 3).concat([{ nome: m.nome, url: reg.url }])), ldPlaceMunicipio(m, reg.url), ldFaq(faq)] }) +
`${H.migalhas(crumbs)}
<section class="hub-hero"><h1>Imóveis da Caixa em ${esc(m.nome)}</h1>
<p>Sem imóvel à venda agora. Histórico da cidade, cidades próximas com imóveis e aviso por WhatsApp.</p>
<div class="hub-stats"><span class="hub-stat">0 imóveis à venda agora</span><span class="hub-stat">${enc.length} já listados pela Caixa</span></div></section>
<main class="hub-section">
<p class="resposta">Não há imóvel da Caixa à venda em ${esc(m.nome)} na atualização mais recente desta página. A base desta página registra ${enc.length} imóveis da Caixa na cidade que já foram vendidos ou retirados da lista: ${esc(listaTexto(tipos, 4))}. A lista da Caixa muda várias vezes por semana, então vale pedir aviso.</p>
<div class="hub-cta-box"><p>Quer ser avisado quando aparecer imóvel da Caixa em ${esc(m.nome)}?</p>${H.botaoWhats(uf, wa, "Quero ser avisado")}</div>
${blocoCidadesProximas(prep, m, "Cidades perto de " + m.nome + " com imóveis da Caixa agora")}
<h2>Imóveis da Caixa que já passaram por ${esc(m.nome)}</h2>
${listaEncerrados(enc, prep.cfg.encerrados_listados, function (im) { return im.bairro ? cap(im.bairro) : ""; })}
${chipsLocalidades(reg) ? `<h2>Bairros de ${esc(m.nome)} com histórico</h2>${chipsLocalidades(reg)}` : ""}
<h2>Sobre o território de ${esc(m.nome)}</h2>
${blocoTerritorio(m)}
<h2>Perguntas frequentes</h2>
${faqHTML(faq)}
<p class="back"><a href="/leilao-caixa/${uf.toLowerCase()}.html">&larr; Imóveis da Caixa ${PREP_UF[uf]} ${esc(NOME_UF[uf])}</a></p>
</main>
${H.rodape(uf)}
${H.flutuante(uf, wa)}
</body>
</html>
`;
}

function paginaLocalidade(prep, reg, rl, opcoes) {
  const m = reg.m, l = rl.l, uf = m.uf;
  const fotoDe = (opcoes && opcoes.fotoDe) || fotoPadrao;
  const rotuloLocal = l.nome + ", " + m.nome + "/" + uf;
  const st = estatisticas(rl.ativos);
  const encerrada = rl.estado === "C"; // ja publicada antes; hoje sem conteudo
  const titulo = st.n
    ? "Imóveis da Caixa em " + l.nome + ", " + m.nome + "/" + uf + ": " + st.n + (st.n === 1 ? " à venda" : " à venda") + " | Reginaldo Rosso"
    : l.nome + ", " + m.nome + "/" + uf + ": imóveis da Caixa e histórico | Reginaldo Rosso";
  const desc = st.n
    ? st.n + (st.n === 1 ? " imóvel" : " imóveis") + " da Caixa à venda em " + l.nome + " (" + m.nome + "/" + uf + "): " + listaTexto(st.tipos, 3) + (st.preco_min > 0 ? ", de " + brl(st.preco_min) + " a " + brl(st.preco_max) : "") + ". Assessoria de corretor credenciado."
    : "Sem imóvel da Caixa à venda em " + l.nome + " (" + m.nome + "/" + uf + ") agora. " + rl.encerrados.length + " imóveis da Caixa já passaram pelo bairro. Veja os disponíveis na cidade.";
  const crumbs = [{ nome: "Início", url: "/" }, { nome: NOME_UF[uf], url: "/leilao-caixa/" + uf.toLowerCase() + ".html" }, { nome: m.nome, url: reg.url }, { nome: l.nome, url: null }];
  const wa = "Olá Reginaldo! Quero ver imóveis da Caixa em " + l.nome + ", " + m.nome + "/" + uf + ".";

  const faq = [];
  if (st.n) {
    faq.push({ q: "Quantos imóveis da Caixa estão à venda em " + l.nome + ", " + m.nome + "?", a: "Na atualização mais recente desta página havia " + st.n + (st.n === 1 ? " imóvel" : " imóveis") + ": " + listaTexto(st.tipos) + (st.preco_min > 0 ? ", com preços de " + brl(st.preco_min) + " a " + brl(st.preco_max) : "") + "." });
    if (st.com_desconto) faq.push({ q: "Os imóveis da Caixa em " + l.nome + " estão abaixo da avaliação?", a: st.com_desconto + " dos " + st.n + " imóveis estão abaixo do valor de avaliação da Caixa, com desconto de até " + Math.round(st.desconto_max) + "%. O desconto vem da ficha oficial de cada imóvel." });
  } else {
    faq.push({ q: "Tem imóvel da Caixa à venda em " + l.nome + ", " + m.nome + " agora?", a: "Não na atualização mais recente desta página. " + rl.encerrados.length + " imóveis da Caixa em " + l.nome + " já foram vendidos ou retirados da lista. " + (reg.ativos.length ? "Em " + m.nome + " há " + reg.ativos.length + " à venda." : "") });
  }
  faq.push({ q: "O que é " + l.nome + " em " + m.nome + "?", a: l.nome + " aparece na base territorial como: " + rotuloCategoria(l).toLowerCase() + ". Fonte principal: " + ((l.fonte_principal && l.fonte_principal.nome) || "base territorial") + "; nível de confiança " + (ROTULO_CONFIANCA[l.confianca] || l.confianca) + "." });

  // outras localidades com pagina na mesma cidade, mais proximas primeiro
  const vizinhas = Array.from(reg.locs.values()).filter(function (x) { return x !== rl && (x.estado === "A" || x.estado === "B"); })
    .map(function (x) { return { rl: x, km: haversineKm(l, x.l) }; })
    .sort(function (a, b) { return (a.km == null ? 1e9 : a.km) - (b.km == null ? 1e9 : b.km) || cmpTexto(a.rl.l.nome, b.rl.l.nome); })
    .slice(0, prep.cfg.bairros_proximos);

  const sobre = [];
  sobre.push(`<div class="fato"><b>${esc(rotuloCategoria(l))}</b>classificação na base territorial</div>`);
  if (l.populacao_2022) sobre.push(`<div class="fato"><b>${Number(l.populacao_2022).toLocaleString("pt-BR")}</b>moradores no Censo 2022 (IBGE)</div>`);
  const apelidos = [];
  for (const a of (l.nomes_alternativos || [])) {
    if (normalizar(a) === normalizar(l.nome) || apelidos.some(function (x) { return normalizar(x) === normalizar(a); })) continue;
    apelidos.push(a);
  }
  if (apelidos.length) sobre.push(`<div class="fato"><b>Também chamado</b>${esc(apelidos.slice(0, 4).map(function (a) { return a === a.toUpperCase() ? cap(a) : a; }).join(", "))}</div>`);
  if (l.ceps && l.ceps.length) sobre.push(`<div class="fato"><b>CEP${l.ceps.length > 1 ? "s" : ""}</b>${esc(l.ceps.slice(0, 5).join(", "))}</div>`);
  const fonte = l.fonte_principal ? (l.fonte_principal.url ? `<a href="${esc(l.fonte_principal.url)}" rel="nofollow noopener" target="_blank">${esc(l.fonte_principal.nome)}</a>` : esc(l.fonte_principal.nome)) : "base territorial";

  const ldPlace = { "@context": "https://schema.org", "@type": "Place", name: l.nome, address: { "@type": "PostalAddress", addressLocality: m.nome, addressRegion: uf, addressCountry: "BR" }, containedInPlace: { "@type": "City", name: m.nome, url: BASE + reg.url } };
  if (l.lat != null) ldPlace.geo = { "@type": "GeoCoordinates", latitude: l.lat, longitude: l.lon };
  const lds = [H.ldMigalhas(crumbs.slice(0, 3).concat([{ nome: l.nome, url: rl.url }])), ldPlace, ldFaq(faq)];
  if (st.n) lds.push(ldLista("Imóveis da Caixa em " + rotuloLocal, rl.url, rl.ativos, rotuloLocal));

  const max = prep.cfg.cards_por_pagina;
  return H.cabeca({ titulo: titulo, descricao: desc, canonical: BASE + rl.url, robots: encerrada ? "noindex,follow" : "index,follow", uf: uf, pageType: "localidade_" + rl.estado.toLowerCase(), cidade: m.nome, lds: lds }) +
`${H.migalhas(crumbs)}
<section class="hub-hero"><h1>Imóveis da Caixa em ${esc(l.nome)}, ${esc(m.nome)}</h1>
<p>${st.n ? "Leilão e venda direta da Caixa no bairro, com assessoria de corretor credenciado" : "Sem imóvel à venda agora. Histórico do bairro e imóveis disponíveis na cidade"}</p>
<div class="hub-stats"><span class="hub-stat">${st.n} ${st.n === 1 ? "imóvel" : "imóveis"} à venda</span>${st.desconto_max > 0 ? `<span class="hub-stat">Até ${Math.round(st.desconto_max)}% abaixo da avaliação</span>` : ""}<span class="hub-stat">${esc(m.nome)}/${uf}</span></div></section>
<main class="hub-section">
<p class="resposta">${st.n
    ? `${st.n} ${st.n === 1 ? "imóvel" : "imóveis"} da Caixa à venda em ${esc(l.nome)} (${esc(m.nome)}/${uf}) na atualização mais recente desta página: ${esc(listaTexto(st.tipos))}${st.preco_min > 0 ? `, de ${brl(st.preco_min)} a ${brl(st.preco_max)}` : ""}. A lista acompanha a publicação oficial da Caixa.`
    : `Não há imóvel da Caixa à venda em ${esc(l.nome)} na atualização mais recente desta página. ${rl.encerrados.length} imóveis da Caixa no bairro já foram vendidos ou retirados da lista.${reg.ativos.length ? ` Em ${esc(m.nome)} há ${reg.ativos.length} à venda agora.` : ""}`}</p>
${st.n ? `<h2>Imóveis à venda em ${esc(l.nome)}</h2>
<div class="cards-grid">${rl.ativos.slice(0, max).map(function (im) { return H.card(Object.assign({}, im, { _tipo: tipoDe(im) }), fotoDe, rotuloLocal); }).join("\n")}</div>
${rl.ativos.length > max ? `<p><a href="${reg.url}">Ver todos os ${rl.ativos.length} imóveis na página de ${esc(m.nome)}</a></p>` : ""}
${tabelaResumo(st)}` : `<p><a class="btn ghost" href="${reg.url}" style="display:inline-flex">Ver imóveis da Caixa em ${esc(m.nome)}</a></p>`}
<div class="hub-cta-box"><p>Reginaldo Rosso confere edital, matrícula e ocupação antes do seu lance, sem custo para o comprador.</p>${H.botaoWhats(uf, wa, st.n ? "Analisar um imóvel em " + l.nome : "Quero ser avisado em " + l.nome)}</div>
${rl.encerrados.length ? `<h2>Imóveis da Caixa que já passaram por ${esc(l.nome)}</h2>${listaEncerrados(rl.encerrados, prep.cfg.encerrados_listados, function () { return ""; })}` : ""}
<h2>Sobre ${esc(l.nome)}</h2>
<div class="fatos">${sobre.join("")}</div>
<p class="fonte">Fonte principal: ${fonte}. Nível de confiança do registro: ${esc(ROTULO_CONFIANCA[l.confianca] || l.confianca)}. Nomes de bairro sem lei municipal localizada são denominações populares, não limites oficiais.</p>
${vizinhas.length ? `<h2>Outros bairros de ${esc(m.nome)} com imóveis da Caixa</h2><div class="chips">${vizinhas.map(function (v) { return `<a class="chip" href="${v.rl.url}">${esc(v.rl.l.nome)}${v.rl.ativos.length ? " (" + v.rl.ativos.length + ")" : ""}</a>`; }).join("")}</div>` : ""}
<h2>Perguntas frequentes</h2>
${faqHTML(faq)}
<p class="back"><a href="${reg.url}">&larr; Imóveis da Caixa em ${esc(m.nome)}</a></p>
</main>
${H.rodape(uf)}
${H.flutuante(uf, wa)}
</body>
</html>
`;
}

function paginaEstado(prep, uf) {
  const regs = Array.from(prep.muns.values()).filter(function (r) { return r.m.uf === uf; });
  const comA = regs.filter(function (r) { return r.estado === "A"; }).sort(function (a, b) { return b.ativos.length - a.ativos.length || cmpTexto(a.m.nome, b.m.nome); });
  const comB = regs.filter(function (r) { return r.estado !== "A" && r.temPagina; }).sort(function (a, b) { return cmpTexto(a.m.nome, b.m.nome); });
  const total = comA.reduce(function (s, r) { return s + r.ativos.length; }, 0);
  const nLoc = regs.reduce(function (s, r) { return s + ((r.m.contagem && r.m.contagem.total) || 0); }, 0);
  const url = "/leilao-caixa/" + uf.toLowerCase() + ".html";
  const nome = NOME_UF[uf];
  const titulo = "Imóveis da Caixa " + PREP_UF[uf] + " " + nome + " por cidade e bairro | Reginaldo Rosso";
  const desc = total + " imóveis da Caixa à venda em " + comA.length + " cidades " + (uf === "RS" ? "do Rio Grande do Sul" : "de Santa Catarina") + ", com página por cidade e bairro. Leilão e venda direta com corretor credenciado.";
  const crumbs = [{ nome: "Início", url: "/" }, { nome: "Imóveis Caixa", url: "/imoveis.html" }, { nome: nome, url: null }];
  const porRegiao = new Map();
  for (const r of comA) { const k = r.m.regiao_imediata || "Sem região"; if (!porRegiao.has(k)) porRegiao.set(k, []); porRegiao.get(k).push(r); }
  const regioes = Array.from(porRegiao.entries()).sort(function (a, b) { return b[1].reduce(function (s, r) { return s + r.ativos.length; }, 0) - a[1].reduce(function (s, r) { return s + r.ativos.length; }, 0) || cmpTexto(a[0], b[0]); });
  const top = comA.slice(0, 5).map(function (r) { return r.m.nome + " (" + r.ativos.length + ")"; }).join(", ");
  const faq = [
    { q: "Quantos imóveis da Caixa estão à venda " + PREP_UF[uf] + " " + nome + "?", a: "Na atualização mais recente desta página havia " + total + " imóveis da Caixa à venda em " + comA.length + " cidades. As cidades com mais imóveis: " + top + "." },
    { q: "Como achar imóvel da Caixa no meu bairro?", a: "Use a busca desta página ou abra a página da cidade: ela lista os bairros com imóveis à venda e com histórico. Cada bairro com imóvel tem página própria." },
    { q: "Quem é o corretor responsável?", a: "Reginaldo Rosso, corretor de imóveis credenciado pela Caixa (" + (identidade.daUF(uf).registro || "registro em atualização") + "). Ele não é leiloeiro oficial." },
  ];
  const ldItem = { "@context": "https://schema.org", "@type": "ItemList", name: "Cidades " + (uf === "RS" ? "do RS" : "de SC") + " com imóveis da Caixa", numberOfItems: comA.length, itemListElement: comA.slice(0, 50).map(function (r, i) { return { "@type": "ListItem", position: i + 1, url: BASE + r.url, name: r.m.nome }; }) };
  return H.cabeca({ titulo: titulo, descricao: desc, canonical: BASE + url, uf: uf, pageType: "estado", cidade: "", lds: [H.ldMigalhas(crumbs.slice(0, 2).concat([{ nome: nome, url: url }])), ldItem, ldFaq(faq)] }) +
`${H.migalhas(crumbs)}
<section class="hub-hero"><h1>Imóveis da Caixa ${PREP_UF[uf]} ${esc(nome)} por cidade e bairro</h1>
<p>Leilão e venda direta da Caixa em ${comA.length} cidades, com assessoria de corretor credenciado</p>
<div class="hub-stats"><span class="hub-stat">${total} imóveis à venda</span><span class="hub-stat">${comA.length} cidades com imóveis</span><span class="hub-stat">${regs.length} municípios na base</span></div></section>
<main class="hub-section">
<p class="resposta">${total} imóveis da Caixa à venda em ${comA.length} cidades ${uf === "RS" ? "do Rio Grande do Sul" : "de Santa Catarina"} na atualização mais recente desta página. As cidades com mais imóveis são ${esc(top)}.</p>
<h2>Buscar cidade ou bairro</h2>
<form class="busca-terr" id="busca-terr" role="search" onsubmit="return false"><input id="busca-terr-q" type="search" placeholder="Digite a cidade ou o bairro" aria-label="Cidade ou bairro" autocomplete="off"><button type="submit">Buscar</button></form>
<div id="busca-terr-res" class="chips" aria-live="polite"></div>
<h2>Cidades com imóveis da Caixa à venda</h2>
<table class="tabela"><thead><tr><th>Cidade</th><th class="n">Imóveis</th><th class="n">Menor preço</th><th class="n">Maior desconto</th></tr></thead><tbody>
${comA.map(function (r) { const st = estatisticas(r.ativos); return `<tr><td><a href="${r.url}">${esc(r.m.nome)}</a></td><td class="n">${st.n}</td><td class="n">${st.preco_min > 0 ? brl(st.preco_min) : "—"}</td><td class="n">${st.desconto_max > 0 ? Math.round(st.desconto_max) + "%" : "—"}</td></tr>`; }).join("\n")}
</tbody></table>
<h2>Por região</h2>
${regioes.map(function (e) { return `<p style="margin:.3rem 0"><b>${esc(e[0])}</b></p><div class="chips">${e[1].map(function (r) { return `<a class="chip" href="${r.url}">${esc(r.m.nome)} (${r.ativos.length})</a>`; }).join("")}</div>`; }).join("\n")}
${comB.length ? `<h2>Cidades sem imóvel agora, com histórico</h2><div class="chips">${comB.map(function (r) { return `<a class="chip" href="${r.url}">${esc(r.m.nome)}</a>`; }).join("")}</div>` : ""}
<h2>Como esta página é montada</h2>
<p class="aviso">A lista de imóveis vem da publicação oficial da Caixa e é atualizada várias vezes por dia. A base territorial tem os ${regs.length} municípios ${uf === "RS" ? "do RS" : "de SC"} (IBGE) e ${nLoc.toLocaleString("pt-BR")} bairros, distritos e localidades, cada um com fonte e nível de confiança. Só ganham página as cidades e bairros com imóvel da Caixa à venda ou com histórico real de imóveis.</p>
<h2>Perguntas frequentes</h2>
${faqHTML(faq)}
</main>
${H.rodape(uf)}
${H.flutuante(uf, "Olá Reginaldo! Quero ver imóveis da Caixa " + PREP_UF[uf] + " " + nome + ".")}
<script>
(function(){var uf=${JSON.stringify(uf.toLowerCase())},dados=null,q=document.getElementById('busca-terr-q'),res=document.getElementById('busca-terr-res');
function norm(s){return String(s||'').normalize('NFD').replace(/[\\u0300-\\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();}
function carregar(cb){if(dados)return cb();fetch('/territorial/dados/indice-'+uf+'.json').then(function(r){return r.json();}).then(function(j){dados=j;cb();}).catch(function(){res.textContent='Busca indisponível agora.';});}
function mostrar(){var t=norm(q.value);res.innerHTML='';if(t.length<2)return;var out=[];
dados.municipios.forEach(function(m){if(norm(m.n).indexOf(t)>=0)out.push({nome:m.n,url:m.u,extra:m.a?(m.a+' à venda'):''});
(m.l||[]).forEach(function(l){if(norm(l.n).indexOf(t)>=0)out.push({nome:l.n+', '+m.n,url:l.u,extra:l.a?(l.a+' à venda'):''});});});
out.slice(0,30).forEach(function(o){var a=document.createElement('a');a.className='chip';a.href=o.url;a.textContent=o.nome+(o.extra?' ('+o.extra+')':'');res.appendChild(a);});
if(!out.length)res.textContent='Nenhuma cidade ou bairro com página e com esse nome. Confira a grafia ou veja a lista de cidades abaixo.';}
q.addEventListener('input',function(){carregar(mostrar);});document.getElementById('busca-terr').addEventListener('submit',function(){carregar(mostrar);});})();
</script>
</body>
</html>
`;
}

// 404.html: atende cidades e bairros sem pagina (estado C) com os dados da base
// e manda o resto para /imoveis.html, como o 404 antigo.
function pagina404() {
  const ids = {};
  for (const uf of identidade.UFS) { const i = identidade.daUF(uf); ids[uf] = { rodape: identidade.rodapeHTML(uf), whatsapp: i.whatsapp }; }
  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="robots" content="noindex,follow">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Página não encontrada | Reginaldo Rosso</title>
<link rel="stylesheet" href="/imovel.css">
<style>.wrap{max-width:860px;margin:0 auto;padding:1.5rem 1rem}.chips{display:flex;flex-wrap:wrap;gap:.4rem}.chip{border:1px solid var(--line);border-radius:50px;padding:.25rem .7rem;font-size:.85rem;text-decoration:none;color:var(--navy)}.fonte{font-size:.8rem;color:var(--muted)}h1{font-family:var(--serif);color:var(--navy)}</style>
</head>
<body>
<main class="wrap" id="t404"><p>Procurando a página&hellip;</p><noscript><p><a href="/imoveis.html">Ver todos os imóveis da Caixa no RS e em SC</a></p></noscript></main>
<footer class="wrap fonte" id="t404-rodape"></footer>
<script>
(function(){
var IDS=${JSON.stringify(ids).replace(/</g, "\\u003c")};
var m=location.pathname.match(/^\\/leilao-caixa\\/(rs|sc)\\/([a-z0-9-]+)(?:\\/([a-z0-9-]+))?(?:\\.html)?\\/?$/);
if(!m){location.replace('/imoveis.html');return;}
var uf=m[1],UF=uf.toUpperCase(),ms=m[2],ls=m[3]||null,el=document.getElementById('t404');
function esc(s){return String(s==null?'':s).replace(/[&<>"]/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c];});}
function km(a,b){if(a.y==null||b.y==null)return 1e9;var r=Math.PI/180,dl=(b.y-a.y)*r,dn=(b.x-a.x)*r,s=Math.sin(dl/2)*Math.sin(dl/2)+Math.cos(a.y*r)*Math.cos(b.y*r)*Math.sin(dn/2)*Math.sin(dn/2);return 12742*Math.asin(Math.sqrt(s));}
document.getElementById('t404-rodape').innerHTML=IDS[UF].rodape;
fetch('/territorial/dados/indice-'+uf+'.json').then(function(r){return r.json();}).then(function(ix){
var mu=null;ix.municipios.forEach(function(x){if(x.p===ms)mu=x;});
if(!mu){location.replace('/leilao-caixa/'+uf+'.html');return;}
var prox=ix.municipios.filter(function(x){return x.a>0&&x!==mu;}).sort(function(a,b){return km(mu,a)-km(mu,b);}).slice(0,6);
var linkMun=mu.g?'<a href="'+mu.u+'">'+esc(mu.n)+'/'+UF+'</a>':esc(mu.n)+'/'+UF;
var wa='https://wa.me/'+IDS[UF].whatsapp+'?text='+encodeURIComponent('Olá Reginaldo! Quero ser avisado quando surgir imóvel da Caixa em '+mu.n+'/'+UF+'.');
function render(loc){
var nome=loc?(loc.nome+', '+mu.n):mu.n;
document.title=nome+'/'+UF+': sem imóveis da Caixa agora | Reginaldo Rosso';
var h='<p class="fonte"><a href="/">Início</a> &rsaquo; <a href="/leilao-caixa/'+uf+'.html">'+(UF==='RS'?'Rio Grande do Sul':'Santa Catarina')+'</a> &rsaquo; '+linkMun+(loc?' &rsaquo; '+esc(loc.nome):'')+'</p>';
h+='<h1>Imóveis da Caixa em '+esc(nome)+'</h1>';
h+='<p>Ainda não há imóvel da Caixa registrado aqui. A lista da Caixa muda várias vezes por semana.</p>';
if(loc&&loc.cat)h+='<p class="fonte">Na base territorial: '+esc(loc.cat)+'. Fonte: '+esc(loc.fonte||'base territorial')+'. Confiança: '+esc(loc.conf||'')+'.</p>';
if(mu.pop)h+='<p class="fonte">'+esc(mu.n)+' tem '+Number(mu.pop).toLocaleString('pt-BR')+' habitantes (IBGE, Censo 2022).</p>';
h+='<p><a class="btn wa" href="'+wa+'" target="_blank" rel="noopener">Quero ser avisado</a></p>';
if(prox.length){h+='<h2>Cidades próximas com imóveis da Caixa</h2><div class="chips">';prox.forEach(function(p){h+='<a class="chip" href="'+p.u+'">'+esc(p.n)+' ('+p.a+')</a>';});h+='</div>';}
h+='<p><a href="/leilao-caixa/'+uf+'.html">Ver todas as cidades '+(UF==='RS'?'do RS':'de SC')+'</a></p>';
el.innerHTML=h;}
if(!ls){render(null);return;}
fetch('/territorial/dados/localidades/'+uf+'/'+mu.s+'.json').then(function(r){return r.json();}).then(function(d){
var l=null;(d.localidades||[]).forEach(function(x){if(x.slug===ls)l=x;});
if(!l){location.replace(mu.g?mu.u:'/leilao-caixa/'+uf+'.html');return;}
render({nome:l.nome,cat:(l.categoria||'').replace(/_/g,' ')+(l.subcategoria?' ('+String(l.subcategoria).replace(/_/g,' ')+')':''),fonte:l.fonte_principal&&l.fonte_principal.nome,conf:l.confianca});
}).catch(function(){render(null);});
}).catch(function(){location.replace('/imoveis.html');});
})();
</script>
</body>
</html>
`;
}

// ------------------------------------------------------------------
// 4. Indices, sitemaps, cobertura
// ------------------------------------------------------------------
function indiceUF(prep, uf) {
  const out = [];
  const regs = Array.from(prep.muns.values()).filter(function (r) { return r.m.uf === uf; }).sort(function (a, b) { return cmpTexto(a.m.nome, b.m.nome); });
  for (const r of regs) {
    const o = { n: r.m.nome, s: r.m.slug, p: r.pslug, c: r.m.codigo_ibge, e: r.estado, g: r.temPagina ? 1 : 0, u: r.url, a: r.ativos.length };
    if (r.m.populacao_2022) o.pop = r.m.populacao_2022;
    if (r.m.lat != null) { o.y = r.m.lat; o.x = r.m.lon; }
    const ls = Array.from(r.locs.values()).filter(function (x) { return x.estado === "A" || x.estado === "B"; }).sort(function (a, b) { return cmpTexto(a.l.nome, b.l.nome); });
    if (ls.length) o.l = ls.map(function (x) { return { n: x.l.nome, u: x.url, a: x.ativos.length }; });
    out.push(o);
  }
  return { uf: uf, municipios: out };
}

function xmlSitemap(urls) {
  return '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    urls.map(function (u) { return " <url><loc>" + BASE + u + "</loc></url>\n"; }).join("") + "</urlset>\n";
}

function cobertura(prep, paginas) {
  const porUF = {};
  for (const uf of identidade.UFS) {
    const regs = Array.from(prep.muns.values()).filter(function (r) { return r.m.uf === uf; });
    const c = { municipios_na_base: regs.length, localidades_na_base: 0, por_categoria: {}, por_confianca: { alta: 0, media: 0, baixa: 0 },
      municipios_com_bairros_oficiais: 0, municipios_so_com_bairros_nao_oficiais: 0, municipios_sem_bairros: 0,
      municipios_A: 0, municipios_B: 0, municipios_C: 0, municipios_com_pagina: 0, localidades_A: 0, localidades_B: 0,
      localidades_com_imovel_associado: 0, imoveis_ativos: 0 };
    for (const r of regs) {
      const k = r.m.contagem || {};
      c.localidades_na_base += k.total || 0;
      for (const cat of ["bairro_oficial", "bairro_popular", "distrito", "localidade_rural", "loteamento_condominio", "praia_balneario"]) c.por_categoria[cat] = (c.por_categoria[cat] || 0) + (k[cat] || 0);
      c.por_confianca.alta += k.confianca_alta || 0; c.por_confianca.media += k.confianca_media || 0; c.por_confianca.baixa += k.confianca_baixa || 0;
      if (r.m.status_cobertura === "bairros_oficiais") c.municipios_com_bairros_oficiais++;
      else if (r.m.status_cobertura === "bairros_nao_oficiais") c.municipios_so_com_bairros_nao_oficiais++;
      else c.municipios_sem_bairros++;
      c["municipios_" + r.estado]++;
      if (r.temPagina) c.municipios_com_pagina++;
      c.imoveis_ativos += r.ativos.length;
      for (const rl of r.locs.values()) {
        c.localidades_com_imovel_associado++;
        if (rl.estado === "A") c.localidades_A++;
        if (rl.estado === "B") c.localidades_B++;
      }
    }
    porUF[uf] = c;
  }
  const t = prep.totais;
  return {
    regras: prep.cfg,
    por_uf: porUF,
    associacao: {
      imoveis_lidos: t.imoveis, imoveis_ativos: t.ativos,
      ativos_com_municipio: t.ativos_com_municipio, ativos_com_localidade: t.ativos_com_localidade,
      pct_ativos_com_municipio: t.ativos ? Math.round(1000 * t.ativos_com_municipio / t.ativos) / 10 : 0,
      pct_ativos_com_localidade: t.ativos ? Math.round(1000 * t.ativos_com_localidade / t.ativos) / 10 : 0,
      metodos: Object.keys(t.metodos).sort().reduce(function (o, k) { o[k] = t.metodos[k]; return o; }, {}),
      cidades_da_caixa_sem_municipio: prep.semMunicipio,
      bairros_da_caixa_sem_localidade: prep.pendencias.length,
    },
    paginas: {
      estado: paginas.filter(function (p) { return p.tipo === "estado"; }).length,
      municipio_hub: paginas.filter(function (p) { return p.tipo === "municipio" && p.hub; }).length,
      municipio_novas: paginas.filter(function (p) { return p.tipo === "municipio" && !p.hub; }).length,
      localidade: paginas.filter(function (p) { return p.tipo === "localidade"; }).length,
      indexaveis: paginas.filter(function (p) { return p.indexavel; }).length,
      noindex_mantidas: paginas.filter(function (p) { return !p.indexavel; }).length,
    },
  };
}

// ------------------------------------------------------------------
// 5. Gravacao
// ------------------------------------------------------------------
function escreverSeMudou(arq, conteudo) {
  fs.mkdirSync(path.dirname(arq), { recursive: true });
  if (fs.existsSync(arq) && fs.readFileSync(arq, "utf8") === conteudo) return false;
  fs.writeFileSync(arq, conteudo);
  return true;
}

// gerarHub: funcao de gerar-imoveis.js (gerarHubCidade) para as paginas A sem hub,
// com o mesmo visual das paginas de cidade ja indexadas.
function gerarTerritorial(prep, opcoes) {
  const raiz = prep.raiz;
  const o = opcoes || {};
  const manifestoArq = path.join(raiz, "territorial", "dados", "paginas.json");
  let anteriores = [];
  try { anteriores = JSON.parse(fs.readFileSync(manifestoArq, "utf8")).paginas.map(function (p) { return p.url; }); } catch (e) { anteriores = []; }
  const jaPublicadas = new Set(anteriores);
  const paginas = [];
  let gravadas = 0;
  const grava = function (url, html) { if (escreverSeMudou(path.join(raiz, url.replace(/^\//, "")), html)) gravadas++; };

  for (const uf of identidade.UFS) {
    const url = "/leilao-caixa/" + uf.toLowerCase() + ".html";
    grava(url, paginaEstado(prep, uf));
    paginas.push({ url: url, tipo: "estado", uf: uf, estado: "A", indexavel: true, hub: false });
  }

  const regs = Array.from(prep.muns.values()).sort(function (a, b) { return cmpTexto(a.m.uf + a.m.slug, b.m.uf + b.m.slug); });
  for (const reg of regs) {
    if (reg.hub) {
      // o hub e escrito por gerar-imoveis.js; aqui so entra no manifesto
      paginas.push({ url: reg.url, tipo: "municipio", uf: reg.m.uf, estado: reg.estado, indexavel: true, hub: true });
    } else if (reg.estado === "A" && o.gerarHub) {
      const hub = { slug: reg.pslug, cidade: String(reg.m.nome).toUpperCase(), uf: reg.m.uf, nome: reg.m.nome };
      grava(reg.url, o.gerarHub(hub, o.imoveis || [], o.hubs || [], extrasMunicipio(prep, reg)));
      paginas.push({ url: reg.url, tipo: "municipio", uf: reg.m.uf, estado: "A", indexavel: true, hub: false });
    } else if (reg.estado === "B" || (reg.estado === "A" && !o.gerarHub)) {
      grava(reg.url, paginaMunicipioB(prep, reg));
      paginas.push({ url: reg.url, tipo: "municipio", uf: reg.m.uf, estado: reg.estado, indexavel: true, hub: false });
    } else if (jaPublicadas.has(reg.url)) {
      grava(reg.url, paginaMunicipioB(prep, reg).replace('<meta name="robots" content="index,follow">', '<meta name="robots" content="noindex,follow">'));
      paginas.push({ url: reg.url, tipo: "municipio", uf: reg.m.uf, estado: "C", indexavel: false, hub: false });
    }
    const locs = Array.from(reg.locs.values()).sort(function (a, b) { return cmpTexto(a.l.slug, b.l.slug); });
    for (const rl of locs) {
      if (rl.estado === "A" || rl.estado === "B" || jaPublicadas.has(rl.url)) {
        if (!reg.temPagina && !jaPublicadas.has(reg.url)) continue;
        grava(rl.url, paginaLocalidade(prep, reg, rl, o));
        paginas.push({ url: rl.url, tipo: "localidade", uf: reg.m.uf, estado: rl.estado, indexavel: rl.estado !== "C", hub: false });
      }
    }
  }

  // URL publicada antes que nao foi gerada agora (ex.: cidade virou hub com outro slug):
  // vira redirecionamento noindex para a pagina atual da cidade ou do estado.
  const atuais = new Set(paginas.map(function (p) { return p.url; }));
  for (const antiga of Array.from(jaPublicadas).sort()) {
    if (atuais.has(antiga)) continue;
    const mm = antiga.match(/^\/leilao-caixa\/(rs|sc)\/([a-z0-9-]+)(?:\/([a-z0-9-]+))?\.html$/);
    if (!mm) continue;
    const UF = mm[1].toUpperCase();
    let destino = "/leilao-caixa/" + mm[1] + ".html";
    for (const reg of prep.muns.values()) {
      if (reg.m.uf !== UF || (reg.pslug !== mm[2] && reg.m.slug !== mm[2])) continue;
      if (reg.temPagina) destino = reg.url;
      if (mm[3]) for (const rl of reg.locs.values()) if (rl.l.slug === mm[3] && (rl.estado === "A" || rl.estado === "B")) destino = rl.url;
    }
    grava(antiga, `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=${BASE}${destino}"><link rel="canonical" href="${BASE}${destino}"><meta name="robots" content="noindex,follow"><title>Redirecionando...</title></head>
<body><p>Esta página mudou para <a href="${destino}">${BASE}${destino}</a>.</p></body></html>
`);
    paginas.push({ url: antiga, tipo: "redirecionamento", uf: UF, estado: "C", indexavel: false, hub: false, destino: destino });
  }

  grava("/404.html", pagina404());

  const dados = path.join(raiz, "territorial", "dados");
  for (const uf of identidade.UFS) {
    escreverSeMudou(path.join(dados, "indice-" + uf.toLowerCase() + ".json"), JSON.stringify(indiceUF(prep, uf)));
    const urls = paginas.filter(function (p) { return p.uf === uf && p.indexavel && !p.hub; }).map(function (p) { return p.url; }).sort();
    escreverSeMudou(path.join(raiz, "sitemap-territorial-" + uf.toLowerCase() + ".xml"), xmlSitemap(urls));
  }
  paginas.sort(function (a, b) { return cmpTexto(a.url, b.url); });
  escreverSeMudou(manifestoArq, JSON.stringify({ _leia: "Paginas territoriais publicadas. Pagina que sai daqui por falta de conteudo continua no ar com noindex.", paginas: paginas }, null, 1) + "\n");
  const cob = cobertura(prep, paginas);
  escreverSeMudou(path.join(dados, "cobertura.json"), JSON.stringify(cob, null, 1) + "\n");
  escreverSeMudou(path.join(dados, "pendencias-associacao.json"), JSON.stringify({
    _leia: "Bairros escritos pela Caixa que nao casaram com nenhuma localidade da base (candidatos a localidade nova ou a apelido). Ordem: mais imoveis a venda primeiro.",
    bairros: prep.pendencias, cidades_sem_municipio: prep.semMunicipio,
  }, null, 1) + "\n");
  return { paginas: paginas, gravadas: gravadas, cobertura: cob };
}

module.exports = {
  prepararTerritorial, gerarTerritorial, linksDoImovel, extrasMunicipio, extrasDoHub, estatisticas,
  paginaEstado, paginaMunicipioB, paginaLocalidade, pagina404, indiceUF, cobertura, lerConfig,
  tipoDe, modalidadeDe, haversineKm, qtdTipo, slugCaixa,
};
