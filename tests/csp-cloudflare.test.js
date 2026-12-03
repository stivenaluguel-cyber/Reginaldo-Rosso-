// A Cloudflare injeta o beacon do Web Analytics nas páginas servidas pelo domínio.
// Liberado nas páginas públicas (decisão do dono em 03/12/2026); painéis internos
// ficam sem script de terceiro a mais. Na injeção automática o envio vai para
// /cdn-cgi/rum, no próprio domínio, então connect-src 'self' basta.
// https://developers.cloudflare.com/web-analytics/faq/
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const RAIZ = path.join(__dirname, '..');
const BEACON = 'https://static.cloudflareinsights.com';
const PAINEIS = ['atualizar.html', 'crm.html', 'painel-interno.html'];
const MODELOS = ['gerar-imoveis.js', 'scripts/lista_semana.py'];

function politicas(arquivo) {
  const texto = fs.readFileSync(path.join(RAIZ, arquivo), 'utf8');
  return [...texto.matchAll(/http-equiv="Content-Security-Policy" content="([^"]*)"/g)].map((m) =>
    Object.fromEntries(m[1].split(';').map((d) => d.trim().split(/\s+/)).filter((d) => d[0]).map(([n, ...v]) => [n, v])));
}

const publicas = [
  ...fs.readdirSync(RAIZ).filter((f) => f.endsWith('.html') && !PAINEIS.includes(f)),
  'lista/index.html',
  ...MODELOS,
].filter((f) => politicas(f).length);

test('páginas públicas e modelos liberam o beacon da Cloudflare', () => {
  assert.ok(publicas.length > 30, `só ${publicas.length}`);
  const faltam = publicas.filter((f) => politicas(f).some(
    (p) => !p['script-src'].includes(BEACON) || !p['connect-src'].includes("'self'")));
  assert.deepStrictEqual(faltam, []);
});

test('painéis internos não liberam o beacon', () => {
  const liberados = PAINEIS.filter((f) => politicas(f).some((p) => p['script-src'].includes(BEACON)));
  assert.deepStrictEqual(liberados, []);
});
