#!/usr/bin/env python3
"""Importa a base geografica RS+SC (municipios e localidades) para o portal.

Entrada (dados publicos, nenhum dado de cliente):
  --base   pasta com bairros.json, municipios.json e fontes_leis_municipais.csv
           (base montada a partir de IBGE, OpenStreetMap, OpenCEP e leis
           municipais; cada registro traz fonte e referencia)
  --malha  pasta com malha_municipios_RS.geojson e malha_municipios_SC.geojson
           (API de malhas do IBGE), usada so para o ponto central do municipio

Saida (dentro do repositorio):
  territorial/dados/municipios.json              792 municipios
  territorial/dados/localidades/<uf>/<slug>.json localidades de cada municipio
  territorial/dados/export/localidades-rs-sc.csv base completa (uma linha por localidade)
  territorial/dados/export/municipios-rs-sc.csv  inventario de municipios
  territorial/dados/export/fontes_leis_municipais.csv
  territorial/dados/proveniencia.json            hash e data de cada arquivo de entrada
  --json-completo <arquivo>                      opcional: JSON unico com tudo

Uso:
  python3 territorial/scripts/importar_base.py --base <pasta> --malha <pasta>

O script nao inventa nada: so reorganiza os campos, gera URLs das fontes a
partir das referencias e classifica categoria/subcategoria. O tipo original
da base fica guardado em "tipo_origem".
"""
import argparse
import csv
import hashlib
import json
import math
import os
import re
import sys
import unicodedata
from collections import Counter, defaultdict
from datetime import date

RAIZ = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
SAIDA = os.path.join(RAIZ, "territorial", "dados")
DATA_COLETA_PADRAO = "2026-12-14"

URL_GEOBR = "https://www.ipea.gov.br/geobr/data_gpkg/neighborhood/2022/neighborhoods_2022.gpkg"
URL_OPENCEP = "https://github.com/SeuAliado/OpenCEP/releases/tag/2.0.1"
URL_IBGE_DISTRITO = "https://servicodados.ibge.gov.br/api/v1/localidades/distritos/{}"
URL_IBGE_SUBDISTRITO = "https://servicodados.ibge.gov.br/api/v1/localidades/subdistritos/{}"
URL_OSM = "https://www.openstreetmap.org/{}/{}"

NOME_FONTE = {
    "A_IBGE_2022": "IBGE Censo 2022 (malha de bairros)",
    "B_OSM": "OpenStreetMap",
    "C_CEP_OpenCEP": "CEP (OpenCEP)",
    "IBGE_DISTRITO": "IBGE (distritos)",
    "IBGE_SUBDISTRITO": "IBGE (subdistritos)",
    "D_LEI": "Lei municipal",
    "D_LISTA_PARCIAL": "Documento municipal (lista parcial)",
    "E_MERCADO": "Uso de mercado",
}
# Ordem de preferencia para escolher a "fonte principal" de um registro.
PRIORIDADE_FONTE = ["D_LEI", "A_IBGE_2022", "IBGE_DISTRITO", "IBGE_SUBDISTRITO",
                    "D_LISTA_PARCIAL", "C_CEP_OpenCEP", "B_OSM", "E_MERCADO"]


def sha256(caminho):
    h = hashlib.sha256()
    with open(caminho, "rb") as f:
        for bloco in iter(lambda: f.read(1 << 20), b""):
            h.update(bloco)
    return h.hexdigest()


def normalizar(texto):
    """Minusculas, sem acento, so letras/numeros/espaco."""
    t = unicodedata.normalize("NFD", str(texto or ""))
    t = "".join(c for c in t if unicodedata.category(c) != "Mn").lower()
    t = re.sub(r"[^a-z0-9]+", " ", t)
    return re.sub(r"\s+", " ", t).strip()


SUB_RURAL = [
    ("linha", "linha"), ("colonia", "colonia"), ("assentamento", "assentamento"),
    ("povoado", "povoado"), ("picada", "picada"), ("capela", "capela"),
    ("comunidade", "comunidade"), ("vila", "vila"), ("fazenda", "fazenda"),
    ("granja", "granja"), ("estancia", "estancia"), ("sitio", "sitio"),
]
SUB_LOTE = [
    ("loteamento", "loteamento"), ("lot ", "loteamento"), ("condominio", "condominio"),
    ("residencial", "residencial"), ("conjunto habitacional", "conjunto_habitacional"),
    ("conjunto", "conjunto_habitacional"), ("parque residencial", "residencial"),
]


def classificar(r):
    """Categoria e subcategoria, a partir do tipo original e do nome."""
    tipo = r["tipo"]
    nome_n = normalizar(r["bairro"]) + " "
    if tipo == "bairro_oficial":
        return "bairro", "oficial"
    if tipo == "bairro_popular":
        return "bairro", "denominacao_popular"
    if tipo == "distrito":
        if r.get("codigo_subdistrito"):
            return "distrito", "subdistrito"
        return "distrito", ("sede" if r.get("distrito_sede") else "distrito")
    if tipo == "praia_balneario":
        return "praia_balneario", "praia_balneario"
    if tipo == "loteamento_condominio":
        for pref, sub in SUB_LOTE:
            if nome_n.startswith(pref):
                return "loteamento_condominio", sub
        return "loteamento_condominio", "loteamento_ou_condominio"
    if tipo == "comunidade_rural":
        for pref, sub in SUB_RURAL:
            if nome_n.startswith(pref + " "):
                return "localidade_rural", sub
        return "localidade_rural", "comunidade_ou_localidade"
    return tipo, ""


RE_OSM = re.compile(r"OSM (node|way|relation)/(\d+)")
RE_CEP = re.compile(r"CEP (\d{5}-?\d{3})")
RE_IBGE_BAIRRO = re.compile(r"bairro (\d{10,})")
RE_IBGE_DIST = re.compile(r"distrito (\d{9})")
RE_IBGE_SUBD = re.compile(r"subdistrito (\d{11})")


def fontes_detalhadas(r):
    """Lista de {fonte, nome, referencia, url} a partir de r['referencias']."""
    out = []
    for ref in r.get("referencias") or []:
        cod, _, resto = ref.partition(":")
        cod = cod.strip()
        resto = resto.strip()
        url = None
        if cod == "B_OSM":
            m = RE_OSM.search(resto)
            if m:
                url = URL_OSM.format(m.group(1), m.group(2))
        elif cod == "A_IBGE_2022":
            url = URL_GEOBR
        elif cod == "C_CEP_OpenCEP":
            url = URL_OPENCEP
        elif cod == "IBGE_DISTRITO":
            m = RE_IBGE_DIST.search(resto)
            if m:
                url = URL_IBGE_DISTRITO.format(m.group(1))
        elif cod == "IBGE_SUBDISTRITO":
            m = RE_IBGE_SUBD.search(resto)
            if m:
                url = URL_IBGE_SUBDISTRITO.format(m.group(1))
        elif cod in ("D_LEI", "D_LISTA_PARCIAL", "E_MERCADO"):
            if "|" in resto:
                parte_url = resto.split("|", 1)[1].strip()
                if parte_url.startswith("http"):
                    url = parte_url
        out.append({"fonte": cod, "nome": NOME_FONTE.get(cod, cod), "referencia": resto, "url": url})
    return out


def fonte_principal(detalhes):
    melhor = None
    for d in detalhes:
        p = PRIORIDADE_FONTE.index(d["fonte"]) if d["fonte"] in PRIORIDADE_FONTE else 99
        if melhor is None or p < melhor[0] or (p == melhor[0] and not melhor[1]["url"] and d["url"]):
            melhor = (p, d)
    return melhor[1] if melhor else None


def ceps_de(r):
    ceps = []
    for ref in r.get("referencias") or []:
        for m in RE_CEP.finditer(ref):
            c = m.group(1)
            if "-" not in c:
                c = c[:5] + "-" + c[5:]
            if c not in ceps:
                ceps.append(c)
    return ceps


def centroide(geom):
    """Centroide por area (formula do poligono) do maior anel externo."""
    if geom["type"] == "Polygon":
        poligonos = [geom["coordinates"]]
    else:
        poligonos = geom["coordinates"]
    melhor = None
    for pol in poligonos:
        anel = pol[0]
        a = cx = cy = 0.0
        for i in range(len(anel) - 1):
            x0, y0 = anel[i][0], anel[i][1]
            x1, y1 = anel[i + 1][0], anel[i + 1][1]
            f = x0 * y1 - x1 * y0
            a += f
            cx += (x0 + x1) * f
            cy += (y0 + y1) * f
        if a == 0:
            continue
        a *= 0.5
        c = (cy / (6 * a), cx / (6 * a), abs(a))
        if melhor is None or c[2] > melhor[2]:
            melhor = c
    if not melhor:
        return None, None
    return round(melhor[0], 5), round(melhor[1], 5)


def status_cobertura(contagem):
    if contagem.get("bairro_oficial", 0) > 0:
        return "bairros_oficiais"
    if contagem.get("bairro", 0) > 0 or contagem.get("loteamento_condominio", 0) > 0:
        return "bairros_nao_oficiais"
    if contagem.get("localidade_rural", 0) > 0:
        return "distritos_e_localidades_rurais"
    return "so_distritos"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", required=True)
    ap.add_argument("--malha", required=True)
    ap.add_argument("--data-coleta", default=DATA_COLETA_PADRAO)
    ap.add_argument("--json-completo", default=None)
    args = ap.parse_args()

    arq_bairros = os.path.join(args.base, "bairros.json")
    arq_munis = os.path.join(args.base, "municipios.json")
    arq_leis = os.path.join(args.base, "fontes_leis_municipais.csv")
    arq_malhas = {uf: os.path.join(args.malha, "malha_municipios_%s.geojson" % uf) for uf in ("RS", "SC")}

    registros = json.load(open(arq_bairros, encoding="utf-8"))
    municipios = json.load(open(arq_munis, encoding="utf-8"))

    centros = {}
    for uf, arq in arq_malhas.items():
        g = json.load(open(arq, encoding="utf-8"))
        for f in g["features"]:
            centros[str(f["properties"]["codarea"])] = centroide(f["geometry"])

    leis_por_muni = defaultdict(list)
    with open(arq_leis, encoding="utf-8") as f:
        for row in csv.DictReader(f):
            leis_por_muni[row["codigo_ibge"]].append(row)

    por_muni = defaultdict(list)
    for r in registros:
        por_muni[r["codigo_ibge_municipio"]].append(r)

    # ---- municipios ----
    saida_munis = []
    erros = []
    ibges = set()
    for m in sorted(municipios, key=lambda x: (x["uf"], normalizar(x["nome"]))):
        cod = str(m["codigo_ibge"])
        ibges.add(cod)
        lat, lon = centros.get(cod, (None, None))
        if lat is None:
            erros.append("sem centroide: %s %s" % (m["uf"], m["nome"]))
        regs = por_muni.get(cod, [])
        cont = Counter()
        for r in regs:
            cat, sub = classificar(r)
            cont[cat] += 1
            cont[r["tipo"]] += 1
            cont["conf_" + r["confianca"]] += 1
        distritos = sorted({r["bairro"] for r in regs if r["tipo"] == "distrito" and not r.get("codigo_subdistrito")},
                           key=normalizar)
        leis = leis_por_muni.get(cod, [])
        saida_munis.append({
            "codigo_ibge": cod,
            "uf": m["uf"],
            "nome": m["nome"],
            "slug": m["slug"],
            "populacao_2022": m.get("populacao_2022"),
            "regiao_imediata": m.get("regiao_imediata"),
            "regiao_intermediaria": m.get("regiao_intermediaria"),
            "lat": lat,
            "lon": lon,
            "distritos": distritos,
            "contagem": {
                "total": len(regs),
                "bairro_oficial": cont["bairro_oficial"],
                "bairro_popular": cont["bairro_popular"],
                "distrito": cont["distrito"],
                "localidade_rural": cont["localidade_rural"],
                "loteamento_condominio": cont["loteamento_condominio"],
                "praia_balneario": cont["praia_balneario"],
                "confianca_alta": cont["conf_alta"],
                "confianca_media": cont["conf_media"],
                "confianca_baixa": cont["conf_baixa"],
            },
            "status_cobertura": status_cobertura(cont),
            "pesquisa_lei_municipal": [
                {"status": l["status"], "lei": l["lei_numero"], "url": l["fonte_url"] or None}
                for l in leis
            ],
        })

    slugs = Counter((m["uf"], m["slug"]) for m in saida_munis)
    dup = [k for k, v in slugs.items() if v > 1]
    if dup:
        erros.append("slug de municipio repetido: %s" % dup)

    # ---- localidades ----
    os.makedirs(os.path.join(SAIDA, "export"), exist_ok=True)
    for uf in ("rs", "sc"):
        os.makedirs(os.path.join(SAIDA, "localidades", uf), exist_ok=True)

    linhas_csv = []
    completo = []
    total_loc = 0
    muni_por_cod = {m["codigo_ibge"]: m for m in saida_munis}
    for cod, regs in por_muni.items():
        if cod not in muni_por_cod:
            erros.append("localidade com municipio desconhecido: %s" % cod)
            continue
        mu = muni_por_cod[cod]
        lista = []
        vistos = set()
        for r in sorted(regs, key=lambda x: normalizar(x["bairro"])):
            cat, sub = classificar(r)
            det = fontes_detalhadas(r)
            princ = fonte_principal(det)
            slug = r["bairro_slug"]
            if slug in vistos:
                erros.append("slug repetido em %s/%s: %s" % (mu["uf"], mu["slug"], slug))
            vistos.add(slug)
            validado = args.data_coleta if r["confianca"] in ("alta", "media") else None
            item = {
                "id": r["id"],
                "nome": r["bairro"],
                "nome_normalizado": normalizar(r["bairro"]),
                "slug": slug,
                "categoria": cat,
                "subcategoria": sub,
                "tipo_origem": r["tipo"],
                "nomes_alternativos": r.get("aliases") or [],
                "oficial_ibge": bool(r.get("oficial_ibge")),
                "confianca": r["confianca"],
                "populacao_2022": r.get("populacao_2022"),
                "lat": r.get("lat"),
                "lon": r.get("lon"),
                "ceps": ceps_de(r),
                "codigo_bairro_ibge": r.get("codigo_bairro_ibge") or None,
                "codigo_distrito": r.get("codigo_distrito") or None,
                "codigo_subdistrito": r.get("codigo_subdistrito") or None,
                "distrito_sede": bool(r.get("distrito_sede")),
                "fontes": det,
                "data_coleta": args.data_coleta,
                "data_validacao": validado,
            }
            # Versao enxuta para o site (o detalhe de cada referencia fica no CSV
            # e no JSON completo): codigos das fontes + URL da fonte principal.
            lista.append({
                "id": item["id"],
                "nome": item["nome"],
                "slug": slug,
                "categoria": cat,
                "subcategoria": sub,
                "tipo_origem": r["tipo"],
                "nomes_alternativos": item["nomes_alternativos"],
                "oficial_ibge": item["oficial_ibge"],
                "confianca": item["confianca"],
                "populacao_2022": item["populacao_2022"],
                "lat": item["lat"],
                "lon": item["lon"],
                "ceps": item["ceps"][:5],
                "codigo_distrito": item["codigo_distrito"],
                "distrito_sede": item["distrito_sede"],
                "fontes": sorted({d["fonte"] for d in det}),
                "fonte_principal": ({"nome": princ["nome"], "url": princ["url"]} if princ else None),
            })
            completo.append(dict(item, uf=mu["uf"], municipio=mu["nome"], municipio_slug=mu["slug"],
                                 codigo_ibge_municipio=cod))
            linhas_csv.append({
                "id": r["id"],
                "uf": mu["uf"],
                "codigo_ibge_municipio": cod,
                "municipio": mu["nome"],
                "municipio_slug": mu["slug"],
                "nome_original": r["bairro"],
                "nome_normalizado": normalizar(r["bairro"]),
                "slug": slug,
                "categoria": cat,
                "subcategoria": sub,
                "tipo_origem": r["tipo"],
                "nomes_alternativos": " | ".join(r.get("aliases") or []),
                "oficial_ibge": "sim" if r.get("oficial_ibge") else "nao",
                "nivel_confianca": r["confianca"],
                "populacao_2022": r.get("populacao_2022") if r.get("populacao_2022") is not None else "",
                "cep": " | ".join(ceps_de(r)),
                "lat": r.get("lat") if r.get("lat") is not None else "",
                "lon": r.get("lon") if r.get("lon") is not None else "",
                "codigo_distrito": r.get("codigo_distrito") or "",
                "codigo_subdistrito": r.get("codigo_subdistrito") or "",
                "distrito_sede": "sim" if r.get("distrito_sede") else "nao",
                "fonte": princ["nome"] if princ else "",
                "url_fonte": (princ["url"] or "") if princ else "",
                "todas_as_fontes": " | ".join(sorted({d["nome"] for d in det})),
                "referencias": " | ".join(d["referencia"] for d in det),
                "data_coleta": args.data_coleta,
                "data_validacao": validado or "",
            })
        total_loc += len(lista)
        arq = os.path.join(SAIDA, "localidades", mu["uf"].lower(), mu["slug"] + ".json")
        with open(arq, "w", encoding="utf-8") as f:
            json.dump({
                "municipio": {k: mu[k] for k in ("codigo_ibge", "uf", "nome", "slug")},
                "localidades": lista,
            }, f, ensure_ascii=False, separators=(",", ":"), sort_keys=False)

    with open(os.path.join(SAIDA, "municipios.json"), "w", encoding="utf-8") as f:
        json.dump(saida_munis, f, ensure_ascii=False, separators=(",", ":"))

    campos = list(linhas_csv[0].keys())
    linhas_csv.sort(key=lambda x: (x["uf"], normalizar(x["municipio"]), x["nome_normalizado"]))
    with open(os.path.join(SAIDA, "export", "localidades-rs-sc.csv"), "w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=campos)
        w.writeheader()
        w.writerows(linhas_csv)

    with open(os.path.join(SAIDA, "export", "municipios-rs-sc.csv"), "w", encoding="utf-8", newline="") as f:
        w = csv.writer(f)
        w.writerow(["uf", "codigo_ibge", "municipio", "slug", "populacao_2022", "regiao_imediata",
                    "regiao_intermediaria", "lat", "lon", "n_distritos", "n_localidades", "n_bairros_oficiais",
                    "n_bairros_populares", "n_localidades_rurais", "n_loteamentos_condominios",
                    "n_praias_balnearios", "status_cobertura"])
        for m in saida_munis:
            c = m["contagem"]
            w.writerow([m["uf"], m["codigo_ibge"], m["nome"], m["slug"], m["populacao_2022"] or "",
                        m["regiao_imediata"] or "", m["regiao_intermediaria"] or "", m["lat"], m["lon"],
                        len(m["distritos"]), c["total"], c["bairro_oficial"], c["bairro_popular"],
                        c["localidade_rural"], c["loteamento_condominio"], c["praia_balneario"],
                        m["status_cobertura"]])

    # copia da pesquisa de leis municipais (com URLs)
    with open(arq_leis, encoding="utf-8") as fi, \
            open(os.path.join(SAIDA, "export", "fontes_leis_municipais.csv"), "w", encoding="utf-8") as fo:
        fo.write(fi.read())

    prov = {
        "importado_em": date.today().isoformat(),
        "data_coleta_da_base": args.data_coleta,
        "descricao": "Base publica de municipios e localidades de RS e SC (IBGE, OpenStreetMap, OpenCEP, leis municipais). "
                     "Nenhum dado de cliente ou de outro portal.",
        "arquivos_de_entrada": {
            os.path.basename(p): {"sha256": sha256(p), "bytes": os.path.getsize(p)}
            for p in [arq_bairros, arq_munis, arq_leis] + list(arq_malhas.values())
        },
        "fontes": {
            "municipios_distritos": "API IBGE Localidades (servicodados.ibge.gov.br/api/v1/localidades)",
            "populacao_municipio": "IBGE SIDRA tabela 4709 (Censo 2022)",
            "bairros_ibge_2022": URL_GEOBR + " (malha de bairros do Censo 2022, conferida com SIDRA 9923)",
            "openstreetmap": "https://download.geofabrik.de/south-america/brazil/sul-latest.osm.pbf (extrato de 2026-12-13)",
            "cep": "OpenCEP 2.0.1 (licenca MIT), cobertura parcial do DNE dos Correios",
            "leis_municipais": "pesquisa em 124 municipios, URLs em export/fontes_leis_municipais.csv",
            "malha_municipal": "API de malhas do IBGE v3 (centroide calculado pelo script)",
        },
        "totais": {"municipios": len(saida_munis), "localidades": total_loc},
        "erros": erros,
    }
    with open(os.path.join(SAIDA, "proveniencia.json"), "w", encoding="utf-8") as f:
        json.dump(prov, f, ensure_ascii=False, indent=2)

    if args.json_completo:
        os.makedirs(os.path.dirname(os.path.abspath(args.json_completo)), exist_ok=True)
        with open(args.json_completo, "w", encoding="utf-8") as f:
            json.dump({"municipios": saida_munis, "localidades": completo}, f, ensure_ascii=False)

    print("municipios=%d localidades=%d erros=%d" % (len(saida_munis), total_loc, len(erros)))
    for e in erros[:20]:
        print("ERRO:", e)
    return 1 if erros else 0


if __name__ == "__main__":
    sys.exit(main())
