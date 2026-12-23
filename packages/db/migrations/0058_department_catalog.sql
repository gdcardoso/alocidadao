-- Catálogo de secretarias (#20, ver tasks/prd-catalogo-secretarias/techspec.md).
-- 1. Catálogo global, igual para todas as prefeituras: a equipe Alô Cidadão lê, só o Admin da
--    plataforma escreve. Nome único sem diferenciar maiúsculas, acentos e espaços (name_key).
-- 2. Cada secretaria regular da prefeitura (departments) aponta para uma entrada (catalog_id); a
--    central fica fora do catálogo. "Ligada" na prefeitura = departments.active.
-- 3. departments.name continua sendo a cópia do nome do catálogo, mantida por gatilhos: as leituras
--    do painel, do app e do workflow não mudam.
-- 4. Lista base de 30 secretarias e ligação das secretarias existentes, sem trocar nenhum id.

-- Chave de comparação: minúsculas, sem acentos do português, espaços ASCII colapsados (a mesma
-- de departmentNameKey em packages/shared; \s mudaria com a locale do banco).
CREATE FUNCTION department_name_key(p_name text) RETURNS text
  LANGUAGE sql IMMUTABLE PARALLEL SAFE
  AS $$
    SELECT lower(translate(
      btrim(regexp_replace(p_name, '[ \t\n\r\f\v]+', ' ', 'g')),
      'ÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇáàâãäéèêëíìîïóòôõöúùûüç',
      'AAAAAEEEEIIIIOOOOOUUUUCaaaaaeeeeiiiiooooouuuuc'
    ))
  $$;--> statement-breakpoint

CREATE TABLE department_catalog (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  name_key text GENERATED ALWAYS AS (department_name_key(name)) STORED,
  description text,
  active boolean NOT NULL DEFAULT true,
  origin text NOT NULL,
  -- Referência fixa das entradas que o sistema usa pelo papel, não pelo nome (as secretarias das
  -- categorias padrão): renomear a entrada não quebra o cadastro de prefeitura.
  system_key text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT department_catalog_name_not_blank CHECK (btrim(name) <> ''),
  CONSTRAINT department_catalog_origin_check CHECK (origin IN ('base', 'migration', 'created')),
  CONSTRAINT department_catalog_name_key_key UNIQUE (name_key),
  CONSTRAINT department_catalog_system_key_key UNIQUE (system_key)
);--> statement-breakpoint

ALTER TABLE department_catalog ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE department_catalog FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY department_catalog_select ON department_catalog FOR SELECT TO app_user
  USING (app_is_platform_staff());--> statement-breakpoint
CREATE POLICY department_catalog_insert ON department_catalog FOR INSERT TO app_user
  WITH CHECK (app_is_platform_admin());--> statement-breakpoint
CREATE POLICY department_catalog_update ON department_catalog FOR UPDATE TO app_user
  USING (app_is_platform_admin()) WITH CHECK (app_is_platform_admin());--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON department_catalog TO app_user;--> statement-breakpoint

INSERT INTO department_catalog (name, origin)
SELECT name, 'base'
FROM unnest(ARRAY[
  'Administração', 'Agricultura e Abastecimento', 'Assistência Social', 'Bem-Estar Animal',
  'Comunicação', 'Cultura', 'Defesa Civil', 'Desenvolvimento Econômico', 'Educação',
  'Esporte e Lazer', 'Finanças', 'Governo', 'Habitação', 'Iluminação Pública', 'Infraestrutura',
  'Limpeza Urbana', 'Meio Ambiente', 'Mobilidade e Trânsito', 'Obras', 'Ouvidoria',
  'Parques e Jardins', 'Planejamento', 'Saneamento', 'Saúde', 'Segurança Pública',
  'Serviços Públicos', 'Transportes', 'Turismo', 'Urbanismo', 'Vigilância Sanitária'
]) AS name;--> statement-breakpoint

UPDATE department_catalog SET system_key = CASE name
    WHEN 'Obras' THEN 'obras'
    WHEN 'Meio Ambiente' THEN 'meio_ambiente'
    WHEN 'Serviços Públicos' THEN 'servicos_publicos'
  END
  WHERE name IN ('Obras', 'Meio Ambiente', 'Serviços Públicos');--> statement-breakpoint

ALTER TABLE departments ADD COLUMN catalog_id uuid REFERENCES department_catalog (id);--> statement-breakpoint
ALTER TABLE departments
  ADD CONSTRAINT departments_tenant_catalog_key UNIQUE (tenant_id, catalog_id);--> statement-breakpoint
CREATE INDEX departments_catalog_id_idx ON departments (catalog_id);--> statement-breakpoint

-- Secretaria regular: acha (ou cria) a entrada do catálogo pelo nome quando vem sem catalog_id e
-- impõe o nome do catálogo (renomear localmente não tem efeito). Ligar uma entrada desativada é
-- recusado. SECURITY DEFINER: a prefeitura não lê o catálogo, e quem insere secretaria é só o
-- Admin da plataforma (RLS de departments).
CREATE FUNCTION departments_sync_catalog() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
  DECLARE
    v_entry department_catalog%ROWTYPE;
  BEGIN
    -- A central fica fora do catálogo (inclusive se uma regular virar central).
    IF NEW.kind = 'central' THEN
      NEW.catalog_id := NULL;
      RETURN NEW;
    END IF;

    IF NEW.catalog_id IS NULL THEN
      SELECT * INTO v_entry FROM department_catalog
        WHERE name_key = department_name_key(NEW.name)
        FOR SHARE;
      IF NOT FOUND THEN
        INSERT INTO department_catalog (name, origin)
          VALUES (btrim(regexp_replace(NEW.name, '[ \t\n\r\f\v]+', ' ', 'g')), 'created')
          RETURNING * INTO v_entry;
      END IF;
      NEW.catalog_id := v_entry.id;
    ELSE
      -- FOR SHARE: não liga enquanto outra transação desativa a entrada.
      SELECT * INTO v_entry FROM department_catalog WHERE id = NEW.catalog_id FOR SHARE;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'catalog_entry_not_found' USING ERRCODE = 'foreign_key_violation';
      END IF;
    END IF;

    IF NEW.active AND NOT v_entry.active
       AND (TG_OP = 'INSERT' OR NOT OLD.active OR OLD.catalog_id IS DISTINCT FROM NEW.catalog_id) THEN
      RAISE EXCEPTION 'catalog_entry_inactive' USING ERRCODE = 'check_violation';
    END IF;
    NEW.name := v_entry.name;
    RETURN NEW;
  END
  $$;--> statement-breakpoint
REVOKE ALL ON FUNCTION departments_sync_catalog() FROM PUBLIC;--> statement-breakpoint
CREATE TRIGGER departments_sync_catalog
  BEFORE INSERT OR UPDATE OF name, catalog_id, kind, active ON departments
  FOR EACH ROW EXECUTE FUNCTION departments_sync_catalog();--> statement-breakpoint

-- Catálogo → prefeituras: o nome novo vale para todas. A RLS de departments só enxerga a
-- prefeitura do contexto, por isso SECURITY DEFINER. Não confere app_is_platform_admin() de
-- propósito: quem chega aqui já passou pela RLS de department_catalog (UPDATE só para o Admin da
-- plataforma), e a conferência impediria correções feitas pelo dono do banco em migrações.
-- Desativar uma entrada ligada em alguma prefeitura é recusado.
CREATE FUNCTION department_catalog_guard() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
  BEGIN
    IF OLD.active AND NOT NEW.active AND EXISTS (
      SELECT 1 FROM departments d WHERE d.catalog_id = NEW.id AND d.active
    ) THEN
      RAISE EXCEPTION 'catalog_in_use' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.name IS DISTINCT FROM OLD.name THEN
      UPDATE departments SET name = NEW.name WHERE catalog_id = NEW.id;
    END IF;
    RETURN NEW;
  END
  $$;--> statement-breakpoint
REVOKE ALL ON FUNCTION department_catalog_guard() FROM PUBLIC;--> statement-breakpoint
CREATE TRIGGER department_catalog_guard
  AFTER UPDATE OF name, active ON department_catalog
  FOR EACH ROW EXECUTE FUNCTION department_catalog_guard();--> statement-breakpoint

-- Quantas prefeituras têm a entrada ligada (secretaria ativa). A RLS de departments só mostra a
-- prefeitura do contexto; esta contagem é só para a equipe Alô Cidadão (para os demais, 0).
CREATE FUNCTION department_catalog_tenant_count(p_catalog_id uuid) RETURNS integer
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
    SELECT CASE WHEN app_is_platform_staff() THEN (
      SELECT count(DISTINCT d.tenant_id)::integer FROM departments d
      WHERE d.catalog_id = p_catalog_id AND d.active
    ) ELSE 0 END
  $$;--> statement-breakpoint
REVOKE ALL ON FUNCTION department_catalog_tenant_count(uuid) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION department_catalog_tenant_count(uuid) TO app_user;--> statement-breakpoint

-- Secretaria desligada não recebe vínculo novo (RF-13): categoria, equipe ou gestor, nem categoria
-- reativada. Vínculo que já existe continua valendo (editar uma categoria sem trocar a secretaria
-- passa). A reativação de gestor é conferida na API (admin.ts). FOR SHARE na
-- secretaria: o desligamento (FOR UPDATE, depois conta o que usa) espera este vínculo e o conta,
-- ou este vínculo espera o desligamento e é recusado. SECURITY DEFINER porque, pela RLS, só o
-- Admin da plataforma trava linhas de departments.
CREATE FUNCTION department_link_guard() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
  BEGIN
    IF TG_OP = 'UPDATE' AND NEW.department_id IS NOT DISTINCT FROM OLD.department_id THEN
      -- Só categorias têm "active"; reativar uma conta como vínculo novo.
      IF TG_TABLE_NAME <> 'categories' THEN
        RETURN NEW;
      END IF;
      IF OLD.active OR NOT NEW.active THEN
        RETURN NEW;
      END IF;
    END IF;
    PERFORM 1 FROM departments
      WHERE id = NEW.department_id AND tenant_id = NEW.tenant_id AND active
      FOR SHARE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'department_inactive' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END
  $$;--> statement-breakpoint
REVOKE ALL ON FUNCTION department_link_guard() FROM PUBLIC;--> statement-breakpoint
CREATE TRIGGER categories_department_link_guard
  BEFORE INSERT OR UPDATE OF department_id, active ON categories
  FOR EACH ROW EXECUTE FUNCTION department_link_guard();--> statement-breakpoint
CREATE TRIGGER teams_department_link_guard
  BEFORE INSERT OR UPDATE OF department_id ON teams
  FOR EACH ROW EXECUTE FUNCTION department_link_guard();--> statement-breakpoint
CREATE TRIGGER department_managers_link_guard
  BEFORE INSERT OR UPDATE OF department_id ON department_managers
  FOR EACH ROW EXECUTE FUNCTION department_link_guard();--> statement-breakpoint

-- Ligação das secretarias existentes, na ordem em que foram criadas. Apelidos para os nomes que o
-- catálogo antigo de categorias e o seed gravaram.
-- Se a prefeitura tem outra secretaria ainda não ligada cujo nome já é exatamente o da entrada
-- (ex.: "Saude" mais antiga e "Saúde"), essa outra fica com a entrada, para nenhum nome ser
-- trocado por um que a prefeitura já usa. Variante na mesma prefeitura (só acento, maiúscula ou
-- apelido) fica com uma entrada "<nome> (n)", reaproveitada entre prefeituras, para a equipe
-- revisar. O mesmo vale quando a central da prefeitura já tem o nome exato da entrada. Uma regular
-- "Prefeitura" (antiga central rebaixada pela promoção) vira "Prefeitura (antiga)": o nome da
-- central não entra no catálogo.
DO $$
DECLARE
  d record;
  v_name text;
  v_entry department_catalog%ROWTYPE;
  v_has_entry boolean;
  v_key text;
  v_exact uuid;
  v_base text;
  v_n integer;
  v_candidate uuid;
  v_linked integer := 0;
  v_created integer := 0;
  v_variants integer := 0;
BEGIN
  FOR d IN
    SELECT id, tenant_id, name FROM departments
    WHERE kind = 'regular' AND catalog_id IS NULL
    ORDER BY created_at, id
  LOOP
    -- Pode já ter sido ligada numa volta anterior (a que tinha o nome exato).
    CONTINUE WHEN (SELECT catalog_id FROM departments WHERE id = d.id) IS NOT NULL;

    v_name := CASE WHEN department_name_key(d.name) = 'prefeitura'
      THEN btrim(d.name) || ' (antiga)' ELSE d.name END;
    v_key := CASE department_name_key(v_name)
      WHEN 'servicos' THEN 'servicos publicos'
      WHEN 'parque e jardins' THEN 'parques e jardins'
      ELSE department_name_key(v_name)
    END;
    SELECT * INTO v_entry FROM department_catalog WHERE name_key = v_key;
    v_has_entry := FOUND;

    IF v_has_entry AND v_name <> v_entry.name THEN
      SELECT x.id INTO v_exact FROM departments x
        WHERE x.tenant_id = d.tenant_id AND x.kind = 'regular' AND x.catalog_id IS NULL
          AND x.id <> d.id AND x.name = v_entry.name;
      IF v_exact IS NOT NULL THEN
        UPDATE departments SET catalog_id = v_entry.id WHERE id = v_exact;
        v_linked := v_linked + 1;
      END IF;
    END IF;

    IF v_has_entry AND NOT EXISTS (
      SELECT 1 FROM departments x WHERE x.tenant_id = d.tenant_id AND x.catalog_id = v_entry.id
    ) AND NOT EXISTS (
      SELECT 1 FROM departments c
      WHERE c.tenant_id = d.tenant_id AND c.kind = 'central' AND c.name = v_entry.name
    ) THEN
      v_linked := v_linked + 1;
    ELSIF v_has_entry THEN
      -- Variante: "<nome> (n)", reaproveitando a entrada se esta prefeitura ainda não a usa.
      v_base := btrim(regexp_replace(v_name, '[ \t\n\r\f\v]+', ' ', 'g'));
      v_n := 2;
      LOOP
        SELECT id INTO v_candidate FROM department_catalog
          WHERE name_key = department_name_key(v_base || ' (' || v_n || ')');
        EXIT WHEN v_candidate IS NULL OR NOT EXISTS (
          SELECT 1 FROM departments x WHERE x.tenant_id = d.tenant_id AND x.catalog_id = v_candidate
        );
        v_n := v_n + 1;
      END LOOP;
      IF v_candidate IS NULL THEN
        INSERT INTO department_catalog (name, origin)
          VALUES (v_base || ' (' || v_n || ')', 'migration')
          RETURNING * INTO v_entry;
      ELSE
        SELECT * INTO v_entry FROM department_catalog WHERE id = v_candidate;
      END IF;
      v_variants := v_variants + 1;
    ELSE
      INSERT INTO department_catalog (name, origin)
        VALUES (btrim(regexp_replace(v_name, '[ \t\n\r\f\v]+', ' ', 'g')), 'migration')
        RETURNING * INTO v_entry;
      v_created := v_created + 1;
    END IF;

    UPDATE departments SET catalog_id = v_entry.id WHERE id = d.id;
  END LOOP;

  RAISE NOTICE 'catálogo de secretarias: % ligadas a entradas existentes, % novas no catálogo, % variantes renomeadas com (n)',
    v_linked, v_created, v_variants;
END
$$;--> statement-breakpoint

ALTER TABLE departments
  ADD CONSTRAINT departments_regular_has_catalog CHECK (kind = 'central' OR catalog_id IS NOT NULL);
