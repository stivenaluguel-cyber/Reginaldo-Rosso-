#!/usr/bin/env bash
# Robo de lances da VPS: data de encerramento da Venda Online da Caixa.
# Como funciona e como instalar: lances-vps/LEIA-ME.md
#
# Uso: robo-vps.sh descoberta | reta-final
#
# 1. Atualiza uma copia leve do repositorio (so lances-vps/ e o robo em Python).
# 2. Roda scraper/lances_vps.py, que le a pagina de cada imovel na Caixa
#    (robo identificado, um pedido por vez, para no primeiro bloqueio).
# 3. Se alguma data mudou, envia lances-vps/datas-fim.json ao GitHub. La, o
#    workflow lances-vps.yml grava no banco e manda regerar o site.
#
# Se a Caixa bloquear, o robo para e nao tenta de novo ate o dia seguinte.
set -u

MODO="${1:-}"
case "$MODO" in
  descoberta|reta-final) ;;
  *) echo "uso: $0 descoberta|reta-final" >&2; exit 64 ;;
esac

BASE="${LANCES_BASE:-$HOME/lances-caixa}"
LISTAS="${LANCES_LISTAS:-$HOME/lista-caixa/baixadas}"
CHAVE="${LANCES_CHAVE:-$HOME/lista-caixa/chave-github}"
REPO_URL="${LANCES_REPO_URL:-git@github.com:stivenaluguel-cyber/Reginaldo-Rosso-.git}"
REPO="$BASE/repo"
LOG="$BASE/robo.log"
ARQ="lances-vps/datas-fim.json"
HOJE=$(date '+%Y-%m-%d')
export GIT_SSH_COMMAND="ssh -i $CHAVE -o IdentitiesOnly=yes -o StrictHostKeyChecking=accept-new -o BatchMode=yes"

mkdir -p "$BASE"
log() { echo "$(date '+%Y-%m-%d %H:%M:%S') [$MODO] $*" >> "$LOG"; }
estado() { echo "$(date '+%Y-%m-%d %H:%M:%S') [$MODO] $*" > "$BASE/ESTADO.txt"; }

# Log pequeno: passou de 1 MB, fica so o final.
if [ -f "$LOG" ] && [ "$(wc -c < "$LOG")" -gt 1048576 ]; then
  tail -n 3000 "$LOG" > "$LOG.tmp" && mv -f "$LOG.tmp" "$LOG"
fi

# Um robo de lances por vez (descoberta e reta final dividem a trava).
exec 9>"$BASE/.trava"
flock -n 9 || { log "outro robo de lances rodando: pulei"; exit 0; }

# Bloqueio de hoje: nao insiste ate amanha.
if [ -e "$BASE/.bloqueado-$HOJE" ]; then
  log "a Caixa bloqueou hoje: so volto amanha"
  exit 0
fi

preparar_repo() {
  if [ ! -d "$REPO/.git" ]; then
    [ -e "$REPO" ] && mv "$REPO" "$REPO.quebrado.$(date +%s)"
    git clone -q --filter=blob:none --no-checkout --depth 1 --branch main "$REPO_URL" "$REPO" >> "$LOG" 2>&1 || return 1
    git -C "$REPO" sparse-checkout set --no-cone '/lances-vps/' '/scraper/lances_vps.py' '/scraper/bloqueio_caixa.py' >> "$LOG" 2>&1 || return 1
    git -C "$REPO" config user.name "Robo de lances da Caixa (VPS)"
    git -C "$REPO" config user.email "robo-lances-caixa@vps.invalid"
  fi
  git -C "$REPO" fetch -q --depth 1 origin main >> "$LOG" 2>&1 || return 1
  git -C "$REPO" checkout -q -B main origin/main >> "$LOG" 2>&1 || return 1
  git -C "$REPO" reset -q --hard origin/main >> "$LOG" 2>&1 || return 1
}

if ! preparar_repo; then
  log "falha ao atualizar a copia do repositorio"
  estado "FALHA: nao consegui atualizar a copia do repositorio"
  exit 1
fi

python3 "$REPO/scraper/lances_vps.py" "$MODO" --listas "$LISTAS" --saida "$REPO/$ARQ" >> "$LOG" 2>&1
RC=$?
SITUACAO="OK"
case "$RC" in
  0) ;;
  2) touch "$BASE/.bloqueado-$HOJE"
     find "$BASE" -maxdepth 1 -name '.bloqueado-*' -mtime +7 -delete 2>/dev/null
     SITUACAO="BLOQUEADO pela Caixa (volto amanha)"
     log "a Caixa bloqueou o robo: parei e so volto amanha" ;;
  3) log "sem lista RS/SC baixada: nada a fazer"; estado "SEM LISTA"; exit 0 ;;
  *) log "erro no robo (codigo $RC)"; estado "FALHA: robo saiu com codigo $RC"; exit 1 ;;
esac

if [ -z "$(git -C "$REPO" status --porcelain -- "$ARQ")" ]; then
  log "nenhuma data mudou"
  estado "$SITUACAO: nenhuma data mudou"
  exit 0
fi

# Guarda o arquivo fora da copia: se o envio for recusado, refaz sobre a main nova.
cp -f "$REPO/$ARQ" "$BASE/datas-fim.pendente.json"
for tentativa in 1 2 3; do
  if [ "$tentativa" -gt 1 ]; then
    sleep 15
    preparar_repo || continue
    cp -f "$BASE/datas-fim.pendente.json" "$REPO/$ARQ"
  fi
  git -C "$REPO" add -- "$ARQ"
  git -C "$REPO" commit -q -m "lances-vps ($MODO): datas de encerramento da Venda Online" >> "$LOG" 2>&1
  if git -C "$REPO" push -q origin HEAD:main >> "$LOG" 2>&1; then
    rm -f "$BASE/datas-fim.pendente.json"
    log "enviado ao GitHub: commit $(git -C "$REPO" rev-parse --short HEAD)"
    estado "$SITUACAO: datas enviadas"
    exit 0
  fi
  log "envio ao GitHub recusado (tentativa $tentativa)"
done

estado "FALHA: nao consegui enviar ao GitHub (chave de envio?)"
exit 1
