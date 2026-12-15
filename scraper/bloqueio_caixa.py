"""Sinais de bloqueio do site da Caixa, num lugar so.

Regra do dono (15/12/2026): nada de burlar anti-robo. Os robos se
identificam (config.USER_AGENT_ROBO), fazem o pedido e, se a Caixa
responder 403/429 ou mostrar CAPTCHA, param na hora: nao resolvem o
CAPTCHA, nao repetem e nao trocam de estrategia.

Usado por etapa1_csv.py, etapa2_scraper.py e sonda_lance_venda_online.py.
"""

# Status HTTP que contam como "a Caixa barrou o robo".
STATUS_BLOQUEIO = (403, 429)

# Marcas da pagina de CAPTCHA do Radware Bot Manager (vista nos logs do
# GitHub em 15/12/2026) e do widget de CAPTCHA. A pagina de detalhe normal
# nao tem nenhuma: ate 28/11 os runs liam 40 imoveis por vez sem nenhum
# elemento [data-sitekey] na pagina.
MARCAS_CAPTCHA = (
    "radware bot manager",
    "__uzdbm",
    "perfdrive",
    "data-sitekey",
)


def sinal_captcha(html):
    """Devolve a marca de CAPTCHA/anti-robo achada no texto, ou None."""
    if isinstance(html, (bytes, bytearray)):
        html = bytes(html[:20000]).decode("latin-1", errors="replace")
    if not isinstance(html, str) or not html:
        return None
    h = html.lower()
    for marca in MARCAS_CAPTCHA:
        if marca in h:
            return marca
    return None


def motivo_bloqueio(status_code, conteudo=None, content_type=""):
    """Motivo do bloqueio numa resposta (403/429 ou CAPTCHA no HTML), ou None.

    O conteudo so e lido quando vem como HTML: um PDF ou CSV de verdade
    nunca e confundido com pagina de CAPTCHA.
    """
    if status_code in STATUS_BLOQUEIO:
        return f"HTTP {status_code}"
    if "html" in (content_type or "").lower():
        marca = sinal_captcha(conteudo)
        if marca:
            return f"CAPTCHA ({marca})"
    return None
