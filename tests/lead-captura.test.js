const test = require('node:test');
const assert = require('node:assert');
const { validar, utms, montarLinha, salvar } = require('../lead-captura.js');

const bom = { nome: 'Pessoa Teste', telefone: '(51) 90000-0000', email: 'teste@exemplo.com', consentimento: true, interesse: 'Isca: checklist antes do lance' };

test('validar aceita lead completo', () => {
  assert.strictEqual(validar(bom), '');
});

test('validar recusa falta de nome, telefone curto, e-mail ruim e sem consentimento', () => {
  assert.match(validar({ ...bom, nome: 'a' }), /nome/);
  assert.match(validar({ ...bom, telefone: '9999' }), /WhatsApp/);
  assert.match(validar({ ...bom, email: 'x@y' }), /e-mail/);
  assert.match(validar({ ...bom, consentimento: false }), /consentimento/);
});

test('utms descarta parâmetros que não são utm_', () => {
  assert.strictEqual(utms('?utm_source=ig&telefone=519&fbclid=abc'), '?utm_source=ig');
  assert.strictEqual(utms(''), '');
});

test('montarLinha respeita os limites e valores aceitos pela tabela', () => {
  const linha = montarLinha({ ...bom, regiao: 'RS' }, '/checklist-lance-caixa.html', '?utm_campaign=' + 'x'.repeat(500));
  assert.strictEqual(linha.origem, 'contato');
  assert.strictEqual(linha.consentimento_lgpd, true);
  assert.ok(linha.pagina.length <= 200);
  assert.ok(!('status' in linha));
  assert.ok(!('objetivo' in linha));
});

test('salvar: gravado se ao menos um destino aceitar; falso se os dois falharem', async () => {
  global.location = { pathname: '/p', search: '' };
  const original = global.fetch;
  try {
    global.fetch = async (url) => (url.includes('supabase') ? { ok: true } : { json: async () => ({ success: false }) });
    assert.deepStrictEqual(await salvar(bom), { crm: true, email: false, gravado: true });
    global.fetch = async () => { throw new Error('sem rede'); };
    assert.deepStrictEqual(await salvar(bom), { crm: false, email: false, gravado: false });
  } finally {
    global.fetch = original;
    delete global.location;
  }
});
