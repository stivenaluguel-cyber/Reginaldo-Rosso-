#!/bin/bash
# ============================================================
#  Atualizar imoveis Caixa - rode no SEU Mac
#  Baixa as listas reais da Caixa (RS e SC) e salva raw-RS.csv
#  e raw-SC.csv. Depois suba esses 2 arquivos no GitHub.
#
#  Sem disfarce (regra do dono, 15/12/2026): o robo se identifica,
#  faz 1 pedido por estado e para no primeiro bloqueio da Caixa.
# ============================================================
cd "$(dirname "$0")"
UA="ReginaldoRossoBot/1.0 (+https://reginaldorosso.com.br; robo de consulta de imoveis da Caixa)"
BASE="https://venda-imoveis.caixa.gov.br"

echo "============================================"
echo " Baixando imoveis da Caixa (RS e SC)"
echo "============================================"
echo ""

for UF in RS SC; do
  CODE=$(curl -sL -A "$UA" --connect-timeout 30 --max-time 180 \
    -w "%{http_code}" -o "raw-${UF}.csv" \
    "$BASE/listaweb/Lista_imoveis_${UF}.csv" || echo 000)
  SZ=$(wc -c < "raw-${UF}.csv" 2>/dev/null | tr -d ' ')
  [ -z "$SZ" ] && SZ=0
  echo "  $UF: HTTP $CODE -> $SZ bytes"
  if [ "$CODE" != "200" ] || [ "$SZ" -lt 5000 ] || \
     grep -qiE "radware|__uzdbm|data-sitekey|<html" "raw-${UF}.csv"; then
    rm -f "raw-${UF}.csv"
    echo "  $UF: a Caixa bloqueou ou nao mandou a lista. Parando aqui, sem nova tentativa."
    break
  fi
  echo "  $UF: OK!"
  echo ""
  sleep 10
done

echo "============================================"
echo " Concluido!"
echo " Suba os raw-*.csv que deram OK no GitHub."
echo "============================================"
echo ""
read -p "Pressione Enter para sair..."
