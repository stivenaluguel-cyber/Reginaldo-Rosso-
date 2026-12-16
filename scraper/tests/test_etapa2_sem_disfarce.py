"""Etapa 2 sem disfarce (regra do dono, 15/12/2026).

O robo se identifica como robo, abre a Caixa com o Chromium comum (sem
plugin de camuflagem nem flag que esconde a automacao) e, se a Caixa
bloquear (403/429 ou CAPTCHA), para o lote na hora: nao chama resolvedor
de CAPTCHA e nao repete contra a pagina bloqueada.
"""
import asyncio
import inspect
from unittest.mock import AsyncMock, MagicMock

import pytest

import config
import etapa2_scraper as e2

HTML_RADWARE = (
    "<head><title>Radware Bot Manager CAPTCHA</title>"
    '<script>window.SSJSInternal = 48397; var __uzdbm_1 = "x";</script></head>'
)
HTML_DETALHE_NORMAL = "<html><body><h1>Detalhe do imovel</h1><p>Casa 2 quartos</p></body></html>"


@pytest.fixture(autouse=True)
def _reset_rate_limit():
    e2.RATE_LIMIT_ATIVO = False
    yield
    e2.RATE_LIMIT_ATIVO = False


class _Resp:
    def __init__(self, status, ctype="text/html", text=""):
        self.status_code = status
        self.headers = {"content-type": ctype}
        self.text = text
        self.content = text.encode()


class _ClienteHttp:
    """Substitui httpx.Client: devolve respostas prontas e anota cada GET."""

    def __init__(self, respostas):
        self.respostas = list(respostas)
        self.chamadas = []

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False

    def get(self, url, headers=None):
        self.chamadas.append((url, headers or {}))
        return self.respostas.pop(0)


class _ClienteHttpAsync:
    """Substitui httpx.AsyncClient: sempre devolve o mesmo status."""

    def __init__(self, status):
        self.status = status
        self.chamadas = []

    async def __aenter__(self):
        return self

    async def __aexit__(self, *exc):
        return False

    async def get(self, url, headers=None):
        self.chamadas.append((url, headers or {}))
        return _Resp(self.status)


def _mock_browser(html=HTML_DETALHE_NORMAL):
    page = AsyncMock()
    page.on = MagicMock()  # page.on(...) e sync
    page.content = AsyncMock(return_value=html)
    context = AsyncMock()
    context.new_page = AsyncMock(return_value=page)
    browser = AsyncMock()
    browser.new_context = AsyncMock(return_value=context)
    return browser, context, page


def _proibir_navegador(monkeypatch):
    def proibido(*a, **k):
        raise AssertionError("abriu o navegador depois do bloqueio")

    monkeypatch.setattr(e2, "async_playwright", proibido)


# --- identificacao honesta ---------------------------------------------------

def test_user_agent_do_robo_se_identifica_e_nao_imita_navegador():
    ua = config.USER_AGENT_ROBO
    assert ua.startswith("ReginaldoRossoBot/")
    assert "reginaldorosso.com.br" in ua
    for disfarce in ("Mozilla", "Chrome/", "Safari/", "AppleWebKit", "Gecko"):
        assert disfarce not in ua


def test_etapa2_nao_importa_camuflagem_nem_resolvedor_de_captcha():
    fonte = inspect.getsource(e2)
    for proibido in ("playwright_stealth", "stealth_async", "AutomationControlled",
                     "solve_captcha", "inject_captcha_token"):
        assert proibido not in fonte, proibido
    assert not hasattr(e2, "USER_AGENT")  # so USER_AGENT_ROBO
    assert not hasattr(e2, "_handle_captcha")


def test_resolvedor_de_captcha_nao_existe_mais():
    """Regra do dono (15/12/2026): o robo nao resolve CAPTCHA. O modulo e a
    dependencia foram apagados em 16/12/2026; este teste impede a volta."""
    import importlib.util
    from pathlib import Path

    assert importlib.util.find_spec("captcha") is None
    reqs = (Path(__file__).resolve().parents[1] / "requirements.txt").read_text().lower()
    for pacote in ("capsolver", "2captcha", "anticaptcha"):
        assert pacote not in reqs, pacote


def test_navegador_abre_sem_flag_de_camuflagem_e_com_ua_do_robo(monkeypatch):
    browser, context, page = _mock_browser()
    pw = MagicMock()
    pw.chromium.launch = AsyncMock(return_value=browser)
    pw.stop = AsyncMock()
    starter = MagicMock()
    starter.start = AsyncMock(return_value=pw)
    monkeypatch.setattr(e2, "async_playwright", lambda: starter)
    monkeypatch.setattr(e2, "_baixar_pdf_determinisitco", lambda numero, uf: None)

    async def _extrair(pg, numero_imovel):
        return {"descricao": "Casa"}

    monkeypatch.setattr(e2, "_extrair_dados_playwright", _extrair)
    monkeypatch.setattr(e2, "_capturar_pdf_playwright", AsyncMock(return_value=None))

    resultado = asyncio.run(e2.scrape_imovel("111", uf="RS"))

    assert resultado is not None and resultado["descricao"] == "Casa"
    args = pw.chromium.launch.await_args.kwargs["args"]
    assert not any("AutomationControlled" in a for a in args)
    assert browser.new_context.await_args.kwargs["user_agent"] == config.USER_AGENT_ROBO
    assert e2.RATE_LIMIT_ATIVO is False


# --- PDF bloqueado: para antes de abrir o navegador --------------------------

@pytest.mark.parametrize("status", [403, 429])
def test_pdf_403_ou_429_para_sem_tentar_edital_nem_navegador(monkeypatch, status):
    cliente = _ClienteHttp([_Resp(status)])
    monkeypatch.setattr(e2.httpx, "Client", lambda **kw: cliente)
    _proibir_navegador(monkeypatch)
    browser, context, page = _mock_browser()

    resultado = asyncio.run(e2.scrape_imovel("222", uf="RS", browser=browser))

    assert resultado is None
    assert e2.RATE_LIMIT_ATIVO is True
    assert len(cliente.chamadas) == 1  # nao tenta o edital depois do bloqueio
    browser.new_context.assert_not_awaited()
    _, headers = cliente.chamadas[0]
    assert headers["User-Agent"] == config.USER_AGENT_ROBO
    assert "Referer" not in headers


def test_pdf_com_pagina_de_captcha_radware_conta_como_bloqueio(monkeypatch):
    cliente = _ClienteHttp([_Resp(200, "text/html; charset=utf-8", HTML_RADWARE)])
    monkeypatch.setattr(e2.httpx, "Client", lambda **kw: cliente)
    browser, context, page = _mock_browser()

    resultado = asyncio.run(e2.scrape_imovel("333", uf="SC", browser=browser))

    assert resultado is None
    assert e2.RATE_LIMIT_ATIVO is True
    assert len(cliente.chamadas) == 1
    browser.new_context.assert_not_awaited()


def test_pdf_404_nao_e_bloqueio_e_segue_para_o_edital(monkeypatch):
    cliente = _ClienteHttp([_Resp(404), _Resp(404)])
    monkeypatch.setattr(e2.httpx, "Client", lambda **kw: cliente)

    assert e2._baixar_pdf_determinisitco("444", "RS") is None
    assert len(cliente.chamadas) == 2
    assert e2.RATE_LIMIT_ATIVO is False


# --- pagina de detalhe com CAPTCHA: para, nao resolve, nao repete -------------

def test_captcha_na_pagina_de_detalhe_para_o_lote_sem_resolver(monkeypatch):
    browser, context, page = _mock_browser(html=HTML_RADWARE)
    monkeypatch.setattr(e2, "_baixar_pdf_determinisitco", lambda numero, uf: None)
    extrair = AsyncMock(side_effect=AssertionError("leu pagina de CAPTCHA como imovel"))
    monkeypatch.setattr(e2, "_extrair_dados_playwright", extrair)

    resultado = asyncio.run(e2.scrape_imovel("555", uf="RS", browser=browser))

    assert resultado is None
    assert e2.RATE_LIMIT_ATIVO is True
    assert browser.new_context.await_count == 1  # uma tentativa so
    extrair.assert_not_awaited()


def test_elemento_data_sitekey_conta_como_captcha():
    assert e2._sinal_captcha('<div class="x" data-sitekey="abc"></div>') == "data-sitekey"
    assert e2._sinal_captcha(HTML_RADWARE) == "radware bot manager"
    assert e2._sinal_captcha(HTML_DETALHE_NORMAL) is None
    assert e2._sinal_captcha(None) is None


def test_lote_seguinte_nao_chama_a_caixa_depois_do_bloqueio(monkeypatch):
    cliente = _ClienteHttp([])
    monkeypatch.setattr(e2.httpx, "Client", lambda **kw: cliente)
    _proibir_navegador(monkeypatch)
    e2.RATE_LIMIT_ATIVO = True

    assert asyncio.run(e2.scrape_imovel("666", uf="RS")) is None
    assert cliente.chamadas == []  # nem o PDF e pedido


# --- download de matriculas em massa ------------------------------------------

def test_matriculas_em_massa_param_no_primeiro_bloqueio(monkeypatch):
    cliente = _ClienteHttpAsync(403)
    monkeypatch.setattr(e2.httpx, "AsyncClient", lambda **kw: cliente)
    monkeypatch.setattr(e2, "upload_bytes", MagicMock(side_effect=AssertionError("upload")))
    pares = [(str(n), "RS") for n in range(1, 6)]

    ok, falhas = asyncio.run(e2.baixar_matriculas_em_massa(pares, concurrency=1))

    assert ok == 0
    assert e2.RATE_LIMIT_ATIVO is True
    assert len(cliente.chamadas) == 1  # os outros 4 nem chegam a pedir
    assert cliente.chamadas[0][1]["User-Agent"] == config.USER_AGENT_ROBO
