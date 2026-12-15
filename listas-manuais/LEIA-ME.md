# Lista oficial da Caixa

Desde 28/11/2026 a Caixa bloqueia os robôs que rodam nos servidores do GitHub. Por isso a lista chega por outro caminho.

**Automático (padrão):** todo dia às 9h10 (Brasília), a VPS baixa as listas de RS e SC, se identificando como robô, e envia para esta pasta. Se falhar, tenta de novo às 14h10 e às 19h10. Script na VPS: `~/lista-caixa/robo.sh`. A última rodada fica registrada em `ULTIMA-BAIXA.txt`, aqui nesta pasta, e em `~/lista-caixa/ESTADO.txt`, na VPS. Se a Caixa bloquear a VPS, o robô para sem insistir, e o alarme de 36 h do workflow "Gerar Páginas de Imóveis" fica vermelho.

**À mão (só se a VPS falhar):**

1. Baixe as listas de **RS** e **SC** no navegador: https://venda-imoveis.caixa.gov.br/sistema/download-lista.asp
2. Aqui nesta pasta, no site do GitHub: **Add file → Upload files**, arraste os arquivos e clique em **Commit changes**. Pode manter o nome que o navegador deu, por exemplo `Lista_imoveis_RS (2).csv`.
3. Pronto. O robô (Actions → "Lista manual da Caixa") confere os arquivos, grava e publica o site em alguns minutos.

Regras do robô:
- Cada lista vale por até 3 dias, contados da data de geração escrita no arquivo.
- Pode subir RS e SC em dias diferentes. Enquanto faltar uma das duas, o robô só avisa e não grava nada.
- Se um estado cair mais de 20%, o robô para. Se a queda for real, rode o workflow à mão com `GRAVAR` e o campo `liberar_queda` (exemplo: `SC:150`).
- Depois de gravar, o robô deixa só `Lista_imoveis_RS.csv` e `Lista_imoveis_SC.csv` aqui.
