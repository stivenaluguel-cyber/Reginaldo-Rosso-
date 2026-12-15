-- =====================================================================
-- Reginaldo Rosso: base territorial RS + SC (estado > municipio > distrito
-- > bairro/localidade), com apelidos, fontes e ligacao imovel -> territorio.
--
-- Tudo num schema proprio (regi_geo). O projeto Supabase e compartilhado com
-- outro site, entao esta migration NAO toca em nenhuma tabela existente:
-- so cria. Sem DROP, sem ALTER em objeto que ja existe, sem DELETE.
--
-- Acesso: RLS ligado em todas as tabelas e nenhuma policy. Resultado:
-- anon e authenticated nao leem nem escrevem; so o service role (backend,
-- scripts) acessa. O schema tambem nao precisa ser exposto na API.
--
-- Desfazer: supabase/rollback/20261215000000_regi_geo_territorial_down.sql
-- (fora da pasta migrations de proposito, para nunca rodar sozinho).
-- Carga dos dados: territorial/scripts/gerar_seed_sql.py (upsert, idempotente).
-- =====================================================================

create schema if not exists regi_geo;
comment on schema regi_geo is 'Base territorial RS+SC do site Reginaldo Rosso (municipios, distritos, bairros e localidades com fonte). Ver docs/territorial/.';

create table if not exists regi_geo.estados (
  uf            char(2) primary key check (uf in ('RS', 'SC')),
  codigo_ibge   char(2) not null unique,
  nome          text not null,
  municipios_ibge integer not null check (municipios_ibge > 0)
);

create table if not exists regi_geo.municipios (
  codigo_ibge          char(7) primary key check (codigo_ibge ~ '^(42|43)[0-9]{5}$'),
  uf                   char(2) not null references regi_geo.estados (uf),
  nome                 text not null,
  slug                 text not null check (slug ~ '^[a-z0-9-]+$'),
  populacao_2022       integer check (populacao_2022 is null or populacao_2022 >= 0),
  regiao_imediata      text,
  regiao_intermediaria text,
  lat                  double precision check (lat is null or lat between -34 and -25),
  lon                  double precision check (lon is null or lon between -58 and -48),
  status_cobertura     text not null check (status_cobertura in ('bairros_oficiais', 'bairros_nao_oficiais', 'distritos_e_localidades_rurais', 'so_distritos')),
  fonte                text not null default 'IBGE API de Localidades',
  data_coleta          date not null,
  constraint municipios_uf_codigo check (substr(codigo_ibge, 1, 2) = case uf when 'RS' then '43' else '42' end),
  constraint municipios_slug_unico unique (uf, slug)
);

create table if not exists regi_geo.distritos (
  codigo_ibge      text primary key check (codigo_ibge ~ '^[0-9]{9}$'),
  municipio_codigo char(7) not null references regi_geo.municipios (codigo_ibge),
  nome             text not null,
  sede             boolean not null default false,
  fonte_url        text,
  constraint distritos_do_municipio check (substr(codigo_ibge, 1, 7) = municipio_codigo)
);

create table if not exists regi_geo.localidades (
  id                 text primary key check (id ~ '^(rs|sc)-[0-9]{7}-[a-z0-9-]+$'),
  municipio_codigo   char(7) not null references regi_geo.municipios (codigo_ibge),
  distrito_codigo    text references regi_geo.distritos (codigo_ibge),
  subdistrito_codigo text check (subdistrito_codigo is null or subdistrito_codigo ~ '^[0-9]{11}$'),
  nome               text not null,
  nome_normalizado   text not null,
  slug               text not null check (slug ~ '^[a-z0-9-]+$'),
  categoria          text not null check (categoria in ('bairro', 'distrito', 'praia_balneario', 'loteamento_condominio', 'localidade_rural')),
  subcategoria       text not null,
  tipo_origem        text not null,           -- classificacao original da fonte, preservada
  oficial_ibge       boolean not null default false,
  distrito_sede      boolean not null default false,
  confianca          text not null check (confianca in ('alta', 'media', 'baixa')),
  populacao_2022     integer check (populacao_2022 is null or populacao_2022 >= 0),
  ceps               text[] not null default '{}',
  lat                double precision,
  lon                double precision,
  fonte_principal    text not null,
  fonte_url          text,
  data_coleta        date not null,
  data_validacao     date,                    -- so quando a confianca e alta ou media
  constraint localidades_slug_unico unique (municipio_codigo, slug),
  constraint localidades_id_do_municipio check (substr(id, 4, 7) = municipio_codigo)
);
create index if not exists localidades_nome_normalizado_idx on regi_geo.localidades (municipio_codigo, nome_normalizado);
create index if not exists localidades_categoria_idx on regi_geo.localidades (categoria, subcategoria);

-- Outros nomes da mesma localidade (grafia da Caixa, nome popular, nome antigo)
create table if not exists regi_geo.localidade_aliases (
  localidade_id     text not null references regi_geo.localidades (id) on delete cascade,
  alias             text not null,
  alias_normalizado text not null,
  origem            text not null default 'base',   -- base | caixa | manual
  primary key (localidade_id, alias_normalizado)
);
create index if not exists localidade_aliases_busca_idx on regi_geo.localidade_aliases (alias_normalizado);

-- Uma linha por fonte que sustenta a localidade
create table if not exists regi_geo.localidade_fontes (
  localidade_id text not null references regi_geo.localidades (id) on delete cascade,
  fonte         text not null,                -- ex.: IBGE (distritos), OpenStreetMap, CEP (OpenCEP), Lei municipal
  referencia    text not null default '',     -- ex.: OSM relation/7656765, IBGE distrito 430003405
  url           text,
  data_coleta   date not null,
  primary key (localidade_id, fonte, referencia)
);

-- Ligacao imovel da Caixa -> territorio. O imovel mora em outro banco
-- (imoveis_caixa no Neon), entao aqui nao ha chave estrangeira para ele.
create table if not exists regi_geo.imovel_localizacao (
  imovel_id        text primary key check (imovel_id ~ '^[0-9]+$'),
  uf               char(2) not null references regi_geo.estados (uf),
  municipio_codigo char(7) not null references regi_geo.municipios (codigo_ibge),
  localidade_id    text references regi_geo.localidades (id),
  metodo           text not null,             -- exata, expandida, sem_prefixo, nucleo, parenteses_*, ambiguo_*, sem_correspondencia
  cidade_caixa     text,
  bairro_caixa     text,
  atualizado_em    timestamptz not null default now()
);
create index if not exists imovel_localizacao_localidade_idx on regi_geo.imovel_localizacao (localidade_id);
create index if not exists imovel_localizacao_municipio_idx on regi_geo.imovel_localizacao (municipio_codigo);

-- Resumo por municipio (respeita RLS de quem consulta)
create or replace view regi_geo.cobertura_municipio
with (security_invoker = true) as
select
  m.uf,
  m.codigo_ibge,
  m.nome,
  m.status_cobertura,
  count(l.id)                                                          as localidades,
  count(l.id) filter (where l.categoria = 'bairro' and l.subcategoria = 'oficial')            as bairros_oficiais,
  count(l.id) filter (where l.categoria = 'bairro' and l.subcategoria = 'denominacao_popular') as bairros_populares,
  count(l.id) filter (where l.categoria = 'distrito')                  as distritos_e_subdistritos,
  count(l.id) filter (where l.categoria = 'localidade_rural')          as localidades_rurais,
  count(l.id) filter (where l.categoria = 'loteamento_condominio')     as loteamentos_condominios,
  count(l.id) filter (where l.categoria = 'praia_balneario')           as praias_balnearios,
  count(l.id) filter (where l.confianca = 'alta')                      as confianca_alta,
  count(l.id) filter (where l.confianca = 'baixa')                     as confianca_baixa
from regi_geo.municipios m
left join regi_geo.localidades l on l.municipio_codigo = m.codigo_ibge
group by m.uf, m.codigo_ibge, m.nome, m.status_cobertura;

-- RLS ligado, sem policy: ninguem alem do service role acessa
alter table regi_geo.estados            enable row level security;
alter table regi_geo.municipios         enable row level security;
alter table regi_geo.distritos          enable row level security;
alter table regi_geo.localidades        enable row level security;
alter table regi_geo.localidade_aliases enable row level security;
alter table regi_geo.localidade_fontes  enable row level security;
alter table regi_geo.imovel_localizacao enable row level security;

-- Os papeis anon/authenticated so existem no Supabase; no Postgres puro o bloco nao faz nada.
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on schema regi_geo from anon';
    execute 'revoke all on all tables in schema regi_geo from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on schema regi_geo from authenticated';
    execute 'revoke all on all tables in schema regi_geo from authenticated';
  end if;
end
$$;

insert into regi_geo.estados (uf, codigo_ibge, nome, municipios_ibge) values
  ('RS', '43', 'Rio Grande do Sul', 497),
  ('SC', '42', 'Santa Catarina', 295)
on conflict (uf) do nothing;
