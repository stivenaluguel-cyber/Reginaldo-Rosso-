/* Captura de lead: grava no CRM (Supabase, tabela leads_quiz_investidor, origem "contato")
 * e avisa por e-mail (Web3Forms). As duas chaves abaixo são públicas, as mesmas do quiz. */
(function (raiz) {
  'use strict';
  var SB_URL = 'https://xpkznaqgctfkoonqpcye.supabase.co';
  var SB_KEY = 'sb_publishable_f4Gt8pMtbDfegyQISo6ZzQ_RntanbAF';
  var W3_KEY = 'efe281ee-c450-4faa-bfe0-dbb185f349ab';
  var LIMITE_MS = 4000;

  function digitos(v) { return String(v || '').replace(/\D/g, ''); }

  function validar(d) {
    var nome = String(d.nome || '').trim();
    var tel = digitos(d.telefone);
    var email = String(d.email || '').trim();
    if (nome.length < 2 || nome.length > 120) return 'Informe seu nome.';
    if (tel.length < 10 || tel.length > 13) return 'Informe o WhatsApp com DDD.';
    if (email.length > 160 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return 'Informe um e-mail válido.';
    if (!d.consentimento) return 'Marque a caixa de consentimento para continuar.';
    return '';
  }

  // Só os parâmetros utm_* entram no registro: o resto da URL pode ter dado pessoal.
  function utms(busca) {
    var saida = new URLSearchParams();
    new URLSearchParams(busca || '').forEach(function (v, k) {
      if (/^utm_[a-z]+$/.test(k)) saida.append(k, v.slice(0, 40));
    });
    var s = saida.toString();
    return s ? '?' + s : '';
  }

  function montarLinha(d, caminho, busca) {
    var linha = {
      nome: String(d.nome).trim(),
      telefone: String(d.telefone).trim().slice(0, 25),
      email: String(d.email).trim(),
      origem: 'contato',
      interesse: String(d.interesse || '').slice(0, 300),
      pagina: (caminho + utms(busca)).slice(0, 200),
      consentimento_lgpd: true
    };
    ['regiao', 'objetivo', 'pagamento'].forEach(function (k) { if (d[k]) linha[k] = String(d[k]); });
    return linha;
  }

  function comLimite(url, opcoes) {
    var controle = new AbortController();
    var t = setTimeout(function () { controle.abort(); }, LIMITE_MS);
    opcoes.signal = controle.signal;
    opcoes.keepalive = true;
    return fetch(url, opcoes).finally(function () { clearTimeout(t); });
  }

  function salvar(d) {
    var linha = montarLinha(d, location.pathname, location.search);
    var crm = comLimite(SB_URL + '/rest/v1/leads_quiz_investidor', {
      method: 'POST',
      headers: { apikey: SB_KEY, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
      body: JSON.stringify(linha)
    }).then(function (r) { return r.ok; }).catch(function () { return false; });

    var aviso = new FormData();
    aviso.append('access_key', W3_KEY);
    aviso.append('subject', 'Novo lead do site: ' + linha.interesse);
    aviso.append('from_name', 'Site Reginaldo Rosso');
    Object.keys(linha).forEach(function (k) { aviso.append(k, String(linha[k])); });
    aviso.append('whatsapp_do_lead', 'https://wa.me/' + (digitos(linha.telefone).length <= 11 ? '55' : '') + digitos(linha.telefone));
    var mail = comLimite('https://api.web3forms.com/submit', { method: 'POST', body: aviso, headers: { Accept: 'application/json' } })
      .then(function (r) { return r.json(); }).then(function (j) { return !!j.success; }).catch(function () { return false; });

    return Promise.all([crm, mail]).then(function (ok) { return { crm: ok[0], email: ok[1], gravado: ok[0] || ok[1] }; });
  }

  var api = { validar: validar, utms: utms, montarLinha: montarLinha, salvar: salvar };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else raiz.rrLead = api;
})(typeof window !== 'undefined' ? window : this);
