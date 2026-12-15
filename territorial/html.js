"use strict";
// Pedacos de HTML das paginas territoriais (estado, municipio, localidade e
// pagina de reserva do 404). Mesmo visual, menu e CSP das paginas de cidade
// geradas por gerar-imoveis.js.
const identidade = require("./identidade");

const BASE = "https://reginaldorosso.com.br";
const GA = "G-S00J9QCC99";
const CSP = "default-src 'self'; script-src 'self' 'unsafe-inline' https://static.cloudflareinsights.com https://connect.facebook.net https://www.googletagmanager.com https://unpkg.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://unpkg.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: https://venda-imoveis.caixa.gov.br https://*.facebook.com https://unpkg.com https://*.tile.openstreetmap.org https://www.googletagmanager.com https://*.google-analytics.com https://*.google.com https://www.google.com.br https://*.g.doubleclick.net; connect-src 'self' https://*.facebook.com https://*.facebook.net https://*.google.com https://*.google-analytics.com https://*.googletagmanager.com https://*.doubleclick.net https://*.googleadservices.com https://api.web3forms.com https://xpkznaqgctfkoonqpcye.supabase.co https://nominatim.openstreetmap.org https://pagead2.googlesyndication.com https://www.google.com.br; frame-src 'self' https://www.googletagmanager.com; base-uri 'self'; object-src 'none'";

function esc(s) {
  return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
function brl(n) {
  if (n == null || isNaN(n) || n <= 0) return "Consulte o valor";
  return "R$ " + Math.round(n).toLocaleString("pt-BR");
}
function plural(n, um, varios) { return n === 1 ? um : varios; }
function ld(obj) { return '<script type="application/ld+json">' + JSON.stringify(obj).replace(/</g, "\\u003c") + "</script>"; }

const ESTILO = `
.hub-hero{position:relative;overflow:hidden;background:linear-gradient(135deg,var(--navy-d) 0%,var(--navy2) 100%);color:#fff;padding:2.5rem 1rem 2rem;text-align:center}
.hub-hero h1{font-family:var(--serif);font-size:clamp(1.4rem,4vw,2.1rem);font-weight:600;margin:0 0 .5rem;color:#fff}
.hub-hero p{color:#c3d0e0;margin:0 auto;font-size:1rem;max-width:760px}
.hub-stats{display:flex;gap:1rem;justify-content:center;margin-top:1rem;flex-wrap:wrap}
.hub-stat{background:rgba(255,255,255,.08);border-radius:8px;padding:.5rem 1.1rem;font-size:.88rem;color:var(--gold-soft);font-weight:700}
.hub-section{max-width:960px;margin:0 auto;padding:2rem 1rem 1rem}
.hub-section h2{font-family:var(--serif);color:var(--navy);font-size:1.25rem;font-weight:600;margin:1.6rem 0 .9rem;border-left:4px solid var(--gold);padding-left:.75rem}
.resposta{background:#f8f5ee;border-radius:12px;padding:1.1rem 1.3rem;font-size:1rem;line-height:1.65;color:var(--ink2);margin-bottom:1.2rem}
.cards-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:1.1rem;margin-bottom:1.5rem}
.card{display:block;background:#fff;border-radius:12px;overflow:hidden;text-decoration:none;color:inherit;box-shadow:0 2px 12px rgba(8,17,32,.1);border:1px solid var(--line)}
.card-img{position:relative;height:160px;background:var(--navy)}.card-img img{width:100%;height:100%;object-fit:cover;display:block}
.card-img .off{position:absolute;top:10px;right:10px;background:#ef4444;color:#fff;font-size:.72rem;font-weight:800;padding:3px 8px;border-radius:50px}
.card-body{padding:.9rem}.card-city{font-size:.78rem;color:var(--muted);font-weight:600;margin-bottom:.25rem}
.card-tipo{font-size:.85rem;color:var(--ink2);margin-bottom:.3rem}.card-price{font-family:var(--serif);font-size:1.3rem;font-weight:600;color:var(--navy)}
.card-aval{font-size:.75rem;color:var(--muted)}
.tabela{width:100%;border-collapse:collapse;font-size:.9rem;margin-bottom:1rem}.tabela th,.tabela td{text-align:left;padding:.45rem .5rem;border-bottom:1px solid var(--line)}
.tabela th{color:var(--navy);font-weight:700}.tabela td.n{text-align:right;white-space:nowrap}
.chips{display:flex;flex-wrap:wrap;gap:.4rem;margin:.4rem 0 1rem}.chip{display:inline-block;background:#fff;border:1px solid var(--line);border-radius:50px;padding:.25rem .7rem;font-size:.82rem;color:var(--ink2);text-decoration:none}
a.chip{color:var(--navy);font-weight:600;border-color:var(--gold)}
.fatos{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:.7rem;margin-bottom:1rem}.fato{background:#fff;border:1px solid var(--line);border-radius:10px;padding:.7rem .9rem;font-size:.88rem;color:var(--ink2)}.fato b{display:block;color:var(--navy);font-size:1rem}
.fonte{font-size:.78rem;color:var(--muted)}.fonte a{color:var(--muted)}
.hub-cta-box{background:var(--navy);color:#fff;border-radius:12px;padding:1.4rem;text-align:center;margin:1.5rem 0}.hub-cta-box p{color:#c3d0e0;margin:0 0 1rem}
.busca-terr{display:flex;gap:.5rem;flex-wrap:wrap;margin:.5rem 0 1rem}.busca-terr input{flex:1;min-width:220px;padding:.6rem .8rem;border:1px solid var(--line);border-radius:8px;font-size:.95rem}
.busca-terr button{padding:.6rem 1rem;border:0;border-radius:8px;background:var(--navy);color:#fff;font-weight:700;cursor:pointer}
.faq-item{border:1px solid var(--line);border-radius:8px;margin-bottom:.7rem;overflow:hidden}.faq-q{padding:.8rem 1rem;font-weight:600;font-size:.95rem;cursor:pointer;list-style:none;background:#fff;color:var(--navy)}
.faq-q::-webkit-details-marker{display:none}.faq-a{padding:.7rem 1rem 1rem;margin:0;font-size:.9rem;color:var(--ink2);line-height:1.6;border-top:1px solid var(--line)}
.aviso{font-size:.82rem;color:var(--muted);line-height:1.5}
`;

function cabeca(o) {
  // o: { titulo, descricao, canonical, robots, uf, pageType, cidade, lds:[] }
  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${CSP}">
<script async src="https://www.googletagmanager.com/gtag/js?id=${GA}"></script>
<script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag('js',new Date());gtag('config','${GA}');
document.addEventListener('click',function(ev){var a=ev.target.closest('a[href*="wa.me/"],a[href*="api.whatsapp.com/"]');if(a&&window.gtag){gtag('event','whatsapp_click',{link_text:(a.textContent||'').trim().slice(0,100),cidade:${JSON.stringify(o.cidade || "")},uf:'${esc(o.uf || "")}',page_type:'${esc(o.pageType)}'});}},true);
</script>
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#1f324c">
<title>${esc(o.titulo)}</title>
<meta name="description" content="${esc(o.descricao)}">
${o.canonical ? `<link rel="canonical" href="${esc(o.canonical)}">` : ""}
<meta name="robots" content="${esc(o.robots || "index,follow")}">
<meta property="og:type" content="website">
<meta property="og:locale" content="pt_BR">
<meta property="og:title" content="${esc(o.titulo)}">
<meta property="og:description" content="${esc(o.descricao)}">
${o.canonical ? `<meta property="og:url" content="${esc(o.canonical)}">` : ""}
<meta property="og:image" content="${BASE}/og-image.png">
<link rel="icon" href="/favicon.ico" sizes="any">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="manifest" href="/site.webmanifest">
<link href="https://fonts.googleapis.com/css2?family=Fraunces:ital,opsz,wght@0,9..144,500;0,9..144,600;0,9..144,700;1,9..144,400&family=IBM+Plex+Sans:wght@400;500;600;700&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/imovel.css">
${(o.lds || []).map(ld).join("\n")}
<style>${ESTILO}</style>
</head>
<body>
<header><div class="topbar">
<a class="brand" href="/index.html">
<svg class="logo" viewBox="0 0 64 64" aria-hidden="true"><path d="M32 3l24 9v18c0 15-10 27-24 31C18 57 8 45 8 30V12z" fill="#1a2d4a" stroke="#c9a15a" stroke-width="2.2"/><path d="M19 40l8-9 6 5 11-13" fill="none" stroke="#c9a15a" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>
<span class="bt"><b>Reginaldo Rosso</b><small>Imóveis Caixa - RS &amp; SC</small></span>
</a>
<div class="fones">${telefones(o.uf)}</div>
<button class="burger" id="burger" aria-label="Abrir menu"><span></span><span></span><span></span></button>
</div>
<nav class="main-nav" id="mainnav">
<a href="/index.html">Início</a>
<a href="/imoveis.html">Imóveis Caixa</a>
<a href="/mapa.html">Mapa</a>
<a href="/como-funciona.html">Como funciona</a>
<a href="https://sagestao.com" target="_blank" rel="noopener">SA Gestão</a>
<a href="/calculadora.html">Calculadora ROI</a>
<a href="/assessoria.html">Assessoria Grátis</a>
<a href="/index.html#contato">Contato</a>
</nav>
</header>
<script>document.getElementById('burger').addEventListener('click',function(){document.getElementById('mainnav').classList.toggle('open');});</script>
`;
}

// Telefone so da UF da pagina; pagina sem UF (nao ha) mostraria os dois.
function telefones(uf) {
  if (uf === "RS" || uf === "SC") {
    const i = identidade.daUF(uf);
    return `<a href="tel:${esc(i.whatsapp)}">${esc(i.telefone)} - ${uf}</a>`;
  }
  const rs = identidade.daUF("RS"), sc = identidade.daUF("SC");
  return `<a href="tel:${rs.whatsapp}">${rs.telefone} - RS</a>\n<a href="tel:${sc.whatsapp}">${sc.telefone} - SC</a>`;
}

function migalhas(itens) {
  // itens: [{nome, url|null}]
  return `<nav class="crumb" aria-label="Você está em" style="max-width:960px;margin:0 auto;padding:.5rem 1rem;font-size:.8rem;color:var(--muted)">` +
    itens.map(function (it) { return it.url ? `<a href="${esc(it.url)}">${esc(it.nome)}</a>` : `<span>${esc(it.nome)}</span>`; }).join(" &rsaquo; ") +
    `</nav>`;
}

function ldMigalhas(itens) {
  return {
    "@context": "https://schema.org", "@type": "BreadcrumbList",
    itemListElement: itens.map(function (it, i) {
      const o = { "@type": "ListItem", position: i + 1, name: it.nome };
      if (it.url) o.item = it.url.indexOf("http") === 0 ? it.url : BASE + it.url;
      return o;
    }),
  };
}

function linkWhats(uf, texto) {
  const i = identidade.daUF(uf);
  return "https://wa.me/" + i.whatsapp + "?text=" + encodeURIComponent(texto);
}

function rodape(uf) {
  return `<footer style="padding:1.5rem 1rem;text-align:center;font-size:.85rem;color:var(--muted)"><div class="footer-inner">
${identidade.rodapeHTML(uf)}
</div></footer>`;
}

function botaoWhats(uf, texto, rotulo) {
  return `<a class="btn wa" href="${esc(linkWhats(uf, texto))}" target="_blank" rel="noopener" style="display:inline-flex">${esc(rotulo)}</a>`;
}

function flutuante(uf, texto) {
  return `<a class="wafloat" href="${esc(linkWhats(uf, texto))}" target="_blank" rel="noopener" aria-label="WhatsApp"><svg viewBox="0 0 24 24"><path d="M.06 24l1.68-6.16A11.9 11.9 0 01.16 11.9C.16 5.34 5.5 0 12.06 0a11.8 11.8 0 018.4 3.49 11.8 11.8 0 013.48 8.4c0 6.56-5.34 11.9-11.9 11.9a11.9 11.9 0 01-5.7-1.45L.06 24zm6.6-3.8c1.68.99 3.28 1.59 5.4 1.59 5.45 0 9.9-4.43 9.9-9.88a9.86 9.86 0 00-9.88-9.9C6.6 1.98 2.16 6.42 2.16 11.9c0 2.22.65 3.88 1.74 5.62l-.99 3.62 3.75-.94z"/></svg></a>`;
}

function card(im, fotoDe, rotuloLocal) {
  const foto = fotoDe(im);
  const preco = Number(im.preco) || 0, aval = Number(im.avaliacao) || 0, desc = Number(im.desconto) || 0;
  return `<a class="card" href="/imovel/${esc(im.id)}.html">
<div class="card-img"><img src="${esc(foto)}" alt="${esc(im._tipo)} em ${esc(rotuloLocal)}" referrerpolicy="no-referrer" loading="lazy" onerror="this.style.display='none'">${desc > 0 ? `<span class="off">${Math.round(desc)}% OFF</span>` : ""}</div>
<div class="card-body"><div class="card-city">${esc(rotuloLocal)}</div><div class="card-tipo">${esc(im._tipo)}</div><div class="card-price">${brl(preco)}</div>${aval > 0 && desc > 0 ? `<div class="card-aval">avaliação: ${brl(aval)}</div>` : ""}</div>
</a>`;
}

module.exports = { BASE, esc, brl, plural, ld, cabeca, migalhas, ldMigalhas, rodape, linkWhats, botaoWhats, flutuante, card, telefones };
