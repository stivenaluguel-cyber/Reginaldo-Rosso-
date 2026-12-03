// A CSP das páginas que carregam tags do Google precisa liberar o que a própria Google documenta:
// https://developers.google.com/tag-platform/security/guides/csp
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const RAIZ = path.join(__dirname, '..');
const GA4 = {
  'img-src': ['https://www.googletagmanager.com', 'https://*.google-analytics.com', 'https://*.google.com', 'https://www.google.com.br', 'https://*.g.doubleclick.net'],
  'connect-src': ['https://pagead2.googlesyndication.com', 'https://www.google.com.br'],
  'frame-src': ["'self'", 'https://www.googletagmanager.com'],
};
const ADS = {
  'script-src': ['https://www.googleadservices.com', 'https://www.google.com', 'https://googleads.g.doubleclick.net'],
  'img-src': ['https://www.googleadservices.com', 'https://googleads.g.doubleclick.net', 'https://pagead2.googlesyndication.com'],
};

const paginas = [
  ...fs.readdirSync(RAIZ).filter((f) => f.endsWith('.html')),
  'lista/index.html',
  'gerar-imoveis.js',
].filter((f) => fs.existsSync(path.join(RAIZ, f)));

function politicas(texto) {
  return [...texto.matchAll(/http-equiv="Content-Security-Policy" content="([^"]*)"/g)].map((m) =>
    Object.fromEntries(m[1].split(';').map((d) => d.trim().split(/\s+/)).filter((d) => d[0]).map(([n, ...v]) => [n, v])));
}

function faltando(politica, exigido) {
  return Object.entries(exigido).flatMap(([diretiva, fontes]) =>
    fontes.filter((f) => !(politica[diretiva] || []).includes(f)).map((f) => `${diretiva} ${f}`));
}

const comTag = paginas.map((f) => ({ f, texto: fs.readFileSync(path.join(RAIZ, f), 'utf8') }))
  .filter(({ texto }) => /G-S00J9QCC99|AW-872430371/.test(texto) && politicas(texto).length);

test('há páginas com tag do Google para conferir', () => {
  assert.ok(comTag.length > 20, `só ${comTag.length}`);
});

test('CSP libera o que o GA4 exige', () => {
  const erros = comTag.flatMap(({ f, texto }) => politicas(texto).flatMap((p) => faltando(p, GA4).map((x) => `${f}: ${x}`)));
  assert.deepStrictEqual(erros.slice(0, 5), [], `${erros.length} faltas`);
});

test('CSP libera o que o Google Ads exige nas páginas com a tag AW', () => {
  const erros = comTag.filter(({ texto }) => texto.includes('AW-872430371'))
    .flatMap(({ f, texto }) => politicas(texto).flatMap((p) => faltando(p, ADS).map((x) => `${f}: ${x}`)));
  assert.deepStrictEqual(erros.slice(0, 5), [], `${erros.length} faltas`);
});

test('CSP não abre curinga total', () => {
  for (const { f, texto } of comTag) {
    for (const p of politicas(texto)) {
      for (const [diretiva, fontes] of Object.entries(p)) {
        assert.ok(!fontes.some((v) => ['*', 'https:', 'http:', "'unsafe-eval'"].includes(v)), `${f}: ${diretiva}`);
      }
    }
  }
});
