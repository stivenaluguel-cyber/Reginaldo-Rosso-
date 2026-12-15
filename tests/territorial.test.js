"use strict";
/**
 * Testes da camada territorial (territorial/): normalizacao, associacao
 * imovel -> municipio -> bairro, CRECI por UF, regras A/B/C, canonical,
 * noindex, sitemaps territoriais, unicidade de slug e integridade da base.
 *
 * Rodar: node --test tests/
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const RAIZ = path.join(__dirname, "..");
const N = require("../territorial/normalizar");
const { criarAssociador } = require("../territorial/associar");
const identidade = require("../territorial/identidade");
const T = require("../territorial/gerar-territorial");
const g = require("../gerar-imoveis.js");
const { carregarImoveisLocais } = require("../territorial/imoveis-locais");

const BASE = "https://reginaldorosso.com.br";
const DADOS = path.join(RAIZ, "territorial", "dados");

// Preparacao unica com os imoveis publicados no repositorio
const imoveis = carregarImoveisLocais(RAIZ);
const hubs = g.calcularHubCidades(imoveis, RAIZ);
const prep = T.prepararTerritorial({ imoveis: imoveis, hubs: hubs, raiz: RAIZ });

function cruzaUF(html, uf) {
  const outra = uf === "RS" ? "SC" : "RS";
  const num = identidade.daUF(outra).registro.split(" ").pop(); // ex.: 8152J
  return html.indexOf("CRECI/" + outra) >= 0 || html.indexOf(num) >= 0;
}
function canonicalDe(html) { const m = html.match(/<link rel="canonical" href="([^"]+)"/g) || []; return m.map(function (x) { return x.match(/href="([^"]+)"/)[1]; }); }
function robotsDe(html) { const m = html.match(/<meta name="robots" content="([^"]+)"/); return m ? m[1] : null; }

// ---------------------------------------------------------------- normalizacao
test("normalizar tira acento, caixa e pontuacao", () => {
  assert.equal(N.normalizar("São José"), "sao jose");
  assert.equal(N.normalizar("  SANT'ANA   do Livramento "), N.normalizar("Sant Ana do Livramento"));
  assert.equal(N.slugify("Sant'Ana do Livramento"), "sant-ana-do-livramento");
});

test("expandir abreviacoes da Caixa e tirar prefixo generico", () => {
  assert.equal(N.expandir(N.normalizar("Jd Sao Paulo")), "jardim sao paulo");
  assert.equal(N.semPrefixo(N.normalizar("Loteamento Bela Vista")), "bela vista");
});

// ---------------------------------------------------------------- associacao
test("associa cidade e bairro da Caixa ao municipio e a localidade certos", () => {
  const a = criarAssociador();
  const casos = [
    [["PORTO ALEGRE", "RS", "CENTRO HISTORICO"], "porto-alegre", "centro-historico"],
    [["CAPAO DA CANOA", "RS", "POSTO 9 (CAPAO NOVO)"], "capao-da-canoa", "capao-novo"],
    [["PALMARES DO SUL", "RS", "BALNEARIO QUINTAO"], "palmares-do-sul", "quintao"],
    [["BALNEARIO PICARRAS", "SC", "CENTRO"], "balneario-picarras", "centro"],
  ];
  for (const c of casos) {
    const r = a.associar({ cidade: c[0][0], uf: c[0][1], bairro: c[0][2] });
    assert.ok(r.municipio, "municipio de " + c[0].join("/"));
    assert.equal(r.municipio.slug, c[1]);
    assert.ok(r.localidade, "localidade de " + c[0].join("/"));
    assert.equal(r.localidade.slug, c[2]);
  }
});

test("municipio nao cruza UF (Sao Jose/SC nao vira municipio do RS)", () => {
  const a = criarAssociador();
  const m = a.municipioDe("SAO JOSE", "SC");
  assert.ok(m);
  assert.equal(m.uf, "SC");
  assert.equal(a.municipioDe("CIDADE QUE NAO EXISTE", "RS"), null);
});

test("todo imovel a venda tem municipio; bairro associado em pelo menos 90%", () => {
  const t = prep.totais;
  assert.equal(t.ativos_com_municipio, t.ativos);
  assert.ok(t.ativos_com_localidade / t.ativos >= 0.9, "associacao de bairro " + t.ativos_com_localidade + "/" + t.ativos);
  assert.equal(prep.semMunicipio.length, 0);
});

test("associacao ambigua nao gera pagina de bairro", () => {
  for (const reg of prep.muns.values()) for (const rl of reg.locs.values()) {
    for (const im of rl.ativos.concat(rl.encerrados)) {
      const v = prep.vinculos.get(String(im.id));
      assert.ok(!/^ambiguo|sem_correspondencia|sem_bairro/.test(v.metodo), im.id + " " + v.metodo);
    }
  }
});

// ---------------------------------------------------------------- CRECI por UF
test("identidade: cada UF so mostra o proprio CRECI", () => {
  for (const uf of identidade.UFS) {
    const i = identidade.daUF(uf);
    assert.ok(i.registro && i.registro.indexOf("CRECI/" + uf) === 0);
    assert.ok(!cruzaUF(identidade.rodapeHTML(uf), uf), "rodape " + uf);
    assert.ok(identidade.rodapeHTML(uf).indexOf("leiloeiro") >= 0, "aviso de que nao e leiloeiro");
  }
  assert.throws(() => identidade.daUF("PR"));
});

test("identidade: validar recusa registro que cita outra UF ou numero repetido", () => {
  const cfg = JSON.parse(fs.readFileSync(path.join(RAIZ, "territorial", "config", "identidade-profissional.json"), "utf8"));
  const ruim = JSON.parse(JSON.stringify(cfg));
  ruim.por_uf.RS.registro_exibicao = "CRECI/RS 28565J · CRECI/SC 8152J";
  assert.ok(identidade.validar(ruim).length > 0);
  const igual = JSON.parse(JSON.stringify(cfg));
  igual.por_uf.SC.numero = igual.por_uf.RS.numero;
  assert.ok(identidade.validar(igual).length > 0);
  assert.deepEqual(identidade.validar(cfg), []);
});

test("paginas territoriais e hubs nao mostram CRECI da outra UF", () => {
  let n = 0;
  for (const uf of identidade.UFS) {
    assert.ok(!cruzaUF(T.paginaEstado(prep, uf), uf), "estado " + uf);
  }
  for (const reg of prep.muns.values()) {
    if (reg.estado === "A") {
      const hub = reg.hub || { slug: reg.pslug, cidade: reg.m.nome.toUpperCase(), uf: reg.m.uf, nome: reg.m.nome };
      const html = g.gerarHubCidade(hub, imoveis, hubs, T.extrasMunicipio(prep, reg));
      assert.ok(!cruzaUF(html, reg.m.uf), "cidade " + reg.url);
      n++;
    } else if (reg.estado === "B") {
      assert.ok(!cruzaUF(T.paginaMunicipioB(prep, reg), reg.m.uf), "cidade B " + reg.url);
    }
    for (const rl of reg.locs.values()) {
      if (rl.estado !== "A" && rl.estado !== "B") continue;
      assert.ok(!cruzaUF(T.paginaLocalidade(prep, reg, rl), reg.m.uf), "bairro " + rl.url);
    }
  }
  assert.ok(n > 100);
});

test("gerar-imoveis.js nao tem mais CRECI fixo das duas UFs", () => {
  const src = fs.readFileSync(path.join(RAIZ, "gerar-imoveis.js"), "utf8");
  assert.equal(src.indexOf("28565J"), -1);
  assert.equal(src.indexOf("8152J"), -1);
});

// ---------------------------------------------------------------- regras A/B/C
test("estado A/B/C segue config/indexacao.json", () => {
  const cfg = T.lerConfig(RAIZ);
  for (const reg of prep.muns.values()) {
    const esperado = reg.ativos.length >= cfg.municipio.A_min_ativos ? "A" : (reg.encerrados.length >= cfg.municipio.B_min_encerrados ? "B" : "C");
    assert.equal(reg.estado, esperado, reg.url);
    for (const rl of reg.locs.values()) {
      if (!reg.temPagina) { assert.equal(rl.estado, "C"); continue; }
      const e = rl.ativos.length >= cfg.localidade.A_min_ativos ? "A" : (rl.encerrados.length >= cfg.localidade.B_min_encerrados ? "B" : "C");
      assert.equal(rl.estado, e, rl.url);
    }
  }
});

test("pagina de bairro: canonical proprio, index quando A/B e noindex quando C", () => {
  for (const reg of prep.muns.values()) for (const rl of reg.locs.values()) {
    if (rl.estado !== "A" && rl.estado !== "B") continue;
    const html = T.paginaLocalidade(prep, reg, rl);
    assert.deepEqual(canonicalDe(html), [BASE + rl.url]);
    assert.equal(robotsDe(html), "index,follow");
    const c = T.paginaLocalidade(prep, reg, Object.assign({}, rl, { estado: "C" }));
    assert.equal(robotsDe(c), "noindex,follow");
    return; // um caso basta para o template
  }
});

test("titulos e descricoes das paginas territoriais nao se repetem", () => {
  const titulos = new Set(), descricoes = new Set();
  const add = function (html, url) {
    const t = html.match(/<title>([^<]+)<\/title>/)[1];
    const d = html.match(/<meta name="description" content="([^"]+)"/)[1];
    assert.ok(!titulos.has(t), "titulo repetido: " + t + " em " + url);
    assert.ok(!descricoes.has(d), "descricao repetida em " + url);
    titulos.add(t); descricoes.add(d);
  };
  for (const uf of identidade.UFS) add(T.paginaEstado(prep, uf), uf);
  for (const reg of prep.muns.values()) {
    if (reg.estado === "B" && !reg.hub) add(T.paginaMunicipioB(prep, reg), reg.url);
    for (const rl of reg.locs.values()) if (rl.estado === "A" || rl.estado === "B") add(T.paginaLocalidade(prep, reg, rl), rl.url);
  }
});

test("JSON-LD das paginas territoriais e valido", () => {
  const amostra = [T.paginaEstado(prep, "RS"), T.paginaEstado(prep, "SC")];
  for (const reg of prep.muns.values()) {
    for (const rl of reg.locs.values()) if (rl.estado === "A" || rl.estado === "B") { amostra.push(T.paginaLocalidade(prep, reg, rl)); break; }
    if (amostra.length > 40) break;
  }
  for (const html of amostra) {
    const blocos = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g) || [];
    assert.ok(blocos.length >= 2);
    for (const b of blocos) JSON.parse(b.replace(/^<script[^>]*>/, "").replace(/<\/script>$/, ""));
  }
});

test("geracao e deterministica (mesma entrada, mesmo HTML, sem data da execucao)", () => {
  const p2 = T.prepararTerritorial({ imoveis: imoveis, hubs: hubs, raiz: RAIZ });
  assert.equal(T.paginaEstado(prep, "RS"), T.paginaEstado(p2, "RS"));
  assert.equal(JSON.stringify(T.indiceUF(prep, "SC")), JSON.stringify(T.indiceUF(p2, "SC")));
  const hoje = new Date().toISOString().slice(0, 10);
  assert.equal(T.paginaEstado(prep, "RS").indexOf(hoje), -1);
});

test("URLs territoriais sao unicas", () => {
  const urls = new Set();
  for (const reg of prep.muns.values()) {
    assert.ok(!urls.has(reg.url), "repetida " + reg.url); urls.add(reg.url);
    for (const rl of reg.locs.values()) { assert.ok(!urls.has(rl.url), "repetida " + rl.url); urls.add(rl.url); }
  }
});

// ---------------------------------------------------------------- arquivos gerados
test("sitemaps territoriais so tem paginas indexaveis que existem no disco", () => {
  const man = JSON.parse(fs.readFileSync(path.join(DADOS, "paginas.json"), "utf8")).paginas;
  const idx = new Set(man.filter(function (p) { return p.indexavel; }).map(function (p) { return p.url; }));
  for (const uf of ["rs", "sc"]) {
    const xml = fs.readFileSync(path.join(RAIZ, "sitemap-territorial-" + uf + ".xml"), "utf8");
    const locs = (xml.match(/<loc>([^<]+)<\/loc>/g) || []).map(function (x) { return x.replace(/<\/?loc>/g, "").replace(BASE, ""); });
    assert.ok(locs.length > 10);
    for (const u of locs) {
      assert.ok(idx.has(u), "fora do manifesto ou noindex: " + u);
      assert.ok(u.indexOf("/leilao-caixa/" + uf) === 0, "UF errada no sitemap: " + u);
      assert.ok(fs.existsSync(path.join(RAIZ, u.replace(/^\//, ""))), "arquivo ausente: " + u);
    }
  }
});

test("robots.txt anuncia os sitemaps territoriais", () => {
  const r = fs.readFileSync(path.join(RAIZ, "robots.txt"), "utf8");
  assert.ok(r.indexOf("Sitemap: " + BASE + "/sitemap-territorial-rs.xml") >= 0);
  assert.ok(r.indexOf("Sitemap: " + BASE + "/sitemap-territorial-sc.xml") >= 0);
});

test("404.html e noindex e manda para a vitrine o que nao e territorial", () => {
  const html = T.pagina404();
  assert.equal(robotsDe(html), "noindex,follow");
  assert.ok(html.indexOf("location.replace('/imoveis.html')") >= 0);
});

// ---------------------------------------------------------------- integridade da base
test("base tem os 497 municipios do RS e os 295 de SC, sem codigo repetido", () => {
  const ms = JSON.parse(fs.readFileSync(path.join(DADOS, "municipios.json"), "utf8"));
  assert.equal(ms.filter(function (m) { return m.uf === "RS"; }).length, 497);
  assert.equal(ms.filter(function (m) { return m.uf === "SC"; }).length, 295);
  assert.equal(new Set(ms.map(function (m) { return m.codigo_ibge; })).size, ms.length);
  assert.equal(new Set(ms.map(function (m) { return m.uf + "|" + m.slug; })).size, ms.length);
  for (const m of ms) {
    assert.ok(/^(43|42)\d{5}$/.test(m.codigo_ibge), m.codigo_ibge);
    assert.equal(m.codigo_ibge.slice(0, 2), m.uf === "RS" ? "43" : "42");
  }
});

test("localidades: id e slug unicos, fonte e confianca em todo registro", () => {
  const ms = JSON.parse(fs.readFileSync(path.join(DADOS, "municipios.json"), "utf8"));
  const ids = new Set();
  let total = 0;
  for (const m of ms) {
    const d = JSON.parse(fs.readFileSync(path.join(DADOS, "localidades", m.uf.toLowerCase(), m.slug + ".json"), "utf8"));
    assert.equal(d.municipio.codigo_ibge, m.codigo_ibge);
    const slugs = new Set();
    for (const l of d.localidades) {
      total++;
      assert.ok(!ids.has(l.id), "id repetido " + l.id); ids.add(l.id);
      assert.ok(!slugs.has(l.slug), "slug repetido " + m.slug + "/" + l.slug); slugs.add(l.slug);
      assert.ok(l.id.indexOf(m.uf.toLowerCase() + "-" + m.codigo_ibge + "-") === 0, l.id);
      assert.ok(["alta", "media", "baixa"].indexOf(l.confianca) >= 0, l.id);
      assert.ok(l.fonte_principal && l.fonte_principal.nome, "sem fonte " + l.id);
      assert.ok(/^[a-z0-9-]+$/.test(l.slug), l.slug);
    }
    assert.equal(d.localidades.length, m.contagem.total, m.slug);
  }
  assert.ok(total > 20000);
});

test("artigos fixos por cidade mostram so o CRECI do proprio estado", () => {
  const uf = { "porto-alegre": "RS", gravatai: "RS", pelotas: "RS", "santa-maria": "RS", florianopolis: "SC", joinville: "SC" };
  for (const c of Object.keys(uf)) {
    const html = fs.readFileSync(path.join(RAIZ, "corretor-credenciado-caixa-" + c + ".html"), "utf8");
    assert.ok(html.indexOf("CRECI/" + uf[c]) >= 0, c + " sem o proprio CRECI");
    assert.ok(!cruzaUF(html, uf[c]), c + " cita o CRECI da outra UF");
  }
});
