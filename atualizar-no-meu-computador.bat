@echo off
rem Sem disfarce (regra do dono, 15/12/2026): o robo se identifica,
rem faz 1 pedido por estado e para no primeiro bloqueio da Caixa.
cd /d "%~dp0"
set "UA=ReginaldoRossoBot/1.0 (+https://reginaldorosso.com.br; robo de consulta de imoveis da Caixa)"
set "BASE=https://venda-imoveis.caixa.gov.br"
echo Baixando imoveis da Caixa (RS e SC)...
for %%U in (RS SC) do (
  curl -sL -A "%UA%" --max-time 180 -f "%BASE%/listaweb/Lista_imoveis_%%U.csv" -o "raw-%%U.csv"
  if errorlevel 1 (
    del "raw-%%U.csv" >NUL 2>&1
    echo   %%U: a Caixa bloqueou ou nao mandou a lista. Parando aqui, sem nova tentativa.
    goto fim
  )
  for %%S in ("raw-%%U.csv") do echo   %%U baixado: %%~zS bytes
  timeout /t 10 >NUL
)
:fim
echo.
echo Concluido! Suba os raw-*.csv que deram certo no GitHub.
pause
