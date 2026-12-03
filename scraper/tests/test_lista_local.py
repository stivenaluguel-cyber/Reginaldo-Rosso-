"""Leitura de lista baixada a mao (contingencia). Sem rede e sem banco."""
from datetime import date

import pytest

import etapa1_csv as e1

CABECALHO = (" N do imovel;UF;Cidade;Bairro;Endereco;Preco;Valor de avaliacao;"
             "Desconto;Financiamento;Descricao;Modalidade de venda;Link de acesso")


def _lista(uf, n, gerada="02/12/2026"):
    linhas = [f"Lista de Imoveis da Caixa;;Data de geracao:;{gerada};;;;;;", "", CABECALHO]
    linhas += [f" {8000000000000 + i};{uf};PORTO ALEGRE;CENTRO;RUA X;100.000,00;200.000,00;50.0;Nao;Casa;Venda Online;http://x"
               for i in range(n)]
    return "\r\n".join(linhas).encode("latin-1")


@pytest.fixture
def pasta(tmp_path, monkeypatch):
    (tmp_path / "Lista_imoveis_RS.csv").write_bytes(_lista("RS", 90))
    (tmp_path / "Lista_imoveis_SC.csv").write_bytes(_lista("SC", 79))
    monkeypatch.setenv("CSV_LOCAL_DIR", str(tmp_path))
    monkeypatch.delenv("LIBERAR_QUEDA", raising=False)
    anterior = {uf: {str(8000000000000 + i) for i in range(100)} for uf in ("RS", "SC")}
    monkeypatch.setattr(e1, "_ler_snapshot_anterior", lambda: anterior)
    monkeypatch.setattr(e1, "ESTADOS", ["RS", "SC"])
    return tmp_path


HOJE = date(2026, 12, 3)


def test_sem_a_variavel_nao_le_nada(monkeypatch):
    monkeypatch.delenv("CSV_LOCAL_DIR", raising=False)
    assert e1._ler_listas_locais() == {}


def test_queda_sem_liberacao_aborta(pasta):
    with pytest.raises(RuntimeError, match="LIBERAR_QUEDA=SC:79"):
        e1._ler_listas_locais(HOJE)


def test_liberacao_vale_so_para_a_contagem_exata(pasta, monkeypatch):
    monkeypatch.setenv("LIBERAR_QUEDA", "SC:78")
    with pytest.raises(RuntimeError):
        e1._ler_listas_locais(HOJE)
    monkeypatch.setenv("LIBERAR_QUEDA", "SC:79")
    listas = e1._ler_listas_locais(HOJE)
    assert {uf: len(v) for uf, v in listas.items()} == {"RS": 90, "SC": 79}
    assert listas["SC"][0]["preco_minimo"] == 100000.0


def test_liberacao_ignorada_fora_do_modo_local(monkeypatch):
    monkeypatch.delenv("CSV_LOCAL_DIR", raising=False)
    monkeypatch.setenv("LIBERAR_QUEDA", "SC:79")
    assert e1._queda_liberada("SC", 79) is False


@pytest.mark.parametrize("conteudo, motivo", [
    (_lista("SC", 95, "20/11/2026"), "dias"),
    (b"<html><body>captcha</body></html>" * 5, "CAPTCHA"),
])
def test_lista_velha_ou_pagina_aborta(pasta, conteudo, motivo):
    (pasta / "Lista_imoveis_SC.csv").write_bytes(conteudo)
    with pytest.raises(RuntimeError, match=motivo):
        e1._ler_listas_locais(HOJE)
