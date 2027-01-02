# Robô de lances da VPS

Acompanha a **data de encerramento** dos imóveis de **Venda Online** da Caixa (RS e SC) e as **datas do 1º e do 2º leilão** dos imóveis de **Leilão SFI**, e manda essas datas para o site.

## Por que na VPS

Desde 28/11/2026 a Caixa bloqueia os servidores do GitHub (HTTP 403). Por isso os robôs antigos (`vigia-lances-descoberta.yml` e `vigia-lances-reta-final.yml`) não conseguiam mais ler nada.

Da VPS, o mesmo pedido identificado recebe a página normal. A data de encerramento já vem no HTML, no script do contador, então não precisa de navegador.

## Regras (do dono, 15/12/2026)

- O robô se identifica como `ReginaldoRossoBot/1.0`. Não usa disfarce de navegador.
- Faz um pedido por vez, com 5 segundos de pausa entre eles.
- Se a Caixa responder 403, 429 ou CAPTCHA, para na hora. Não repete, não resolve CAPTCHA e só tenta de novo no dia seguinte.
- A VPS não tem a senha do banco. Ela só envia um arquivo; quem grava no banco é o GitHub.

## Como funciona

1. **Descoberta (1 vez por dia, 10h20).** Lê a lista RS/SC que o robô da lista baixou (`~/lista-caixa/baixadas`). Abre a página de cada imóvel de Venda Online que ainda não tem data futura conhecida. A Caixa só mostra a data nas ~48 horas finais, então uma volta por dia pega todos com folga.
   Na mesma volta, lê a ficha dos leilões SFI que estão em `leiloes-sem-data.json` (lista escrita pelo gerador do site). Venda Online e leilões dividem o limite de 250 páginas por dia: fila maior que isso continua no dia seguinte. Ficha que veio sem data só é reaberta depois de 7 dias.
2. **Reta final (de 2 em 2 horas, 8h50 às 20h50).** Abre de novo só quem encerra nas próximas 4 horas, para pegar prorrogação.
3. Se alguma data mudou, a VPS envia `lances-vps/datas-fim.json` ao GitHub.
4. O workflow `lances-vps.yml` grava as datas no banco (só `data_fim` de imóveis de Venda Online que já existem) e, se mudou algo, manda regerar o site. As datas dos leilões não vão para o banco: o `gerar-imoveis.js` lê direto do arquivo.

## Arquivos

| Onde | O quê |
|---|---|
| `scraper/lances_vps.py` | Robô em Python, só biblioteca padrão (a VPS não precisa de pip) |
| `lances-vps/robo-vps.sh` | Roda o robô na VPS e envia o arquivo ao GitHub |
| `lances-vps/datas-fim.json` | Datas lidas, criado pelo robô (`datas_fim`: Venda Online; `pracas`: leilões) |
| `lances-vps/leiloes-sem-data.json` | Leilões sem data futura, criado pelo `gerar-imoveis.js` |
| `scraper/aplicar_lances_vps.py` | Grava as datas no banco (roda no GitHub) |
| `.github/workflows/lances-vps.yml` | Workflow que chama o script acima |

Na VPS, o robô fica em `~/lances-caixa/`. O `ESTADO.txt` mostra a última rodada, e o `robo.log` tem o histórico. O robô usa a mesma chave de envio do robô da lista (`~/lista-caixa/chave-github`).

## Instalar na VPS

```bash
mkdir -p ~/lances-caixa
curl -fsSL https://raw.githubusercontent.com/stivenaluguel-cyber/Reginaldo-Rosso-/main/lances-vps/robo-vps.sh -o ~/lances-caixa/robo-vps.sh
chmod 755 ~/lances-caixa/robo-vps.sh
```

Linhas do `crontab -e`:

```
20 10 * * * /home/stiven/lances-caixa/robo-vps.sh descoberta >/dev/null 2>&1
50 8-20/2 * * * /home/stiven/lances-caixa/robo-vps.sh reta-final >/dev/null 2>&1
```

## Desligar

Apague as duas linhas do `crontab -e` na VPS. Os workflows antigos continuam no GitHub só para rodar à mão.
