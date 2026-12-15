"""O robo nao resolve CAPTCHA da Caixa: o resolvedor fica desligado por padrao
e so volta se alguem configurar CAPTCHA_PROVIDER de proposito."""
import asyncio
import importlib

import pytest


def _recarregar(monkeypatch, valor=None):
    if valor is None:
        monkeypatch.delenv("CAPTCHA_PROVIDER", raising=False)
    else:
        monkeypatch.setenv("CAPTCHA_PROVIDER", valor)
    import config
    import captcha
    importlib.reload(config)
    return importlib.reload(captcha)


def test_resolvedor_desligado_por_padrao(monkeypatch):
    captcha = _recarregar(monkeypatch)
    assert captcha.CAPTCHA_PROVIDER == "nenhum"
    with pytest.raises(captcha.CaptchaError, match="desligado"):
        asyncio.run(captcha.solve_captcha("site-key", "https://venda-imoveis.caixa.gov.br/x"))


@pytest.mark.parametrize("valor", ["nenhum", "", "desligado", "NENHUM"])
def test_resolvedor_desligado_nao_chama_servico(monkeypatch, valor):
    captcha = _recarregar(monkeypatch, valor)

    async def nao_pode(*a, **k):  # qualquer chamada a servico externo falha o teste
        raise AssertionError("chamou servico de CAPTCHA")

    monkeypatch.setattr(captcha, "_solve_capsolver", nao_pode, raising=False)
    monkeypatch.setattr(captcha, "_solve_2captcha", nao_pode, raising=False)
    with pytest.raises(captcha.CaptchaError, match="desligado"):
        asyncio.run(captcha.solve_captcha("site-key", "https://venda-imoveis.caixa.gov.br/x"))
