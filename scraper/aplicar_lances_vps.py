"""Grava no banco as datas de encerramento que o robo da VPS enviou.

O robo da VPS (scraper/lances_vps.py) le a data no site da Caixa e envia
lances-vps/datas-fim.json ao repositorio. Este script roda no GitHub
(workflow lances-vps.yml), onde fica a senha do banco: a VPS nao a conhece.

So muda data_fim de imoveis de Venda Online que ja estao no banco. Nao cria
imovel, nao muda status e nao apaga data.
"""
import json
import os
import re
import sys
from datetime import datetime
from pathlib import Path

FORMATO = "%d/%m/%Y %H:%M"
MAX_ITENS = 3000
_RE_NUMERO = re.compile(r"^\d{5,20}$")
_RE_DATA = re.compile(r"^\d{2}/\d{2}/\d{4} \d{2}:\d{2}$")


def validar(dados):
    """{numero: data} conferido. Levanta ValueError se o arquivo estiver fora do formato."""
    if not isinstance(dados, dict) or not isinstance(dados.get("datas_fim"), dict):
        raise ValueError("arquivo sem o campo datas_fim")
    itens = dados["datas_fim"]
    if len(itens) > MAX_ITENS:
        raise ValueError(f"datas demais no arquivo ({len(itens)} > {MAX_ITENS})")
    limpo = {}
    for numero, data in itens.items():
        if not isinstance(numero, str) or not _RE_NUMERO.match(numero):
            raise ValueError(f"numero de imovel invalido: {numero!r}")
        if not isinstance(data, str) or not _RE_DATA.match(data):
            raise ValueError(f"data invalida em {numero}: {data!r}")
        datetime.strptime(data, FORMATO)
        limpo[numero] = data
    return limpo


def aplicar(conn, datas):
    """Atualiza data_fim onde mudou. Devolve [(numero, antes, depois)]."""
    if not datas:
        return []
    cur = conn.cursor()
    cur.execute(
        "SELECT numero_imovel, data_fim FROM imoveis_caixa "
        "WHERE modalidade = 'Venda Online' AND numero_imovel = ANY(%s)",
        (sorted(datas),),
    )
    atuais = {numero: data_fim for numero, data_fim in cur.fetchall()}
    mudancas = []
    for numero in sorted(datas):
        if numero not in atuais or atuais[numero] == datas[numero]:
            continue
        cur.execute(
            "UPDATE imoveis_caixa SET data_fim = %s, updated_at = NOW() "
            "WHERE numero_imovel = %s AND modalidade = 'Venda Online'",
            (datas[numero], numero),
        )
        mudancas.append((numero, atuais[numero], datas[numero]))
    return mudancas


def _saida_github(chave, valor):
    arq = os.getenv("GITHUB_OUTPUT")
    if arq:
        with open(arq, "a", encoding="utf-8") as f:
            f.write(f"{chave}={valor}\n")


def main(argv=None):
    args = sys.argv[1:] if argv is None else argv
    caminho = Path(args[0] if args else "../lances-vps/datas-fim.json")
    if not caminho.is_file():
        print(f"{caminho} nao existe: nada a gravar.")
        _saida_github("mudancas", "false")
        return 0
    datas = validar(json.loads(caminho.read_text(encoding="utf-8")))

    import db  # so aqui: os testes de validar/aplicar nao precisam de banco

    with db.get_connection() as conn:
        mudancas = aplicar(conn, datas)
    print(f"Datas no arquivo: {len(datas)} | gravadas no banco: {len(mudancas)}")
    for numero, antes, depois in mudancas:
        print(f"  {numero}: {antes or '-'} -> {depois}")
    _saida_github("mudancas", "true" if mudancas else "false")
    _saida_github("gravadas", str(len(mudancas)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
