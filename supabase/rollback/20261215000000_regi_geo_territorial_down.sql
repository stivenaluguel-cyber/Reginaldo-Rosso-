-- =====================================================================
-- DESFAZ 20261215000000_regi_geo_territorial.sql
--
-- ATENCAO: apaga o schema regi_geo inteiro (so ele). Nao roda sozinho:
-- fica fora de supabase/migrations de proposito. Use apenas com OK do dono,
-- depois de exportar os dados se precisar deles:
--   pg_dump --schema=regi_geo --data-only ... > backup_regi_geo.sql
-- Nao toca em nenhum outro schema do projeto compartilhado.
-- =====================================================================
begin;
drop view  if exists regi_geo.cobertura_municipio;
drop table if exists regi_geo.imovel_localizacao;
drop table if exists regi_geo.localidade_fontes;
drop table if exists regi_geo.localidade_aliases;
drop table if exists regi_geo.localidades;
drop table if exists regi_geo.distritos;
drop table if exists regi_geo.municipios;
drop table if exists regi_geo.estados;
drop schema if exists regi_geo restrict;   -- restrict: falha se sobrar algo que nao e desta migration
commit;
