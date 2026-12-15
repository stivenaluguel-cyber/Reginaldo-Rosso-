# Lista da Caixa baixada à mão

A Caixa bloqueia o robô desde 28/11/2026. Para atualizar o site:

1. Baixe as listas de **RS** e **SC** no navegador: https://venda-imoveis.caixa.gov.br/sistema/download-lista.asp
2. Aqui nesta pasta, no site do GitHub: **Add file → Upload files**, arraste os arquivos e clique em **Commit changes**. Pode manter o nome que o navegador deu, por exemplo `Lista_imoveis_RS (2).csv`.
3. Pronto. O robô (Actions → "Lista manual da Caixa") confere os arquivos, grava e publica o site em alguns minutos.

Regras do robô:
- Cada lista vale por até 3 dias, contados da data de geração escrita no arquivo.
- Pode subir RS e SC em dias diferentes. Enquanto faltar uma das duas, o robô só avisa e não grava nada.
- Se um estado cair mais de 20%, o robô para. Se a queda for real, rode o workflow à mão com `GRAVAR` e o campo `liberar_queda` (exemplo: `SC:150`).
- Depois de gravar, o robô deixa só `Lista_imoveis_RS.csv` e `Lista_imoveis_SC.csv` aqui.
