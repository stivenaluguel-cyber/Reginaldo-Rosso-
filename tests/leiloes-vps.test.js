"use strict";
/**
 * Datas dos leiloes SFI lidas pelo robo da VPS (lances-vps/datas-fim.json,
 * campo "pracas"), fila do robo e nota com a data da lista da Caixa.
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const { carregarPracasVps, escolherPracas, leiloesSemData, notaFicha, diaBRT, dataFimPublicavel } =
  require(path.join(__dirname, "..", "gerar-imoveis.js"));

const AGORA = Date.parse("2027-01-02T12:00:00-03:00");
const FUTURA = { primeira: { data: "24/02/2027", hora: "10:00", valor: 200000 }, segunda: { data: "02/03/2027", hora: "10:00", valor: 120000 } };
const PASSADA = { primeira: { data: "01/12/2026" }, segunda: { data: "05/12/2026" } };

function arquivo(conteudo) {
  const arq = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "vps-")), "datas-fim.json");
  fs.writeFileSync(arq, typeof conteudo === "string" ? conteudo : JSON.stringify(conteudo));
  return arq;
}

test("carregarPracasVps le datas, horas e valores", () => {
  const r = carregarPracasVps(arquivo({ datas_fim: {}, pracas: { "8444435377788": { lido_em: "02/01/2027", ...FUTURA } } }));
  assert.deepEqual(r, { "8444435377788": FUTURA });
});

test("carregarPracasVps descarta o que vier fora do formato", () => {
  const r = carregarPracasVps(arquivo({ pracas: {
    "<script>": FUTURA,
    "10000001": { lido_em: "02/01/2027" },
    "10000002": { primeira: { data: "<b>24/02/2027</b>" } },
    "10000003": { primeira: { data: "24/02/2027", hora: "99:99", valor: "1" } },
    "10000004": null,
  } }));
  assert.deepEqual(r, { "10000003": { primeira: { data: "24/02/2027" }, segunda: null } });
});

test("carregarPracasVps sem arquivo, estragado ou sem o campo -> vazio", () => {
  assert.deepEqual(carregarPracasVps("/nao/existe.json"), {});
  assert.deepEqual(carregarPracasVps(arquivo("{quebrado")), {});
  assert.deepEqual(carregarPracasVps(arquivo({ datas_fim: {} })), {});
});

test("escolherPracas: banco com data futura vence; vencido ou vazio usa a VPS", () => {
  const outra = { primeira: { data: "20/02/2027" }, segunda: null };
  assert.equal(escolherPracas(outra, FUTURA, AGORA), outra);
  assert.equal(escolherPracas(null, FUTURA, AGORA), FUTURA);
  assert.equal(escolherPracas(PASSADA, FUTURA, AGORA), FUTURA);
  assert.equal(escolherPracas(PASSADA, { ...PASSADA }, AGORA), PASSADA);
  assert.equal(escolherPracas(null, undefined, AGORA), null);
});

test("data da VPS chega a vitrine pelo mesmo caminho do banco", () => {
  assert.equal(dataFimPublicavel(null, FUTURA, AGORA), "24/02/2027 10:00");
});

test("leiloesSemData: so leilao SFI disponivel e sem data futura", () => {
  const im = (id, extra) => ({ id, status: "Disponivel", modalidade: "Leilão SFI - Edital Único", _det: {}, ...extra });
  assert.deepEqual(leiloesSemData([
    im("3"), im("1", { _det: undefined }), im("2", { _det: { _pracas: PASSADA } }),
    im("4", { _det: { _pracas: FUTURA } }), im("5", { status: "Indisponivel" }), im("6", { modalidade: "Venda Online" }),
    im("7", { modalidade: "Licitação Aberta" }),
  ], AGORA), ["1", "2", "3"]);
});

test("notaFicha separa a data da lista da data da ficha", () => {
  const n = notaFicha(true, "01/01/2027", "28/11/2026");
  assert.match(n, /Preço e modalidade conferidos na lista oficial da Caixa em 01\/01\/2027\./);
  assert.match(n, /ficha oficial da Caixa \(lida em 28\/11\/2026\)/);
  assert.match(notaFicha(false, "01/01/2027", null), /conferidos.*01\/01\/2027.*Matrícula/);
  assert.doesNotMatch(notaFicha(true, null, "28/11/2026"), /conferidos/);
});

test("diaBRT usa o dia de Brasilia", () => {
  assert.equal(diaBRT("2027-01-02T01:30:00+00:00"), "01/01/2027");
  assert.equal(diaBRT("lixo"), null);
});
