-- Catálogo global de atividades (#9, #24, #25, #45, #46; ver tasks/prd-catalogo-atividades/techspec.md).
-- 1. Tabelas globais, sem prefeitura: categorias internas (activity_groups), problemas específicos,
--    formulários, atividades e o vínculo ordenado atividade → problema. Todo app_user lê (o
--    catálogo não tem dado de prefeitura nem de pessoa); só o Admin da plataforma grava. Excluir é
--    desativar (active = false): ninguém apaga, exceto o vínculo atividade → problema.
-- 2. categories passa a ser a LIBERAÇÃO da atividade para a prefeitura: ganha activity_id (único por
--    prefeitura) e link_urls; name, icon, icon_group e cluster_radius_m viram cópia da atividade,
--    mantida por gatilhos (mesmo padrão de departments.name na 0058). Categoria inserida sem
--    activity_id acha ou cria a atividade pelo nome, para o seed e os testes antigos seguirem.
-- 3. requests ganha o problema escolhido, "Outro" e o anonimato; has_risk passa a ler também a
--    cópia do problema e do formulário gravada em requests.extra.
-- Os dados (catálogo da planilha e migração das categorias antigas) vêm na 0073; a trava de escrita
-- da prefeitura em categories e a remoção de extra_fields, na 0074, junto com a troca das rotas.

-- ── 1. Tabelas globais ──

CREATE TABLE activity_groups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  name_key text GENERATED ALWAYS AS (department_name_key(name)) STORED,
  icon_group icon_group NOT NULL DEFAULT 'infrastructure',
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT activity_groups_name_not_blank CHECK (btrim(name) <> ''),
  CONSTRAINT activity_groups_name_key_key UNIQUE (name_key)
);--> statement-breakpoint

CREATE TABLE problems (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  name_key text GENERATED ALWAYS AS (department_name_key(name)) STORED,
  risk boolean NOT NULL DEFAULT false,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT problems_name_not_blank CHECK (btrim(name) <> ''),
  CONSTRAINT problems_name_key_key UNIQUE (name_key)
);--> statement-breakpoint

-- O documento do formulário é validado pela API (formDefinitionSchema, packages/shared); o banco
-- só garante a forma de fora.
CREATE TABLE forms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  name_key text GENERATED ALWAYS AS (department_name_key(name)) STORED,
  definition jsonb NOT NULL,
  is_default boolean NOT NULL DEFAULT false,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT forms_name_not_blank CHECK (btrim(name) <> ''),
  CONSTRAINT forms_name_key_key UNIQUE (name_key),
  CONSTRAINT forms_definition_check CHECK (
    jsonb_typeof(definition) = 'object' AND jsonb_typeof(definition -> 'fields') = 'array'
  ),
  -- O Formulário padrão sempre existe e não sai do ar.
  CONSTRAINT forms_default_active_check CHECK (NOT is_default OR active)
);--> statement-breakpoint
CREATE UNIQUE INDEX forms_one_default_idx ON forms (is_default) WHERE is_default;--> statement-breakpoint

CREATE TABLE activities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  name_key text GENERATED ALWAYS AS (department_name_key(name)) STORED,
  icon text NOT NULL DEFAULT 'circle-ellipsis',
  icon_group icon_group NOT NULL DEFAULT 'infrastructure',
  -- Nula só nas atividades criadas a partir de uma categoria antiga (gatilho abaixo).
  group_id uuid REFERENCES activity_groups (id),
  zone_urban boolean NOT NULL DEFAULT true,
  zone_rural boolean NOT NULL DEFAULT false,
  allow_other boolean NOT NULL DEFAULT true,
  -- Nulo usa o Formulário padrão.
  form_id uuid REFERENCES forms (id),
  -- 0 desliga a verificação de duplicidade.
  cluster_radius_m integer NOT NULL DEFAULT 30,
  mode text NOT NULL DEFAULT 'request',
  -- 'base' veio da planilha (0073); 'created', do backoffice ou de uma categoria sem atividade.
  origin text NOT NULL DEFAULT 'created',
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT activities_name_not_blank CHECK (btrim(name) <> ''),
  CONSTRAINT activities_name_key_key UNIQUE (name_key),
  CONSTRAINT activities_zone_check CHECK (zone_urban OR zone_rural),
  CONSTRAINT activities_cluster_radius_m_check CHECK (cluster_radius_m BETWEEN 0 AND 1000),
  CONSTRAINT activities_mode_check CHECK (mode IN ('request', 'link_only')),
  CONSTRAINT activities_origin_check CHECK (origin IN ('base', 'created'))
);--> statement-breakpoint
CREATE INDEX activities_group_id_idx ON activities (group_id);--> statement-breakpoint
CREATE INDEX activities_form_id_idx ON activities (form_id);--> statement-breakpoint

CREATE TABLE activity_problems (
  activity_id uuid NOT NULL REFERENCES activities (id) ON DELETE CASCADE,
  problem_id uuid NOT NULL REFERENCES problems (id),
  position integer NOT NULL,
  PRIMARY KEY (activity_id, problem_id),
  CONSTRAINT activity_problems_position_check CHECK (position >= 0),
  -- Diferida: reordenar troca posições dentro da mesma transação.
  CONSTRAINT activity_problems_position_key UNIQUE (activity_id, position) DEFERRABLE INITIALLY DEFERRED
);--> statement-breakpoint
CREATE INDEX activity_problems_problem_id_idx ON activity_problems (problem_id);--> statement-breakpoint

-- updated_at das tabelas do catálogo.
CREATE FUNCTION catalog_touch_updated_at() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public, pg_temp
  AS $$
  BEGIN
    NEW.updated_at := now();
    RETURN NEW;
  END
  $$;--> statement-breakpoint
CREATE TRIGGER activity_groups_touch BEFORE UPDATE ON activity_groups
  FOR EACH ROW EXECUTE FUNCTION catalog_touch_updated_at();--> statement-breakpoint
CREATE TRIGGER problems_touch BEFORE UPDATE ON problems
  FOR EACH ROW EXECUTE FUNCTION catalog_touch_updated_at();--> statement-breakpoint
CREATE TRIGGER forms_touch BEFORE UPDATE ON forms
  FOR EACH ROW EXECUTE FUNCTION catalog_touch_updated_at();--> statement-breakpoint
CREATE TRIGGER activities_touch BEFORE UPDATE ON activities
  FOR EACH ROW EXECUTE FUNCTION catalog_touch_updated_at();--> statement-breakpoint

-- RLS: todo app_user lê; só o Admin da plataforma grava. Nenhum DELETE, exceto em activity_problems.
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['activity_groups', 'problems', 'forms', 'activities', 'activity_problems']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY %I ON %I FOR SELECT TO app_user USING (true)', t || '_select', t);
    EXECUTE format(
      'CREATE POLICY %I ON %I FOR INSERT TO app_user WITH CHECK (app_is_platform_admin())',
      t || '_insert', t
    );
    EXECUTE format(
      'CREATE POLICY %I ON %I FOR UPDATE TO app_user
         USING (app_is_platform_admin()) WITH CHECK (app_is_platform_admin())',
      t || '_update', t
    );
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON %I TO app_user', t);
  END LOOP;
END
$$;--> statement-breakpoint
CREATE POLICY activity_problems_delete ON activity_problems FOR DELETE TO app_user
  USING (app_is_platform_admin());--> statement-breakpoint
GRANT DELETE ON activity_problems TO app_user;--> statement-breakpoint

-- ── 2. categories: a liberação da atividade para a prefeitura ──

ALTER TABLE categories ADD COLUMN activity_id uuid REFERENCES activities (id);--> statement-breakpoint
-- URL de cada campo de link do formulário, só desta prefeitura (fieldId → https://…).
ALTER TABLE categories ADD COLUMN link_urls jsonb NOT NULL DEFAULT '{}'::jsonb;--> statement-breakpoint
ALTER TABLE categories
  ADD CONSTRAINT categories_link_urls_check CHECK (jsonb_typeof(link_urls) = 'object');--> statement-breakpoint
ALTER TABLE categories
  ADD CONSTRAINT categories_tenant_activity_key UNIQUE (tenant_id, activity_id);--> statement-breakpoint
CREATE INDEX categories_activity_id_idx ON categories (activity_id);--> statement-breakpoint
ALTER TABLE categories DROP CONSTRAINT categories_cluster_radius_m_check;--> statement-breakpoint
ALTER TABLE categories ADD CONSTRAINT categories_cluster_radius_m_check
  CHECK (cluster_radius_m BETWEEN 0 AND 1000);--> statement-breakpoint

-- Liberação: copia nome, ícone, cor e raio da atividade. Sem activity_id (seed e testes antigos,
-- painel até a 0074), acha a atividade pelo nome ou cria uma com os dados da própria categoria.
-- Liberar uma atividade desativada é recusado. SECURITY DEFINER: criar a atividade passa por cima
-- da RLS do catálogo (a 0074 deixa a inserção em categories só para o Admin da plataforma).
CREATE FUNCTION categories_activity_sync() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
  DECLARE
    v_activity activities%ROWTYPE;
  BEGIN
    IF NEW.activity_id IS NULL THEN
      SELECT * INTO v_activity FROM activities
        WHERE name_key = department_name_key(NEW.name)
        FOR SHARE;
      IF NOT FOUND THEN
        INSERT INTO activities (name, icon, icon_group, cluster_radius_m, origin)
          VALUES (
            btrim(regexp_replace(NEW.name, '[ \t\n\r\f\v]+', ' ', 'g')),
            coalesce(NEW.icon, 'circle-ellipsis'),
            NEW.icon_group,
            NEW.cluster_radius_m,
            'created'
          )
          RETURNING * INTO v_activity;
      END IF;
      NEW.activity_id := v_activity.id;
    ELSE
      -- FOR SHARE: não libera enquanto outra transação desativa a atividade.
      SELECT * INTO v_activity FROM activities WHERE id = NEW.activity_id FOR SHARE;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'activity_not_found' USING ERRCODE = 'foreign_key_violation';
      END IF;
    END IF;

    IF NEW.active AND NOT v_activity.active
       AND (TG_OP = 'INSERT' OR NOT OLD.active OR OLD.activity_id IS DISTINCT FROM NEW.activity_id) THEN
      RAISE EXCEPTION 'activity_inactive' USING ERRCODE = 'check_violation';
    END IF;
    NEW.name := v_activity.name;
    NEW.icon := v_activity.icon;
    NEW.icon_group := v_activity.icon_group;
    NEW.cluster_radius_m := v_activity.cluster_radius_m;
    RETURN NEW;
  END
  $$;--> statement-breakpoint
REVOKE ALL ON FUNCTION categories_activity_sync() FROM PUBLIC;--> statement-breakpoint
CREATE TRIGGER categories_activity_sync
  BEFORE INSERT OR UPDATE OF activity_id, active ON categories
  FOR EACH ROW EXECUTE FUNCTION categories_activity_sync();--> statement-breakpoint

-- Atividade → liberações de todas as prefeituras: o nome, o ícone, a cor e o raio novos valem para
-- todas; desativar a atividade tira a liberação de todas (RF-28). Restaurar não religa: a equipe
-- religa na aba da prefeitura. SECURITY DEFINER porque atravessa prefeituras; quem chega aqui já
-- passou pela RLS de activities (UPDATE só para o Admin da plataforma), como na 0058.
CREATE FUNCTION activities_propagate() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
  BEGIN
    IF NEW.name IS DISTINCT FROM OLD.name
       OR NEW.icon IS DISTINCT FROM OLD.icon
       OR NEW.icon_group IS DISTINCT FROM OLD.icon_group
       OR NEW.cluster_radius_m IS DISTINCT FROM OLD.cluster_radius_m THEN
      UPDATE categories SET
        name = NEW.name,
        icon = NEW.icon,
        icon_group = NEW.icon_group,
        cluster_radius_m = NEW.cluster_radius_m
      WHERE activity_id = NEW.id;
    END IF;
    IF OLD.active AND NOT NEW.active THEN
      UPDATE categories SET active = false WHERE activity_id = NEW.id AND active;
    END IF;
    RETURN NEW;
  END
  $$;--> statement-breakpoint
REVOKE ALL ON FUNCTION activities_propagate() FROM PUBLIC;--> statement-breakpoint
CREATE TRIGGER activities_propagate
  AFTER UPDATE OF name, icon, icon_group, cluster_radius_m, active ON activities
  FOR EACH ROW EXECUTE FUNCTION activities_propagate();--> statement-breakpoint

-- Quantas prefeituras têm a atividade liberada (categoria ativa). A RLS de categories só mostra a
-- prefeitura do contexto; a contagem é só para a equipe Alô Cidadão (para os demais, 0).
CREATE FUNCTION activity_tenant_count(p_activity_id uuid) RETURNS integer
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
    SELECT CASE WHEN app_is_platform_staff() THEN (
      SELECT count(DISTINCT c.tenant_id)::integer FROM categories c
      WHERE c.activity_id = p_activity_id AND c.active
    ) ELSE 0 END
  $$;--> statement-breakpoint
REVOKE ALL ON FUNCTION activity_tenant_count(uuid) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION activity_tenant_count(uuid) TO app_user;--> statement-breakpoint

-- Solicitações abertas (fora de estado final) das liberações da atividade, em todas as
-- prefeituras: o impacto mostrado antes de excluir a atividade. Só para a equipe.
CREATE FUNCTION activity_open_request_count(p_activity_id uuid) RETURNS integer
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
    SELECT CASE WHEN app_is_platform_staff() THEN (
      SELECT count(*)::integer FROM requests r
      JOIN categories c ON c.tenant_id = r.tenant_id AND c.id = r.category_id
      WHERE c.activity_id = p_activity_id
        AND r.status NOT IN ('completed', 'rejected', 'cancelled')
    ) ELSE 0 END
  $$;--> statement-breakpoint
REVOKE ALL ON FUNCTION activity_open_request_count(uuid) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION activity_open_request_count(uuid) TO app_user;--> statement-breakpoint

-- ── 3. requests: problema, "Outro", anonimato e o risco da cópia ──

ALTER TABLE requests ADD COLUMN problem_id uuid REFERENCES problems (id);--> statement-breakpoint
ALTER TABLE requests ADD COLUMN problem_other boolean NOT NULL DEFAULT false;--> statement-breakpoint
-- O cidadão pediu anonimato: painel e app do agente não mostram nome, CPF nem contato (RF-32).
ALTER TABLE requests ADD COLUMN anonymous boolean NOT NULL DEFAULT false;--> statement-breakpoint
CREATE INDEX requests_problem_id_idx ON requests (problem_id);--> statement-breakpoint

-- Risco: "Sim" numa pergunta de risco (cópia antiga, extra.answers), problema de risco
-- (extra.problem.risk) ou resposta do formulário que marca risco (extra.form.values.*.triggersRisk).
DROP INDEX requests_has_risk_index;--> statement-breakpoint
ALTER TABLE requests DROP COLUMN has_risk;--> statement-breakpoint
ALTER TABLE requests ADD COLUMN has_risk boolean NOT NULL GENERATED ALWAYS AS (
  coalesce(jsonb_path_exists(extra, '$.answers[*] ? (@.risk == true && @.answer == true)'), false)
  OR coalesce(jsonb_path_exists(extra, '$.problem ? (@.risk == true)'), false)
  OR coalesce(jsonb_path_exists(extra, '$.form.values.* ? (@.triggersRisk == true)'), false)
) STORED;--> statement-breakpoint
CREATE INDEX requests_has_risk_index ON requests (occurrence_id) WHERE has_risk;
