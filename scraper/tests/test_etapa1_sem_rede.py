"""Com a lista oficial trazida pela VPS (CSV_LOCAL_DIR), a etapa 1 nao abre
nenhuma conexao com o site da Caixa: nem httpx, nem curl, nem navegador."""
import asyncio
from datetime import datetime
from types import SimpleNamespace

import pytest

import etapa1_csv as e1

CABECALHO = (" N do imovel;UF;Cidade;Bairro;Endereco;Preco;Valor de avaliacao;"
             "Desconto;Financiamento;Descricao;Modalidade de venda;Link de acesso")


def _lista(uf, n, gerada):
    base = 8000000000000 if uf == "RS" else 8100000000000
    linhas = [f"Lista de Imoveis da Caixa;;Data de geracao:;{gerada};;;;;;", "", CABECALHO]
    linhas += [f" {base + i};{uf};PORTO ALEGRE;CENTRO;RUA X;100.000,00;200.000,00;50.0;Nao;Casa;Venda Online;http://x"
               for i in range(n)]
    return "\r\n".join(linhas).encode("latin-1")


@pytest.fixture
def lista_da_vps(tmp_path, monkeypatch):
    hoje = datetime.now().strftime("%d/%m/%Y")
    (tmp_path / "Lista_imoveis_RS.csv").write_bytes(_lista("RS", 95, hoje))
    (tmp_path / "Lista_imoveis_SC.csv").write_bytes(_lista("SC", 90, hoje))
    monkeypatch.setenv("CSV_LOCAL_DIR", str(tmp_path))
    monkeypatch.delenv("LIBERAR_QUEDA", raising=False)
    monkeypatch.setattr(e1, "ESTADOS", ["RS", "SC"])
    monkeypatch.setattr(e1, "ESTADOS_PRIORIDADE", ["RS", "SC"], raising=False)
    monkeypatch.setattr(e1, "_ler_snapshot_anterior", lambda: {})
    monkeypatch.setattr(e1, "_persistir_snapshot_csv_oficial", lambda *a, **k: None)
    monkeypatch.setattr(e1, "_persistir_paridade", lambda *a, **k: None)
    chamadas = []
    banco = SimpleNamespace(
        init_db=lambda: None,
        get_ids_by_uf=lambda ufs: set(),
        limpar_suspeita=lambda ids: chamadas.append(("limpar_suspeita", len(ids))),
        reativar_disponiveis=lambda ids: chamadas.append(("reativar", len(ids))),
        marcar_suspeitos=lambda ids: chamadas.append(("suspeitos", len(ids))),
        upsert_imoveis_bulk=lambda imoveis: chamadas.append(("upsert", len(imoveis))),
        upsert_imovel=lambda im: None,
        update_csv_parsed_bulk=lambda imoveis: chamadas.append(("csv_parsed", len(imoveis))),
    )
    monkeypatch.setattr(e1, "db", banco)
    return chamadas


@pytest.fixture
def sem_caixa(monkeypatch):
    def proibido(*a, **k):
        raise AssertionError("tentou acessar o site da Caixa")

    async def proibido_async(*a, **k):
        raise AssertionError("tentou acessar o site da Caixa")

    monkeypatch.setattr(e1, "_download_via_httpx", proibido_async)
    monkeypatch.setattr(e1, "_download_via_curl", proibido_async)
    monkeypatch.setattr(e1, "_baixar_csv_estado", proibido_async)
    monkeypatch.setattr(e1, "async_playwright", proibido)
    monkeypatch.setattr(e1.httpx, "AsyncClient", proibido)


def test_lista_da_vps_dispensa_a_rede(lista_da_vps, sem_caixa):
    resultado = asyncio.run(e1._executar())
    assert sorted(resultado["estados_ok"]) == ["RS", "SC"]
    assert resultado["estados_falha"] == []
    assert resultado["total_csv"] == 185
    assert ("upsert", 185) in lista_da_vps


def test_lista_da_vps_velha_para_sem_tentar_a_caixa(lista_da_vps, sem_caixa, tmp_path):
    (tmp_path / "Lista_imoveis_SC.csv").write_bytes(_lista("SC", 90, "01/11/2026"))
    with pytest.raises(RuntimeError, match="SC"):
        asyncio.run(e1._executar())
