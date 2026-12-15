"""Confere e arruma listas-manuais/ para o workflow lista-manual.yml.

A Caixa bloqueia o robo (Radware) desde 28/11/2026. O dono baixa as listas no
navegador e sobe pelo site do GitHub do jeito que vieram, com qualquer nome.

    python lista_manual.py verificar   # grava pronto=true|false em GITHUB_OUTPUT
    python lista_manual.py organizar   # um arquivo por UF, com nome fixo

Le a pasta de CSV_LOCAL_DIR. Nao le banco nem rede.
"""
import os
import sys
from pathlib import Path

import etapa1_csv as e1


def _mensagens(faltando, ignorados):
    linhas = [f"Falta {uf}: {motivo}" for uf, motivo in faltando.items()]
    linhas += [f"Arquivo ignorado: {aviso}" for aviso in ignorados]
    return linhas


def verificar(pasta, hoje=None, saida=None) -> bool:
    """True quando todas as UFs de FOCO_ESTADOS tem lista utilizavel. Faltar
    uma UF nao e erro: o dono pode subir RS hoje e SC amanha."""
    escolhidas, faltando, ignorados = e1._escolher_listas_locais(pasta, hoje)
    pronto = not faltando
    for uf, (arq, imoveis) in escolhidas.items():
        print(f"{uf}: {arq.name} ({len(imoveis)} imoveis)")
    for linha in _mensagens(faltando, ignorados):
        print(f"::notice::{linha}")
    resumo = os.getenv("GITHUB_STEP_SUMMARY")
    if resumo:
        with open(resumo, "a", encoding="utf-8") as f:
            f.write("### Listas da Caixa recebidas\n\n")
            for uf, (arq, imoveis) in escolhidas.items():
                f.write(f"- {uf}: `{arq.name}`, {len(imoveis)} imoveis\n")
            for linha in _mensagens(faltando, ignorados):
                f.write(f"- {linha}\n")
            f.write("\nSite sera atualizado.\n" if pronto else
                    "\nAguardando a UF que falta. Nada foi gravado.\n")
    if saida:
        with open(saida, "a", encoding="utf-8") as f:
            f.write(f"pronto={'true' if pronto else 'false'}\n")
    return pronto


def organizar(pasta, hoje=None) -> list:
    """Deixa so a lista escolhida de cada UF, como Lista_imoveis_<UF>.csv, e
    apaga os outros .csv da pasta. Sem mexer em nada se faltar UF."""
    pasta = Path(pasta)
    escolhidas, faltando, ignorados = e1._escolher_listas_locais(pasta, hoje)
    if faltando:
        raise RuntimeError("; ".join(_mensagens(faltando, ignorados)))
    manter, feito = set(), []
    for uf, (arq, _imoveis) in escolhidas.items():
        destino = pasta / f"Lista_imoveis_{uf}.csv"
        if arq != destino:
            destino.write_bytes(arq.read_bytes())
            feito.append(f"{arq.name} -> {destino.name}")
        manter.add(destino.name)
    for arq in sorted(pasta.iterdir()):
        if arq.is_file() and arq.suffix.lower() == ".csv" and arq.name not in manter:
            arq.unlink()
            feito.append(f"apagado {arq.name}")
    return feito


def main(argv) -> int:
    pasta = os.getenv("CSV_LOCAL_DIR")
    if len(argv) != 2 or argv[1] not in ("verificar", "organizar") or not pasta:
        print("uso: CSV_LOCAL_DIR=<pasta> python lista_manual.py verificar|organizar")
        return 2
    if argv[1] == "verificar":
        verificar(pasta, saida=os.getenv("GITHUB_OUTPUT"))
        return 0
    for linha in organizar(pasta):
        print(linha)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
