-- Raio de duplicidade do "Buraco na via" passa de 15 m para 30 m (#12). Prefeitura nova
-- (create-tenant, DEFAULT_CATALOG) e o seed já gravam 30 m. Aqui muda só a categoria que ainda está
-- nos 15 m do catálogo antigo: raio editado pela prefeitura no painel fica como está (quem escolheu
-- 15 m de propósito não se distingue do padrão antigo e também vai para 30 m). O nome é comparado
-- sem maiúsculas, acentos e espaços extras (department_name_key, migração 0058).

DO $$
DECLARE
  v_updated integer;
BEGIN
  UPDATE categories
  SET cluster_radius_m = 30
  WHERE department_name_key(name) = 'buraco na via'
    AND cluster_radius_m = 15;
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RAISE NOTICE 'raio do Buraco na via: % categorias passaram de 15 m para 30 m', v_updated;
END
$$;
