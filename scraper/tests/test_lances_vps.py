"""Robo de lances da VPS (scraper/lances_vps.py): sem rede, sem banco."""
import json
from datetime import datetime, timedelta

import pytest

import lances_vps as lv

AGORA = datetime(2026, 12, 16, 10, 0, tzinfo=lv.TZ_BRT)

PAGINA_COM_DATA = """<div id='divContador'></div>
<script>
function carregaContador(){
	$.post("venda-online/carregaContador.asp",
		{
			strLista: ("1@@" + "17/12/2026 18:00:00" + "||" + "0,00").replaceAll('@@', '_')
		},
</script>"""
PAGINA_SEM_DATA = PAGINA_COM_DATA.replace("17/12/2026 18:00:00", "")
# main() usa o relogio de verdade: data fixa vence e o teste quebra sozinho.
DAQUI_A_2_DIAS = (datetime.now(lv.TZ_BRT) + timedelta(days=2)).strftime("%d/%m/%Y")
PAGINA_DATA_FUTURA = PAGINA_COM_DATA.replace("17/12/2026", DAQUI_A_2_DIAS)
PAGINA_VAZIA = "<html><title>Caixa - Imoveis a venda</title><body></body></html>"
PAGINA_CAPTCHA = "<html><title>Radware Bot Manager Captcha</title><div data-sitekey='x'></div></html>"

CABECALHO = (
    " Lista de Imóveis da Caixa;;Data de geração:;15/12/2026;;;;;;;\n"
    " N° do imóvel;UF;Cidade;Bairro;Endereço;Preço;Valor de avaliação;Desconto;"
    "Financiamento;Descrição;Modalidade de venda;Link de acesso\n"
)


def _linha(numero, uf, modalidade):
    return (f" {numero} ;{uf} ;CIDADE ;CENTRO ;RUA A ;100.000,00;200.000,00;50.00;"
            f"Sim;Casa;{modalidade} ;https://venda-imoveis.caixa.gov.br/x?hdnimovel={numero}\n")


@pytest.fixture
def listas(tmp_path):
    rs = CABECALHO + _linha("10214912", "RS", "Venda Online") + _linha("111", "RS", "Leilão SFI - Edital Único") \
        + _linha("8444427528276", "RS", "Venda Online") + _linha("222", "RS", "Venda Direta Online")
    sc = CABECALHO + _linha("8555530894176", "SC", "Venda Online") + _linha("10214912", "SC", "Venda Online")
    (tmp_path / "Lista_imoveis_RS.csv").write_bytes(rs.encode("latin-1"))
    (tmp_path / "Lista_imoveis_SC.csv").write_bytes(sc.encode("latin-1"))
    return tmp_path


class TestExtrairData:
    def test_data_do_contador(self):
        assert lv.extrair_data_fim(PAGINA_COM_DATA) == "17/12/2026 18:00"

    def test_contador_sem_data_antes_das_48h(self):
        assert lv.extrair_data_fim(PAGINA_SEM_DATA) is None
        assert lv.tem_contador(PAGINA_SEM_DATA)

    def test_pagina_sem_dados(self):
        assert lv.extrair_data_fim(PAGINA_VAZIA) is None
        assert not lv.tem_contador(PAGINA_VAZIA)

    def test_data_impossivel(self):
        assert lv.extrair_data_fim(PAGINA_COM_DATA.replace("17/12/2026", "32/13/2026")) is None


def test_le_so_venda_online_sem_repetir(listas):
    assert lv.ler_venda_online(listas) == [
        ("10214912", "RS"), ("8444427528276", "RS"), ("8555530894176", "SC"),
    ]


def test_sem_listas(tmp_path):
    assert lv.ler_venda_online(tmp_path) == []


class TestCandidatos:
    IMOVEIS = [("1", "RS"), ("2", "RS"), ("3", "SC"), ("4", "SC")]

    def test_descoberta_pula_quem_ja_tem_data_futura(self):
        mapa = {"2": "17/12/2026 18:00", "3": "15/12/2026 18:00"}
        assert lv.candidatos("descoberta", self.IMOVEIS, mapa, AGORA) == ["1", "3", "4"]

    def test_reta_final_so_quem_encerra_em_4h_em_ordem(self):
        mapa = {"1": "16/12/2026 13:30", "2": "16/12/2026 11:00", "3": "16/12/2026 15:00",
                "4": "16/12/2026 09:00"}
        assert lv.candidatos("reta-final", self.IMOVEIS, mapa, AGORA) == ["2", "1"]

    def test_reta_final_ignora_quem_saiu_da_lista(self):
        mapa = {"9": "16/12/2026 11:00", "1": "16/12/2026 12:00"}
        assert lv.candidatos("reta-final", self.IMOVEIS, mapa, AGORA) == ["1"]


def test_podar_tira_encerrados_ha_mais_de_2_dias():
    mapa = {"1": "13/12/2026 18:00", "2": "15/12/2026 18:00", "3": "lixo"}
    assert lv.podar(mapa, AGORA) == {"2": "15/12/2026 18:00"}


class TestRodar:
    def _buscar(self, respostas, pedidos):
        def buscar(numero):
            pedidos.append(numero)
            r = respostas[numero]
            if isinstance(r, Exception):
                raise r
            return r
        return buscar

    def test_grava_data_e_respeita_pausa(self):
        pedidos, pausas = [], []
        respostas = {"1": (200, "text/html", PAGINA_COM_DATA), "2": (200, "text/html", PAGINA_SEM_DATA),
                     "3": (404, "text/html", PAGINA_VAZIA)}
        novo, r = lv.rodar("descoberta", [("1", "RS"), ("2", "RS"), ("3", "SC")], {}, AGORA,
                           buscar=self._buscar(respostas, pedidos), dormir=pausas.append, pausa=5, log=lambda m: None)
        assert novo == {"1": "17/12/2026 18:00"}
        assert pedidos == ["1", "2", "3"]
        assert pausas == [5, 5]
        assert (r["com_data"], r["sem_dados"], r["bloqueio"]) == (1, 1, None)

    @pytest.mark.parametrize("resposta", [
        (403, "text/html", "Forbidden"),
        (429, "text/html", "Too Many Requests"),
        (200, "text/html; charset=utf-8", PAGINA_CAPTCHA),
    ])
    def test_para_no_primeiro_bloqueio_sem_repetir(self, resposta):
        pedidos = []
        respostas = {"1": (200, "text/html", PAGINA_COM_DATA), "2": resposta, "3": (200, "text/html", PAGINA_COM_DATA)}
        novo, r = lv.rodar("descoberta", [("1", "RS"), ("2", "RS"), ("3", "SC")], {}, AGORA,
                           buscar=self._buscar(respostas, pedidos), dormir=lambda s: None, log=lambda m: None)
        assert pedidos == ["1", "2"]
        assert r["bloqueio"].startswith("2:")
        assert novo == {"1": "17/12/2026 18:00"}  # o que ja tinha lido fica

    def test_para_depois_de_3_erros_de_rede_seguidos(self):
        pedidos = []
        respostas = {str(i): OSError("timeout") for i in range(1, 6)}
        _, r = lv.rodar("descoberta", [(str(i), "RS") for i in range(1, 6)], {}, AGORA,
                        buscar=self._buscar(respostas, pedidos), dormir=lambda s: None, log=lambda m: None)
        assert pedidos == ["1", "2", "3"]
        assert r["erros"] == 3

    def test_reta_final_pega_prorrogacao(self):
        mapa = {"1": "16/12/2026 11:00"}
        pagina = PAGINA_COM_DATA.replace("17/12/2026 18:00:00", "16/12/2026 11:05:00")
        novo, r = lv.rodar("reta-final", [("1", "RS")], mapa, AGORA,
                           buscar=lambda n: (200, "text/html", pagina), dormir=lambda s: None, log=lambda m: None)
        assert novo == {"1": "16/12/2026 11:05"}
        assert r["mudaram"] == [("1", "16/12/2026 11:00", "16/12/2026 11:05")]

    def test_respeita_o_maximo(self):
        pedidos = []
        respostas = {str(i): (200, "text/html", PAGINA_SEM_DATA) for i in range(1, 6)}
        lv.rodar("descoberta", [(str(i), "RS") for i in range(1, 6)], {}, AGORA,
                 buscar=self._buscar(respostas, pedidos), dormir=lambda s: None, maximo=2, log=lambda m: None)
        assert pedidos == ["1", "2"]


class TestArquivo:
    def test_so_grava_quando_muda(self, tmp_path):
        arq = tmp_path / "lances-vps" / "datas-fim.json"
        assert lv.salvar(arq, {}, AGORA) is False
        assert not arq.exists()
        assert lv.salvar(arq, {"2": "17/12/2026 18:00", "1": "18/12/2026 18:00"}, AGORA) is True
        dados = json.loads(arq.read_text(encoding="utf-8"))
        assert list(dados["datas_fim"]) == ["1", "2"]
        assert lv.salvar(arq, {"1": "18/12/2026 18:00", "2": "17/12/2026 18:00"}, AGORA) is False

    def test_arquivo_ilegivel_recomeca(self, tmp_path):
        arq = tmp_path / "datas-fim.json"
        arq.write_text("{quebrado", encoding="utf-8")
        assert lv.carregar(arq) == {}


class TestMain:
    def test_descoberta_ponta_a_ponta(self, listas, tmp_path, monkeypatch):
        pedidos = []

        def buscar(numero, timeout=30):
            pedidos.append(numero)
            return (200, "text/html", PAGINA_DATA_FUTURA if numero == "10214912" else PAGINA_SEM_DATA)

        monkeypatch.setattr(lv, "buscar_pagina", buscar)
        monkeypatch.setattr(lv.time, "sleep", lambda s: None)
        saida = tmp_path / "saida" / "datas-fim.json"
        assert lv.main(["descoberta", "--listas", str(listas), "--saida", str(saida)]) == 0
        assert pedidos == ["10214912", "8444427528276", "8555530894176"]
        assert lv.carregar(saida) == {"10214912": f"{DAQUI_A_2_DIAS} 18:00"}

    def test_bloqueio_sai_com_2_e_guarda_o_que_leu(self, listas, tmp_path, monkeypatch):
        def buscar(numero, timeout=30):
            if numero == "8444427528276":
                return (403, "text/html", "Forbidden")
            return (200, "text/html", PAGINA_DATA_FUTURA)

        monkeypatch.setattr(lv, "buscar_pagina", buscar)
        monkeypatch.setattr(lv.time, "sleep", lambda s: None)
        saida = tmp_path / "datas-fim.json"
        assert lv.main(["descoberta", "--listas", str(listas), "--saida", str(saida)]) == 2
        assert lv.carregar(saida) == {"10214912": f"{DAQUI_A_2_DIAS} 18:00"}

    def test_sem_lista_sai_com_3(self, tmp_path):
        assert lv.main(["descoberta", "--listas", str(tmp_path), "--saida", str(tmp_path / "x.json")]) == 3


def test_robo_se_identifica_e_nao_finge_ser_navegador():
    assert lv.USER_AGENT.startswith("ReginaldoRossoBot/")
    for disfarce in ("Mozilla", "Chrome", "Safari", "AppleWebKit"):
        assert disfarce not in lv.USER_AGENT


# --- leiloes SFI -----------------------------------------------------------

PAGINA_LEILAO = """<html><body><h5>CIDADE</h5>
<p>Valor de avalia&ccedil;&atilde;o: R$ 400.000,00<br>Valor m&iacute;nimo de venda 1&ordm; Leil&atilde;o: R$ 400.000,00<br>
Valor mínimo de venda 2º Leilão: R$ 212.345,67</p>
<span><i class="fa fa-gavel"></i>&nbsp;Leiloeiro(a): FULANO DE TAL</span>
<span><i></i>&nbsp;Data do 1º Leilão - 24/02/2027 - 10h00</span><br>
<span><i></i>&nbsp;Data do 2&ordm; Leil&atilde;o - <b>02/03/2027</b> - 10h00</span>
<script>var x = "Data do 1º Leilão - 01/01/2001 - 10h00";</script></body></html>"""
PRACAS = {"primeira": {"data": "24/02/2027", "hora": "10:00", "valor": 400000.0},
          "segunda": {"data": "02/03/2027", "hora": "10:00", "valor": 212345.67}}


class TestLeiloes:
    def test_extrai_datas_e_valores(self):
        assert lv.extrair_pracas(PAGINA_LEILAO) == PRACAS

    def test_sem_data_ou_data_impossivel(self):
        assert lv.extrair_pracas(PAGINA_VAZIA) is None
        assert lv.extrair_pracas("Valor mínimo de venda 1º Leilão: R$ 10,00") is None
        assert lv.extrair_pracas("Data do 1º Leilão - 32/13/2027") is None
        assert lv.extrair_pracas("") is None

    def test_le_so_leilao_sfi(self, listas):
        assert lv.ler_leiloes(listas) == [("111", "RS")]

    def test_fila_pula_fora_da_lista_e_lido_ha_pouco(self):
        lista = [("1", "RS"), ("2", "RS"), ("3", "SC")]
        pracas = {"2": {"lido_em": "15/12/2026"}, "3": {"lido_em": "01/12/2026"}}
        assert lv.candidatos_leilao(["1", "1", "2", "3", "9"], lista, pracas, AGORA) == ["1", "3"]

    def _rodar(self, respostas, pausas=None):
        pedidos = []

        def buscar(n):
            pedidos.append(n)
            return respostas[n]
        novo, r = lv.rodar_leiloes(list(respostas), {}, AGORA, buscar=buscar,
                                   dormir=(pausas if pausas is not None else []).append, log=lambda m: None)
        return novo, r, pedidos

    def test_guarda_o_que_leu_com_pausa_antes_de_cada_um(self):
        pausas = []
        novo, r, _ = self._rodar({"1": (200, "text/html", PAGINA_LEILAO), "2": (200, "text/html", PAGINA_VAZIA),
                                  "3": (500, "text/html", "erro")}, pausas)
        assert novo == {"1": {**PRACAS, "lido_em": "16/12/2026"}, "2": {"lido_em": "16/12/2026"}}
        assert (r["com_data"], r["sem_dados"], pausas) == (1, 2, [5.0, 5.0, 5.0])

    @pytest.mark.parametrize("resposta", [(403, "text/html", "x"), (429, "text/html", "x"),
                                          (200, "text/html", PAGINA_CAPTCHA)])
    def test_para_no_primeiro_bloqueio(self, resposta):
        novo, r, pedidos = self._rodar({"1": (200, "text/html", PAGINA_LEILAO), "2": resposta,
                                        "3": (200, "text/html", PAGINA_LEILAO)})
        assert pedidos == ["1", "2"] and list(novo) == ["1"] and r["bloqueio"].startswith("2:")

    def test_para_se_as_primeiras_10_vierem_sem_data(self):
        vazia, cheia = (200, "text/html", PAGINA_VAZIA), (200, "text/html", PAGINA_LEILAO)
        novo, r, pedidos = self._rodar({str(i): vazia for i in range(1, 30)})
        assert len(pedidos) == 10 and novo == {} and r["formato_estranho"]
        # com uma data achada antes, ficha sem data e normal: segue ate o fim
        novo, r, pedidos = self._rodar({"0": cheia, **{str(i): vazia for i in range(1, 30)}})
        assert len(pedidos) == 30 and len(novo) == 30 and not r["formato_estranho"]

    def _main(self, listas, tmp_path, monkeypatch, buscar, *extra, fila=("111", "999")):
        monkeypatch.setattr(lv, "buscar_pagina", buscar)
        monkeypatch.setattr(lv.time, "sleep", lambda s: None)
        saida = tmp_path / "s" / "datas-fim.json"
        saida.parent.mkdir(exist_ok=True)
        (saida.parent / lv.FILA_LEILOES).write_text(json.dumps({"numeros": list(fila)}), encoding="utf-8")
        return lv.main(["descoberta", "--listas", str(listas), "--saida", str(saida), *extra]), saida

    def test_descoberta_le_venda_online_e_depois_leiloes(self, listas, tmp_path, monkeypatch):
        pedidos = []

        def buscar(n, timeout=30):
            pedidos.append(n)
            return (200, "text/html", PAGINA_LEILAO if n == "111" else PAGINA_COM_DATA)
        rc, saida = self._main(listas, tmp_path, monkeypatch, buscar)
        assert rc == 0 and pedidos[-1] == "111" and len(pedidos) == 4
        assert lv.carregar_pracas(saida)["111"]["segunda"] == PRACAS["segunda"]
        # a reta final regrava datas_fim e nao pode apagar as pracas
        assert lv.salvar(saida, {"1": "18/12/2026 18:00"}, AGORA) is True
        assert "111" in lv.carregar_pracas(saida)

    def test_limite_diario_e_dividido(self, listas, tmp_path, monkeypatch):
        pedidos = []

        def buscar(n, timeout=30):
            pedidos.append(n)
            return (200, "text/html", PAGINA_SEM_DATA)
        self._main(listas, tmp_path, monkeypatch, buscar, "--max", "3")
        assert "111" not in pedidos

    def test_bloqueio_na_venda_online_nao_abre_leilao(self, listas, tmp_path, monkeypatch):
        pedidos = []

        def buscar(n, timeout=30):
            pedidos.append(n)
            return (403, "text/html", "Forbidden")
        rc, _ = self._main(listas, tmp_path, monkeypatch, buscar)
        assert rc == 2 and len(pedidos) == 1

    def test_bloqueio_no_leilao_sai_com_2(self, listas, tmp_path, monkeypatch):
        def buscar(n, timeout=30):
            return (403, "text/html", "x") if n == "111" else (200, "text/html", PAGINA_DATA_FUTURA)
        rc, saida = self._main(listas, tmp_path, monkeypatch, buscar)
        assert rc == 2 and lv.carregar(saida)["10214912"] == f"{DAQUI_A_2_DIAS} 18:00"

    def test_sem_fila_nada_muda(self, tmp_path):
        assert lv.carregar_fila(tmp_path / "x.json") == []
        assert lv.carregar_pracas(tmp_path / "x.json") == {}
