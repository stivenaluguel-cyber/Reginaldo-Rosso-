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


# ---------- Upload simples pelo site do GitHub (15/12/2026) ----------
# O navegador salva "Lista_imoveis_RS (2).csv" e o dono sobe o arquivo como
# veio: a UF sai do conteudo, e vale a lista mais nova de cada UF.

@pytest.fixture
def vazia(tmp_path, monkeypatch):
    monkeypatch.setenv("CSV_LOCAL_DIR", str(tmp_path))
    monkeypatch.delenv("LIBERAR_QUEDA", raising=False)
    anterior = {uf: {str(8000000000000 + i) for i in range(100)} for uf in ("RS", "SC")}
    monkeypatch.setattr(e1, "_ler_snapshot_anterior", lambda: anterior)
    monkeypatch.setattr(e1, "ESTADOS", ["RS", "SC"])
    return tmp_path


def test_nome_do_arquivo_nao_importa(vazia):
    (vazia / "Lista_imoveis_RS (2).csv").write_bytes(_lista("RS", 90))
    (vazia / "baixado.CSV").write_bytes(_lista("SC", 85))
    listas = e1._ler_listas_locais(HOJE)
    assert {uf: len(v) for uf, v in listas.items()} == {"RS": 90, "SC": 85}


def test_vale_a_lista_mais_nova_de_cada_uf(vazia):
    (vazia / "Lista_imoveis_RS.csv").write_bytes(_lista("RS", 95, "20/11/2026"))
    (vazia / "Lista_imoveis_RS (2).csv").write_bytes(_lista("RS", 90, "02/12/2026"))
    (vazia / "Lista_imoveis_SC.csv").write_bytes(_lista("SC", 85))
    escolhidas, faltando, _ = e1._escolher_listas_locais(vazia, HOJE)
    assert faltando == {}
    assert escolhidas["RS"][0].name == "Lista_imoveis_RS (2).csv"
    assert len(escolhidas["RS"][1]) == 90


def test_pagina_de_captcha_nao_atrapalha_se_ha_lista_boa(vazia):
    (vazia / "Lista_imoveis_RS.csv").write_bytes(_lista("RS", 90))
    (vazia / "Lista_imoveis_SC.csv").write_bytes(_lista("SC", 85))
    (vazia / "Lista_imoveis_SC (3).csv").write_bytes(b"<html><body>captcha</body></html>" * 5)
    escolhidas, faltando, ignorados = e1._escolher_listas_locais(vazia, HOJE)
    assert set(escolhidas) == {"RS", "SC"} and faltando == {}
    assert any("CAPTCHA" in m and "(3)" in m for m in ignorados)


def test_aponta_a_uf_que_falta_sem_abortar(vazia):
    (vazia / "Lista_imoveis_RS.csv").write_bytes(_lista("RS", 90))
    (vazia / "Lista_imoveis_SC.csv").write_bytes(_lista("SC", 85, "20/11/2026"))
    escolhidas, faltando, _ = e1._escolher_listas_locais(vazia, HOJE)
    assert set(escolhidas) == {"RS"}
    assert "20/11/2026" in faltando["SC"] and "dias" in faltando["SC"]


def test_uf_fora_do_foco_e_ignorada(vazia):
    (vazia / "Lista_imoveis_RS.csv").write_bytes(_lista("RS", 90))
    (vazia / "Lista_imoveis_SC.csv").write_bytes(_lista("SC", 85))
    (vazia / "Lista_imoveis_SP.csv").write_bytes(_lista("SP", 50))
    escolhidas, faltando, ignorados = e1._escolher_listas_locais(vazia, HOJE)
    assert set(escolhidas) == {"RS", "SC"} and faltando == {}
    assert any("SP" in m for m in ignorados)


def test_lista_do_futuro_nao_vale(vazia):
    (vazia / "Lista_imoveis_RS.csv").write_bytes(_lista("RS", 90, "09/12/2026"))
    (vazia / "Lista_imoveis_SC.csv").write_bytes(_lista("SC", 85))
    _, faltando, _ = e1._escolher_listas_locais(vazia, HOJE)
    assert set(faltando) == {"RS"}
