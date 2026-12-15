import os
from dotenv import load_dotenv

load_dotenv()

# -- Banco de Dados ---
DATABASE_URL = os.getenv("DATABASE_URL", "postgresql://usuario:senha@localhost:5432/caixa_imoveis")

# -- Backblaze B2 (S3-compatible storage) ---
AWS_ACCESS_KEY_ID     = os.getenv("AWS_ACCESS_KEY_ID", "")
AWS_SECRET_ACCESS_KEY = os.getenv("AWS_SECRET_ACCESS_KEY", "")
AWS_REGION            = os.getenv("AWS_REGION", "us-east-005")
S3_ENDPOINT_URL       = os.getenv("S3_ENDPOINT_URL", "https://s3.us-east-005.backblazeb2.com")
S3_BUCKET_NAME        = os.getenv("S3_BUCKET_NAME", "reginaldo-rosso-docs")

# mantido por compatibilidade (nao utilizado com B2)
CF_ACCOUNT_ID = os.getenv("CF_ACCOUNT_ID", "")

# -- CAPTCHA ---
# Desligado por padrao (15/12/2026): o robo nao resolve CAPTCHA da Caixa.
# A lista oficial chega pela VPS (listas-manuais/). Religar so de proposito.
CAPTCHA_PROVIDER   = os.getenv("CAPTCHA_PROVIDER", "nenhum")
CAPSOLVER_API_KEY  = os.getenv("CAPSOLVER_API_KEY", "")
TWOCAPTCHA_API_KEY = os.getenv("TWOCAPTCHA_API_KEY", "")

# -- Pipeline ---
MAX_WORKERS = int(os.getenv("MAX_WORKERS", "2"))
MAX_RETRIES = int(os.getenv("MAX_RETRIES", "3"))
HEADLESS    = os.getenv("HEADLESS", "true").lower() == "true"
TIMEOUT_MS  = int(os.getenv("TIMEOUT_MS", "60000"))

# -- URLs ---
CAIXA_BASE_URL    = "https://venda-imoveis.caixa.gov.br"
CAIXA_CSV_URL     = "https://venda-imoveis.caixa.gov.br/listaweb/Lista_imoveis_{estado}.csv"

# Aliases usados pelos modulos etapa1_csv e etapa2_scraper
URL_CSV_CAIXA    = "https://venda-imoveis.caixa.gov.br/listaweb/Lista_imoveis_SP.csv"
URL_BASE_DETALHE = "https://venda-imoveis.caixa.gov.br/sistema/detalhe-imovel.asp?hdnimovel="

# -- Navegador ---
# Robo identificado (15/12/2026, regra do dono: sem disfarce). Mesmo nome do
# robo da VPS que baixa a lista. A etapa 2 (PDFs e paginas de detalhe, usada
# pelos vigia-lances e pelo reconciliar) so usa este. Fixo de proposito: nao
# ha variavel de ambiente para voltar a se passar por navegador.
USER_AGENT_ROBO = (
    "ReginaldoRossoBot/1.0 "
    "(+https://reginaldorosso.com.br; robo de consulta de imoveis da Caixa)"
)

# Legado: User-Agent de navegador. A etapa 2 nao usa mais; ainda aparece
# em etapa1_csv.py e sonda_lance_venda_online.py.
USER_AGENT = (
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
    "AppleWebKit/537.36 (KHTML, like Gecko) "
    "Chrome/124.0.0.0 Safari/537.36"
)
LOCALE   = "pt-BR"
TIMEZONE = "America/Sao_Paulo"


# -- LGPD: fotos-documento -------------------------------------------
# IDs de imoveis cujas fotos sao prints de documentos (matriculas, fichas
# com dados pessoais de ex-mutuarios). Espelha EXCLUIR_FOTOS em
# gerar-imoveis.js e EXCLUIR_FOTOS_HTML em imoveis.html - sincronize
# manualmente os 3 lugares ao adicionar novos casos.
EXCLUIR_FOTOS_LGPD = {
    "10202963",  # Dom Pedrito - Getulio Vargas - print exibe nome de pessoa fisica
}
