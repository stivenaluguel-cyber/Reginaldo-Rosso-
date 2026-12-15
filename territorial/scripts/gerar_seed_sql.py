#!/usr/bin/env python3
"""Gera o SQL de carga do schema regi_geo a partir dos CSVs de territorial/dados/export.

Carga por upsert (insert ... on conflict do update): rodar de novo atualiza os
registros sem apagar nada. Nao roda nada no banco: so escreve o arquivo .sql.

Uso:
  python3 territorial/scripts/gerar_seed_sql.py [saida.sql]
  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f saida.sql      (so com OK do dono)
"""
import csv
import os
import re
import sys

RAIZ = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
EXPORT = os.path.join(RAIZ, "territorial", "dados", "export")
LOTE = 500


def q(v):
    if v is None or v == "":
        return "null"
    return "'" + str(v).replace("'", "''") + "'"


def num(v, tipo=int):
    if v is None or v == "":
        return "null"
    return str(tipo(float(v))) if tipo is int else str(tipo(v))


def arr(itens):
    itens = [i for i in itens if i]
    if not itens:
        return "'{}'::text[]"
    return "array[" + ",".join(q(i) for i in itens) + "]::text[]"


def dividir(v):
    return [x.strip() for x in re.split(r"\s*[|;]\s*", v or "") if x.strip()]


def norm(s):
    import unicodedata
    s = unicodedata.normalize("NFD", s or "").encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", " ", s).strip()


def fonte_da_referencia(ref, fontes):
    r = ref.lower()
    if r.startswith("ibge censo"):
        return "IBGE Censo 2022 (malha de bairros)"
    if r.startswith("ibge distrito"):
        return "IBGE (distritos)"
    if r.startswith("ibge subdistrito"):
        return "IBGE (subdistritos)"
    if r.startswith("osm "):
        return "OpenStreetMap"
    if r.startswith("cep") or "opencep" in r:
        return "CEP (OpenCEP)"
    if r.startswith("anúncio") or r.startswith("anuncio"):
        return "Uso de mercado"
    for f in ("Lei municipal", "Documento municipal (lista parcial)"):
        if f in fontes:
            return f
    return fontes[0] if fontes else "desconhecida"


def lotes(linhas, cabeca, conflito):
    out = []
    for i in range(0, len(linhas), LOTE):
        out.append(cabeca + "\n" + ",\n".join(linhas[i:i + LOTE]) + "\n" + conflito + ";\n")
    return out


def main():
    saida = sys.argv[1] if len(sys.argv) > 1 else os.path.join(RAIZ, "_entrega_atlas_geo_2026-12-15", "supabase", "seed_regi_geo.sql")
    os.makedirs(os.path.dirname(saida), exist_ok=True)
    muns = list(csv.DictReader(open(os.path.join(EXPORT, "municipios-rs-sc.csv"), encoding="utf-8")))
    locs = list(csv.DictReader(open(os.path.join(EXPORT, "localidades-rs-sc.csv"), encoding="utf-8")))
    coleta = max(x["data_coleta"] for x in locs)

    m_linhas = [
        "(" + ",".join([q(m["codigo_ibge"]), q(m["uf"]), q(m["municipio"]), q(m["slug"]), num(m["populacao_2022"]),
                        q(m["regiao_imediata"]), q(m["regiao_intermediaria"]), num(m["lat"], float), num(m["lon"], float),
                        q(m["status_cobertura"]), q(coleta)]) + ")"
        for m in muns
    ]

    distritos = {}
    for x in locs:
        c = x["codigo_distrito"]
        if x["categoria"] == "distrito" and x["subcategoria"] in ("sede", "distrito") and c and c not in distritos:
            distritos[c] = (c, x["codigo_ibge_municipio"], x["nome_original"], x["distrito_sede"] == "sim", x["url_fonte"])
    # Distrito citado so por subdistritos (ex.: sede de Alegrete, classificada como
    # subdistrito na base de origem): pela regra do IBGE, a sede e o codigo do
    # municipio + "05"; entra com o nome do municipio. Outros casos ficam de fora.
    nome_mun = {m["codigo_ibge"]: m["municipio"] for m in muns}
    for x in locs:
        c = x["codigo_distrito"]
        if c and c not in distritos and c == x["codigo_ibge_municipio"] + "05":
            distritos[c] = (c, x["codigo_ibge_municipio"], nome_mun[x["codigo_ibge_municipio"]], True,
                            "https://servicodados.ibge.gov.br/api/v1/localidades/distritos/" + c)
    d_linhas = ["(" + ",".join([q(d[0]), q(d[1]), q(d[2]), "true" if d[3] else "false", q(d[4])]) + ")" for d in sorted(distritos.values())]

    l_linhas, a_linhas, f_linhas = [], [], []
    for x in locs:
        dist = x["codigo_distrito"] if x["codigo_distrito"] in distritos else ""
        l_linhas.append("(" + ",".join([
            q(x["id"]), q(x["codigo_ibge_municipio"]), q(dist), q(x["codigo_subdistrito"]), q(x["nome_original"]),
            q(x["nome_normalizado"]), q(x["slug"]), q(x["categoria"]), q(x["subcategoria"]), q(x["tipo_origem"]),
            "true" if x["oficial_ibge"] == "sim" else "false", "true" if x["distrito_sede"] == "sim" else "false",
            q(x["nivel_confianca"]), num(x["populacao_2022"]), arr(dividir(x["cep"])), num(x["lat"], float), num(x["lon"], float),
            q(x["fonte"]), q(x["url_fonte"]), q(x["data_coleta"]), q(x["data_validacao"]),
        ]) + ")")
        vistos = {norm(x["nome_original"])}
        for alias in dividir(x["nomes_alternativos"]):
            n = norm(alias)
            if n and n not in vistos:
                vistos.add(n)
                a_linhas.append("(" + ",".join([q(x["id"]), q(alias), q(n), "'base'"]) + ")")
        fontes = dividir(x["todas_as_fontes"])
        cobertas, chaves = set(), set()
        for ref in [r for r in x["referencias"].split(" | ") if r.strip()]:
            ref = ref.strip()
            f = fonte_da_referencia(ref, fontes)
            url = ref if ref.startswith("http") else (x["url_fonte"] if f == x["fonte"] else "")
            if (f, ref) in chaves:
                continue
            chaves.add((f, ref))
            cobertas.add(f)
            f_linhas.append("(" + ",".join([q(x["id"]), q(f), q(ref), q(url), q(x["data_coleta"])]) + ")")
        for f in fontes:
            if f not in cobertas and (f, "") not in chaves:
                chaves.add((f, ""))
                f_linhas.append("(" + ",".join([q(x["id"]), q(f), "''", q(x["url_fonte"] if f == x["fonte"] else ""), q(x["data_coleta"])]) + ")")

    partes = [
        "-- Carga da base territorial regi_geo (gerado por territorial/scripts/gerar_seed_sql.py).\n"
        "-- Upsert: rodar de novo atualiza sem apagar. Nao contem dado pessoal.\n"
        "-- Municipios: %d | distritos: %d | localidades: %d | apelidos: %d | fontes: %d\n"
        % (len(m_linhas), len(d_linhas), len(l_linhas), len(a_linhas), len(f_linhas)),
        "begin;\n",
    ]
    partes += lotes(m_linhas,
                    "insert into regi_geo.municipios (codigo_ibge, uf, nome, slug, populacao_2022, regiao_imediata, regiao_intermediaria, lat, lon, status_cobertura, data_coleta) values",
                    "on conflict (codigo_ibge) do update set nome = excluded.nome, slug = excluded.slug, populacao_2022 = excluded.populacao_2022, regiao_imediata = excluded.regiao_imediata, regiao_intermediaria = excluded.regiao_intermediaria, lat = excluded.lat, lon = excluded.lon, status_cobertura = excluded.status_cobertura, data_coleta = excluded.data_coleta")
    partes += lotes(d_linhas,
                    "insert into regi_geo.distritos (codigo_ibge, municipio_codigo, nome, sede, fonte_url) values",
                    "on conflict (codigo_ibge) do update set nome = excluded.nome, sede = excluded.sede, fonte_url = excluded.fonte_url")
    partes += lotes(l_linhas,
                    "insert into regi_geo.localidades (id, municipio_codigo, distrito_codigo, subdistrito_codigo, nome, nome_normalizado, slug, categoria, subcategoria, tipo_origem, oficial_ibge, distrito_sede, confianca, populacao_2022, ceps, lat, lon, fonte_principal, fonte_url, data_coleta, data_validacao) values",
                    "on conflict (id) do update set distrito_codigo = excluded.distrito_codigo, subdistrito_codigo = excluded.subdistrito_codigo, nome = excluded.nome, nome_normalizado = excluded.nome_normalizado, slug = excluded.slug, categoria = excluded.categoria, subcategoria = excluded.subcategoria, tipo_origem = excluded.tipo_origem, oficial_ibge = excluded.oficial_ibge, distrito_sede = excluded.distrito_sede, confianca = excluded.confianca, populacao_2022 = excluded.populacao_2022, ceps = excluded.ceps, lat = excluded.lat, lon = excluded.lon, fonte_principal = excluded.fonte_principal, fonte_url = excluded.fonte_url, data_coleta = excluded.data_coleta, data_validacao = excluded.data_validacao")
    partes += lotes(a_linhas,
                    "insert into regi_geo.localidade_aliases (localidade_id, alias, alias_normalizado, origem) values",
                    "on conflict (localidade_id, alias_normalizado) do nothing")
    partes += lotes(f_linhas,
                    "insert into regi_geo.localidade_fontes (localidade_id, fonte, referencia, url, data_coleta) values",
                    "on conflict (localidade_id, fonte, referencia) do update set url = excluded.url, data_coleta = excluded.data_coleta")
    partes.append("commit;\n")
    with open(saida, "w", encoding="utf-8") as fh:
        fh.write("".join(partes))
    print("seed=%s municipios=%d distritos=%d localidades=%d apelidos=%d fontes=%d" % (saida, len(m_linhas), len(d_linhas), len(l_linhas), len(a_linhas), len(f_linhas)))


if __name__ == "__main__":
    main()
