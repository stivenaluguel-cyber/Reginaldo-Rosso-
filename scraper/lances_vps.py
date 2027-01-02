"""Robo de lances da VPS: datas da Venda Online e dos leiloes SFI da Caixa.

Por que na VPS: desde 28/11/2026 a Caixa bloqueia os servidores do GitHub
(HTTP 403). Da VPS, o mesmo pedido identificado recebe a pagina normal, e a
data de encerramento ja vem no HTML, no script do contador
(carregaContador -> strLista). Por isso aqui nao tem navegador.

Regra do dono (15/12/2026): o robo se identifica, nao usa disfarce, faz um
pedido por vez com pausa e para no primeiro bloqueio (403/429/CAPTCHA), sem
repetir e sem trocar de estrategia.

Modos:
  descoberta  1x por dia. Le a lista RS/SC que o robo da lista ja baixou e
              abre a pagina de cada imovel de Venda Online sem data futura
              conhecida. A Caixa so mostra a data nas ~48 h finais, entao uma
              volta por dia pega todos com folga.
              Depois le a ficha dos leiloes SFI listados em
              lances-vps/leiloes-sem-data.json (o gerador do site escreve essa
              lista) e guarda data e valor minimo do 1o e do 2o leilao. Venda
              Online e leiloes dividem o mesmo limite diario de paginas, entao
              uma fila grande e lida em mais de um dia.
  reta-final  A cada 2 h. Abre de novo so quem encerra nas proximas 4 h,
              para pegar prorrogacao.

Saida: lances-vps/datas-fim.json no repositorio ("datas_fim" da Venda Online
e "pracas" dos leiloes). Este robo nao acessa o banco: o workflow
lances-vps.yml grava datas_fim, e o gerar-imoveis.js le pracas do arquivo.

So usa a biblioteca padrao do Python: a VPS nao precisa de pip.
Codigos de saida: 0 ok, 2 a Caixa bloqueou (o que ja tinha lido fica salvo),
3 sem lista RS/SC para ler.
"""
import argparse
import html as html_lib
import json
import os
import re
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from bloqueio_caixa import motivo_bloqueio  # noqa: E402

USER_AGENT = (
    "ReginaldoRossoBot/1.0 (+https://reginaldorosso.com.br; "
    "datas da Venda Online e dos leiloes RS e SC; corretor credenciado)"
)
URL_DETALHE = os.getenv(
    "LANCES_URL_DETALHE",
    "https://venda-imoveis.caixa.gov.br/sistema/detalhe-imovel.asp?hdnimovel={}",
)
TZ_BRT = timezone(timedelta(hours=-3))
FORMATO = "%d/%m/%Y %H:%M"
MODALIDADE = "Venda Online"
MODALIDADE_LEILAO = "Leilão SFI"  # a lista traz "Leilão SFI - Edital Único"
FILA_LEILOES = "leiloes-sem-data.json"
# Ficha de leilao lida ha menos que isso nao e reaberta (ex.: veio sem data).
RELER_LEILAO = timedelta(days=7)
# As primeiras N fichas de leilao vieram todas sem data: a pagina deve ter
# mudado de formato. Para e nao marca nenhuma como lida.
LEILOES_SEM_DATA_PARA_PARAR = 10
UFS = ("RS", "SC")
JANELA_RETA_FINAL = timedelta(hours=4)
GUARDAR_ENCERRADOS = timedelta(days=2)
MAXIMO_PADRAO = {"descoberta": 250, "reta-final": 20}
ERROS_DE_REDE_SEGUIDOS = 3

# Na pagina: strLista: ("1@@" + "17/12/2026 18:00:00" + "||" + "0,00").
# Antes das ~48 h finais a Caixa manda a data vazia: ("1@@" + "" + ...).
_RE_CONTADOR = re.compile(
    r'strLista\s*:\s*\(\s*"[^"]*"\s*\+\s*"(\d{2}/\d{2}/\d{4}) (\d{2}:\d{2})(?::\d{2})?"'
)


def extrair_data_fim(html):
    """Data de encerramento ("DD/MM/AAAA HH:MM") lida do contador, ou None."""
    if not html:
        return None
    m = _RE_CONTADOR.search(html)
    if not m:
        return None
    texto = f"{m.group(1)} {m.group(2)}"
    try:
        datetime.strptime(texto, FORMATO)
    except ValueError:
        return None
    return texto


def tem_contador(html):
    """A pagina de detalhe veio completa (com o script do contador)?"""
    return bool(html) and "strLista" in html


# Ficha do leilao SFI: "Data do 1º Leilão - 13/07/2026 - 10h00" e
# "Valor mínimo de venda 2º Leilão: R$ 212.345,67" (mesmos formatos do
# parsePracas em gerar-imoveis.js).
_ORDEM = r"([12])\s*[ºo°]?\s*leil[ãa]o"
_RE_PRACA_DATA = re.compile(
    r"data\s+(?:do\s+)?" + _ORDEM + r"\s*[-–:]?\s*(\d{2}/\d{2}/\d{4})"
    r"(?:\s*[-–,]?\s*(?:[àa]s\s*)?(\d{1,2})\s*[h:]\s*(\d{2})?)?",
    re.IGNORECASE,
)
_RE_PRACA_VALOR = re.compile(
    r"valor\s+m[íi]nimo\s+de\s+venda\s+(?:do\s+)?" + _ORDEM + r"\s*:?\s*R\$\s*([\d.]+,\d{2})",
    re.IGNORECASE,
)


def texto_da_pagina(html):
    """Texto visivel do HTML, numa linha so."""
    t = re.sub(r"(?is)<(script|style)\b.*?</\1\s*>", " ", html or "")
    t = html_lib.unescape(re.sub(r"<[^>]*>", " ", t))
    return re.sub(r"[\s\xa0]+", " ", t).strip()


def extrair_pracas(html):
    """{"primeira": {data, hora, valor}, "segunda": {...}} da ficha, ou None sem data."""
    texto = texto_da_pagina(html)
    pracas = {"1": {}, "2": {}}
    for m in _RE_PRACA_DATA.finditer(texto):
        p = pracas[m.group(1)]
        if "data" in p:
            continue
        try:
            datetime.strptime(m.group(2), "%d/%m/%Y")
        except ValueError:
            continue
        p["data"] = m.group(2)
        if m.group(3) and int(m.group(3)) < 24 and int(m.group(4) or 0) < 60:
            p["hora"] = f"{int(m.group(3)):02d}:{m.group(4) or '00'}"
    if not any("data" in p for p in pracas.values()):
        return None
    for m in _RE_PRACA_VALOR.finditer(texto):
        pracas[m.group(1)].setdefault("valor", float(m.group(2).replace(".", "").replace(",", ".")))
    saida = {"primeira": pracas["1"], "segunda": pracas["2"]}
    return {nome: p for nome, p in saida.items() if p}


def _como_data(texto):
    try:
        return datetime.strptime(texto, FORMATO).replace(tzinfo=TZ_BRT)
    except (TypeError, ValueError):
        return None


def ler_venda_online(pasta):
    """[(numero_imovel, uf)] da Venda Online em Lista_imoveis_RS.csv e _SC.csv."""
    return _ler_modalidade(pasta, lambda m: m == MODALIDADE)


def ler_leiloes(pasta):
    """[(numero_imovel, uf)] dos leiloes SFI nas mesmas listas."""
    return _ler_modalidade(pasta, lambda m: m.startswith(MODALIDADE_LEILAO))


def _ler_modalidade(pasta, aceita):
    saida, vistos = [], set()
    for uf in UFS:
        arq = Path(pasta) / f"Lista_imoveis_{uf}.csv"
        if not arq.is_file():
            continue
        i_id = i_mod = None
        for linha in arq.read_text(encoding="latin-1").splitlines():
            cols = [c.strip() for c in linha.split(";")]
            if i_id is None:
                baixo = [c.lower() for c in cols]
                ids = [i for i, c in enumerate(baixo) if "imóvel" in c or "imovel" in c]
                mods = [i for i, c in enumerate(baixo) if c.startswith("modalidade")]
                if ids and mods:
                    i_id, i_mod = ids[0], mods[0]
                continue
            if len(cols) <= max(i_id, i_mod):
                continue
            numero = cols[i_id]
            if aceita(cols[i_mod]) and numero.isdigit() and numero not in vistos:
                vistos.add(numero)
                saida.append((numero, uf))
    return saida


def candidatos(modo, imoveis, mapa, agora):
    """Numeros a visitar neste modo, na ordem de visita."""
    if modo == "descoberta":
        out = []
        for numero, _uf in imoveis:
            d = _como_data(mapa.get(numero))
            if d is None or d < agora:
                out.append(numero)
        return out
    na_lista = {n for n, _ in imoveis}
    limite = agora + JANELA_RETA_FINAL
    fila = []
    for numero, texto in mapa.items():
        if na_lista and numero not in na_lista:
            continue  # saiu da lista da Caixa: ja foi vendido ou retirado
        d = _como_data(texto)
        if d is not None and agora <= d <= limite:
            fila.append((d, numero))
    return [n for _, n in sorted(fila)]


def podar(mapa, agora):
    """Tira datas encerradas ha mais de 2 dias (e datas ilegiveis)."""
    corte = agora - GUARDAR_ENCERRADOS
    return {n: t for n, t in mapa.items() if (_como_data(t) or corte) > corte}


def buscar_pagina(numero, timeout=30):
    """(status, content_type, html) da pagina de detalhe, com o robo identificado."""
    req = urllib.request.Request(URL_DETALHE.format(numero), headers={"User-Agent": USER_AGENT})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            status, ctype, corpo = resp.status, resp.headers.get("Content-Type", ""), resp.read(500_000)
    except urllib.error.HTTPError as e:
        status = e.code
        ctype = e.headers.get("Content-Type", "") if e.headers else ""
        corpo = e.read(50_000)
    return status, ctype, corpo.decode("cp1252", errors="replace")


def rodar(modo, imoveis, mapa, agora, buscar=buscar_pagina, dormir=time.sleep,
          pausa=5.0, maximo=None, log=print):
    """Visita os candidatos, um por vez. Devolve (mapa_novo, resumo).

    Para no primeiro bloqueio (403/429/CAPTCHA) sem repetir o pedido.
    """
    if maximo is None:
        maximo = MAXIMO_PADRAO[modo]
    novo = dict(mapa)
    alvo = candidatos(modo, imoveis, mapa, agora)[:maximo]
    resumo = {"modo": modo, "candidatos": len(alvo), "visitados": 0, "com_data": 0,
              "sem_dados": 0, "erros": 0, "mudaram": [], "bloqueio": None}
    erros_seguidos = 0
    for i, numero in enumerate(alvo):
        if i:
            dormir(pausa)
        try:
            status, ctype, html = buscar(numero)
        except (OSError, ValueError) as e:  # rede caiu, timeout, URL ruim
            resumo["erros"] += 1
            erros_seguidos += 1
            log(f"{numero}: erro de rede ({e.__class__.__name__})")
            if erros_seguidos >= ERROS_DE_REDE_SEGUIDOS:
                log(f"{ERROS_DE_REDE_SEGUIDOS} erros de rede seguidos: parando.")
                break
            continue
        erros_seguidos = 0
        resumo["visitados"] += 1
        motivo = motivo_bloqueio(status, html, ctype)
        if motivo:
            resumo["bloqueio"] = f"{numero}: {motivo}"
            log(f"Caixa bloqueou o robo em {numero}: {motivo}. Parando sem repetir.")
            break
        if status != 200 or not tem_contador(html):
            resumo["sem_dados"] += 1
            continue
        data = extrair_data_fim(html)
        if not data:
            continue
        resumo["com_data"] += 1
        if novo.get(numero) != data:
            resumo["mudaram"].append((numero, novo.get(numero), data))
            log(f"{numero}: data de encerramento {novo.get(numero) or '-'} -> {data}")
            novo[numero] = data
    return podar(novo, agora), resumo


def candidatos_leilao(fila, na_lista, pracas, agora):
    """Leiloes da fila a abrir: ainda na lista da Caixa e nao lidos ha pouco."""
    lista = {n for n, _ in na_lista}
    out = []
    for numero in fila:
        if numero not in lista or numero in out:
            continue
        try:
            lido = datetime.strptime((pracas.get(numero) or {}).get("lido_em", ""), "%d/%m/%Y")
        except ValueError:
            lido = None
        if lido is None or agora - lido.replace(tzinfo=TZ_BRT) >= RELER_LEILAO:
            out.append(numero)
    return out


def rodar_leiloes(alvo, pracas, agora, buscar, dormir=time.sleep, pausa=5.0, log=print):
    """Le a ficha de cada leilao, um por vez, com as mesmas paradas de rodar().

    Devolve (pracas_novo, resumo).
    """
    novo = dict(pracas)
    resumo = {"candidatos": len(alvo), "visitados": 0, "com_data": 0, "sem_dados": 0,
              "erros": 0, "bloqueio": None, "formato_estranho": False}
    erros_seguidos = 0
    for numero in alvo:
        dormir(pausa)  # inclusive antes do primeiro: vem logo depois da Venda Online
        try:
            status, ctype, html = buscar(numero)
        except (OSError, ValueError) as e:
            resumo["erros"] += 1
            erros_seguidos += 1
            log(f"leilao {numero}: erro de rede ({e.__class__.__name__})")
            if erros_seguidos >= ERROS_DE_REDE_SEGUIDOS:
                log(f"{ERROS_DE_REDE_SEGUIDOS} erros de rede seguidos: parando.")
                break
            continue
        erros_seguidos = 0
        resumo["visitados"] += 1
        motivo = motivo_bloqueio(status, html, ctype)
        if motivo:
            resumo["bloqueio"] = f"{numero}: {motivo}"
            log(f"Caixa bloqueou o robo no leilao {numero}: {motivo}. Parando sem repetir.")
            break
        achado = extrair_pracas(html) if status == 200 else None
        resumo["com_data" if achado else "sem_dados"] += 1
        if status == 200:  # erro do servidor nao conta como lido: tenta amanha
            novo[numero] = {**novo.get(numero, {}), **(achado or {}), "lido_em": agora.strftime("%d/%m/%Y")}
        if not resumo["com_data"] and resumo["sem_dados"] >= LEILOES_SEM_DATA_PARA_PARAR:
            resumo["formato_estranho"] = True
            log(f"{resumo['sem_dados']} fichas de leilao seguidas sem data: a pagina mudou? Parando.")
            return dict(pracas), resumo
    return novo, resumo


def carregar_fila(caminho):
    """Numeros de leiloes-sem-data.json, ou [] se o arquivo faltar ou vier estragado."""
    try:
        dados = json.loads(Path(caminho).read_text(encoding="utf-8"))
        return [n for n in dados["numeros"] if isinstance(n, str) and n.isdigit()]
    except (FileNotFoundError, ValueError, KeyError, TypeError):
        return []


def carregar_pracas(caminho):
    """{numero: {lido_em, primeira, segunda}} do arquivo de saida, ou {}."""
    try:
        pracas = json.loads(Path(caminho).read_text(encoding="utf-8")).get("pracas")
    except (FileNotFoundError, ValueError, AttributeError):
        return {}
    return {k: v for k, v in pracas.items() if isinstance(v, dict)} if isinstance(pracas, dict) else {}


def carregar(caminho):
    """Mapa {numero: "DD/MM/AAAA HH:MM"} do arquivo de saida, ou {}."""
    try:
        dados = json.loads(Path(caminho).read_text(encoding="utf-8"))
    except FileNotFoundError:
        return {}
    except ValueError:
        print(f"{caminho} ilegivel: comecando do zero")
        return {}
    datas = dados.get("datas_fim") if isinstance(dados, dict) else None
    return {str(k): str(v) for k, v in (datas or {}).items()}


def salvar(caminho, mapa, agora, pracas=None):
    """Grava so se algo mudou. Devolve True se gravou. pracas=None mantem as do arquivo."""
    antes = carregar_pracas(caminho)
    if pracas is None:
        pracas = antes
    if carregar(caminho) == mapa and antes == pracas:
        return False
    conteudo = {
        "atualizado_em": agora.isoformat(timespec="minutes"),
        "fonte": "robo de lances da VPS (scraper/lances_vps.py)",
        "datas_fim": dict(sorted(mapa.items())),
    }
    if pracas:
        conteudo["pracas"] = dict(sorted(pracas.items()))
    caminho = Path(caminho)
    caminho.parent.mkdir(parents=True, exist_ok=True)
    tmp = caminho.with_suffix(".tmp")
    tmp.write_text(json.dumps(conteudo, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    os.replace(tmp, caminho)
    return True


def main(argv=None):
    p = argparse.ArgumentParser(description="Robo de lances da VPS (Caixa, Venda Online e leiloes)")
    p.add_argument("modo", choices=sorted(MAXIMO_PADRAO))
    p.add_argument("--listas", default=os.path.expanduser("~/lista-caixa/baixadas"))
    p.add_argument("--saida", required=True)
    p.add_argument("--fila-leiloes", default=None, help=f"padrao: {FILA_LEILOES} ao lado da saida")
    p.add_argument("--pausa", type=float, default=5.0)
    p.add_argument("--max", type=int, default=None)
    a = p.parse_args(argv)

    agora = datetime.now(TZ_BRT)
    imoveis = ler_venda_online(a.listas)
    if a.modo == "descoberta" and not imoveis:
        print(f"Sem lista RS/SC de Venda Online em {a.listas}: nada a fazer.")
        return 3
    mapa = carregar(a.saida)
    novo, r = rodar(a.modo, imoveis, mapa, agora, buscar=buscar_pagina, dormir=time.sleep,
                    pausa=a.pausa, maximo=a.max)
    rl, pracas = None, None
    if a.modo == "descoberta" and not r["bloqueio"] and r["erros"] < ERROS_DE_REDE_SEGUIDOS:
        # Salva a Venda Online antes: a leitura dos leiloes pode levar ~20 min.
        salvar(a.saida, novo, agora)
        leiloes = ler_leiloes(a.listas)
        na_lista = {n for n, _ in leiloes}
        pracas = {n: v for n, v in carregar_pracas(a.saida).items() if n in na_lista}
        fila = carregar_fila(a.fila_leiloes or Path(a.saida).parent / FILA_LEILOES)
        sobra = max(0, (MAXIMO_PADRAO[a.modo] if a.max is None else a.max) - r["candidatos"])
        alvo = candidatos_leilao(fila, leiloes, pracas, agora)
        pracas, rl = rodar_leiloes(alvo[:sobra], pracas, agora, buscar=buscar_pagina,
                                   dormir=time.sleep, pausa=a.pausa)
        rl["restam"] = len(alvo) - rl["visitados"]
    gravou = salvar(a.saida, novo, agora, pracas)
    print(
        f"[{a.modo}] Venda Online na lista: {len(imoveis)} | candidatos: {r['candidatos']} | "
        f"visitados: {r['visitados']} | com data: {r['com_data']} | mudaram: {len(r['mudaram'])} | "
        f"sem dados: {r['sem_dados']} | erros de rede: {r['erros']} | "
        f"bloqueio: {r['bloqueio'] or 'nenhum'} | arquivo {'atualizado' if gravou else 'sem mudanca'}"
    )
    if rl:
        print(
            f"[leiloes] visitados: {rl['visitados']} | com data: {rl['com_data']} | "
            f"sem data: {rl['sem_dados']} | erros de rede: {rl['erros']} | "
            f"restam para outro dia: {rl['restam']} | bloqueio: {rl['bloqueio'] or 'nenhum'}"
        )
    return 2 if r["bloqueio"] or (rl and rl["bloqueio"]) else 0


if __name__ == "__main__":
    sys.exit(main())
