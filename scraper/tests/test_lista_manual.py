"""Passo do workflow lista-manual.yml que confere e arruma listas-manuais/.
Sem rede e sem banco."""
import pytest

import etapa1_csv as e1
import lista_manual as lm
from test_lista_local import HOJE, _lista


@pytest.fixture
def pasta(tmp_path, monkeypatch):
    monkeypatch.setattr(e1, "ESTADOS", ["RS", "SC"])
    return tmp_path


def test_verificar_espera_a_uf_que_falta(pasta, tmp_path_factory):
    out = tmp_path_factory.mktemp("o") / "out"
    (pasta / "Lista_imoveis_RS (2).csv").write_bytes(_lista("RS", 90))
    assert lm.verificar(pasta, HOJE, out) is False
    assert out.read_text() == "pronto=false\n"


def test_verificar_libera_com_as_duas_ufs(pasta, tmp_path_factory):
    out = tmp_path_factory.mktemp("o") / "out"
    (pasta / "Lista_imoveis_RS (2).csv").write_bytes(_lista("RS", 90))
    (pasta / "Lista_imoveis_SC.csv").write_bytes(_lista("SC", 85))
    assert lm.verificar(pasta, HOJE, out) is True
    assert out.read_text() == "pronto=true\n"


def test_organizar_deixa_um_arquivo_por_uf_com_nome_fixo(pasta):
    nova_rs = _lista("RS", 90, "02/12/2026")
    (pasta / "Lista_imoveis_RS.csv").write_bytes(_lista("RS", 95, "20/11/2026"))
    (pasta / "Lista_imoveis_RS (2).csv").write_bytes(nova_rs)
    (pasta / "Lista_imoveis_SC.csv").write_bytes(_lista("SC", 85))
    (pasta / "lixo.csv").write_bytes(b"<html>captcha</html>" * 5)
    (pasta / "LEIA-ME.md").write_text("fica")
    lm.organizar(pasta, HOJE)
    assert sorted(p.name for p in pasta.iterdir()) == [
        "LEIA-ME.md", "Lista_imoveis_RS.csv", "Lista_imoveis_SC.csv"]
    assert (pasta / "Lista_imoveis_RS.csv").read_bytes() == nova_rs


def test_organizar_nao_mexe_se_falta_uf(pasta):
    (pasta / "Lista_imoveis_RS (2).csv").write_bytes(_lista("RS", 90))
    with pytest.raises(RuntimeError, match="SC"):
        lm.organizar(pasta, HOJE)
    assert [p.name for p in pasta.iterdir()] == ["Lista_imoveis_RS (2).csv"]
