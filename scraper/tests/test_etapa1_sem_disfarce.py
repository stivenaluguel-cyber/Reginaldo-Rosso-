"""Etapa 1 sem disfarce (regra do dono, 15/12/2026).

Sem a lista da VPS, a etapa 1 faz 1 pedido honesto por UF: robo
identificado, sem cabecalho de navegador, sem Referer, sem proxy e sem
navegador camuflado. No primeiro 403/429/CAPTCHA para tudo, sem repetir e
sem trocar de estrategia.
"""
import asyncio
import inspect
from datetime import datetime
from types import SimpleNamespace

import pytest

import config
import etapa1_csv as e1

CABECALHO = (" N do imovel;UF;Cidade;Bairro;Endereco;Preco;Valor de avaliacao;"
             "Desconto;Financiamento;Descricao;Modalidade de venda;Link de acesso")
HTML_RADWARE = (b"<head><title>Radware Bot Manager CAPTCHA</title>"
                b'<script>var __uzdbm_1 = "x";</script></head>')


def _lista(uf, n):
    base = 8000000000000 if uf == "RS" else 8100000000000
    gerada = datetime.now().strftime("%d/%m/%Y")
    linhas = [f"Lista de Imoveis da Caixa;;Data de geracao:;{gerada};;;;;;", "", CABECALHO]
    linhas += [f" {base + i};{uf};PORTO ALEGRE;CENTRO;RUA X;100.000,00;200.000,00;50.0;Nao;Casa;Venda Online;http://x"
               for i in range(n)]
    return "\r\n".join(linhas).encode("latin-1")


class _Resp:
    def __init__(self, status, content=b"", ctype="text/csv"):
        self.status_code = status
        self.content = content
        self.headers = {"content-type": ctype}


class _Cliente:
    """Substitui httpx.AsyncClient: uma resposta pronta por UF, anota os GETs."""

    def __init__(self, por_uf):
        self.por_uf = por_uf
        self.chamadas = []
        self.kwargs = None

    def __call__(self, **kwargs):
        self.kwargs = kwargs
        return self

    async def __aenter__(self):
        return self

    async def __aexit__(self, *exc):
        return False

    async def get(self, url, headers=None):
        self.chamadas.append((url, headers or {}))
        uf = url.rsplit("_", 1)[-1].split(".")[0]
        return self.por_uf[uf]


@pytest.fixture
def sem_lista_local(monkeypatch):
    monkeypatch.delenv("CSV_LOCAL_DIR", raising=False)
    monkeypatch.delenv("LIBERAR_QUEDA", raising=False)
    monkeypatch.setattr(e1, "ESTADOS", ["RS", "SC"])
    monkeypatch.setattr(e1, "ESTADOS_PRIORIDADE", ["RS", "SC"], raising=False)
    monkeypatch.setattr(e1, "PAUSA_ENTRE_UFS_S", 0)
    monkeypatch.setattr(e1, "_ler_snapshot_anterior", lambda: {})
    monkeypatch.setattr(e1, "_persistir_snapshot_csv_oficial", lambda *a, **k: None)
    monkeypatch.setattr(e1, "_persistir_paridade", lambda *a, **k: None)
    banco = SimpleNamespace(
        init_db=lambda: None,
        get_ids_by_uf=lambda ufs: set(),
        limpar_suspeita=lambda ids: None,
        reativar_disponiveis=lambda ids: None,
        marcar_suspeitos=lambda ids: None,
        upsert_imoveis_bulk=lambda imoveis: None,
        upsert_imovel=lambda im: None,
        update_csv_parsed_bulk=lambda imoveis: None,
    )
    monkeypatch.setattr(e1, "db", banco)


def _usar(monkeypatch, por_uf):
    cliente = _Cliente(por_uf)
    monkeypatch.setattr(e1.httpx, "AsyncClient", cliente)
    return cliente


# --- identificacao honesta ---------------------------------------------------

def test_cabecalhos_da_lista_sao_de_robo_identificado():
    h = e1.CSV_HEADERS
    assert h["User-Agent"] == config.USER_AGENT_ROBO
    proibidos = {"referer", "sec-ch-ua", "sec-ch-ua-mobile", "sec-ch-ua-platform",
                 "sec-fetch-dest", "sec-fetch-mode", "sec-fetch-site", "sec-fetch-user",
                 "upgrade-insecure-requests", "cookie"}
    assert not proibidos & {k.lower() for k in h}


def test_etapa1_nao_tem_navegador_camuflado_curl_nem_proxy():
    fonte = inspect.getsource(e1)
    for proibido in ("webdriver", "AutomationControlled", "playwright", "Chrome/",
                     "PROXY_URL", "subprocess", "_criar_contexto", "--cookie"):
        assert proibido not in fonte, proibido


# --- comportamento -----------------------------------------------------------

def test_lista_boa_nas_duas_ufs_com_um_pedido_cada(monkeypatch, sem_lista_local):
    cliente = _usar(monkeypatch, {"RS": _Resp(200, _lista("RS", 12)),
                                  "SC": _Resp(200, _lista("SC", 11))})

    resultado = asyncio.run(e1._executar())

    assert sorted(resultado["estados_ok"]) == ["RS", "SC"]
    assert resultado["total_csv"] == 23
    assert len(cliente.chamadas) == 2
    assert "proxies" not in cliente.kwargs and "proxy" not in cliente.kwargs


@pytest.mark.parametrize("resposta", [
    _Resp(403, b"Forbidden", "text/html"),
    _Resp(429, b"", "text/plain"),
    _Resp(200, HTML_RADWARE, "text/html; charset=utf-8"),
    _Resp(200, b"<html><body>manutencao</body></html>", "text/html"),
])
def test_bloqueio_na_primeira_uf_para_sem_pedir_a_segunda(monkeypatch, sem_lista_local, resposta):
    cliente = _usar(monkeypatch, {"RS": resposta, "SC": _Resp(200, _lista("SC", 11))})

    resultado = asyncio.run(e1._executar())

    assert len(cliente.chamadas) == 1  # SC nem e pedido; RS nao e repetido
    assert resultado["estados_ok"] == []
    assert sorted(resultado["estados_falha"]) == ["RS", "SC"]


def test_bloqueio_na_segunda_uf_mantem_a_primeira(monkeypatch, sem_lista_local):
    cliente = _usar(monkeypatch, {"RS": _Resp(200, _lista("RS", 12)),
                                  "SC": _Resp(403, b"", "text/html")})

    resultado = asyncio.run(e1._executar())

    assert len(cliente.chamadas) == 2
    assert resultado["estados_ok"] == ["RS"]
    assert resultado["estados_falha"] == ["SC"]
