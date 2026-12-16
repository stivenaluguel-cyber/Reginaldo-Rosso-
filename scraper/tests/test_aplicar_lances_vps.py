"""Gravacao no banco das datas enviadas pelo robo da VPS (sem banco de verdade)."""
import json

import pytest

import aplicar_lances_vps as ap


class CursorFalso:
    def __init__(self, linhas):
        self.linhas = linhas
        self.sql = []

    def execute(self, sql, params=None):
        self.sql.append((" ".join(sql.split()), params))

    def fetchall(self):
        return self.linhas


class ConexaoFalsa:
    def __init__(self, linhas):
        self.cur = CursorFalso(linhas)

    def cursor(self):
        return self.cur


class TestValidar:
    def test_arquivo_bom(self):
        dados = {"datas_fim": {"10214912": "17/12/2026 18:00", "8444427528276": "18/12/2026 10:30"}}
        assert ap.validar(dados) == dados["datas_fim"]

    @pytest.mark.parametrize("dados", [
        {},
        {"datas_fim": []},
        {"datas_fim": {"10214912; DROP TABLE x": "17/12/2026 18:00"}},
        {"datas_fim": {"10214912": "2026-12-17 18:00"}},
        {"datas_fim": {"10214912": "32/12/2026 18:00"}},
        {"datas_fim": {"10214912": 5}},
    ])
    def test_arquivo_fora_do_formato_para_tudo(self, dados):
        with pytest.raises(ValueError):
            ap.validar(dados)

    def test_limite_de_itens(self):
        dados = {"datas_fim": {str(10000 + i): "17/12/2026 18:00" for i in range(ap.MAX_ITENS + 1)}}
        with pytest.raises(ValueError):
            ap.validar(dados)


def test_grava_so_o_que_mudou_e_existe_no_banco():
    conn = ConexaoFalsa([("1001", None), ("1002", "17/12/2026 18:00"), ("1003", "17/12/2026 18:00")])
    datas = {"1001": "18/12/2026 18:00", "1002": "17/12/2026 18:00", "1003": "17/12/2026 18:05",
             "9999": "17/12/2026 18:00"}
    mudancas = ap.aplicar(conn, datas)
    assert mudancas == [("1001", None, "18/12/2026 18:00"), ("1003", "17/12/2026 18:00", "17/12/2026 18:05")]
    selects = [s for s in conn.cur.sql if s[0].startswith("SELECT")]
    updates = [s for s in conn.cur.sql if s[0].startswith("UPDATE")]
    assert len(selects) == 1 and "modalidade = 'Venda Online'" in selects[0][0]
    assert selects[0][1] == (["1001", "1002", "1003", "9999"],)
    assert [u[1] for u in updates] == [("18/12/2026 18:00", "1001"), ("17/12/2026 18:05", "1003")]
    assert all("modalidade = 'Venda Online'" in u[0] for u in updates)


def test_nada_para_gravar():
    conn = ConexaoFalsa([])
    assert ap.aplicar(conn, {}) == []
    assert conn.cur.sql == []


def test_sem_arquivo_nao_toca_no_banco(tmp_path, monkeypatch):
    saida = tmp_path / "github_output"
    monkeypatch.setenv("GITHUB_OUTPUT", str(saida))
    assert ap.main([str(tmp_path / "nao-existe.json")]) == 0
    assert saida.read_text() == "mudancas=false\n"


def test_main_grava_e_avisa_o_workflow(tmp_path, monkeypatch):
    import contextlib
    import db

    arq = tmp_path / "datas-fim.json"
    arq.write_text(json.dumps({"datas_fim": {"10214912": "18/12/2026 18:00"}}), encoding="utf-8")
    conn = ConexaoFalsa([("10214912", None)])
    monkeypatch.setattr(db, "get_connection", contextlib.contextmanager(lambda: (yield conn)))
    saida = tmp_path / "github_output"
    monkeypatch.setenv("GITHUB_OUTPUT", str(saida))
    assert ap.main([str(arq)]) == 0
    assert saida.read_text() == "mudancas=true\ngravadas=1\n"
