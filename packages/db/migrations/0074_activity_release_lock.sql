-- Catálogo de atividades, tarefa 3.0 (ver tasks/prd-catalogo-atividades/techspec.md).
-- 1. Só o Admin da plataforma grava em categories (a liberação da atividade para a prefeitura,
--    RF-36). A prefeitura e o suporte continuam lendo a própria linha; ninguém apaga.
-- 2. A cópia de nome, ícone, cor e raio da atividade vale também no UPDATE de qualquer coluna, e a
--    liberação exige activity_id explícito: some a busca (ou criação) da atividade pelo nome que a
--    0072 mantinha para o seed e os testes antigos.
-- 3. Saem as perguntas de sim/não da categoria (extra_fields, 0061): o formulário da atividade as
--    substitui. As respostas antigas continuam em requests.extra.answers.

-- ── 1. Escrita em categories só para o Admin da plataforma ──

DROP POLICY tenant_isolation ON categories;--> statement-breakpoint
CREATE POLICY categories_select ON categories FOR SELECT TO app_user
  USING (tenant_id = app_current_tenant());--> statement-breakpoint
CREATE POLICY categories_insert ON categories FOR INSERT TO app_user
  WITH CHECK (tenant_id = app_current_tenant() AND app_is_platform_admin());--> statement-breakpoint
CREATE POLICY categories_update ON categories FOR UPDATE TO app_user
  USING (tenant_id = app_current_tenant() AND app_is_platform_admin())
  WITH CHECK (tenant_id = app_current_tenant() AND app_is_platform_admin());--> statement-breakpoint
REVOKE DELETE ON categories FROM app_user;--> statement-breakpoint

-- ── 2. Cópia imposta e activity_id obrigatório ──

CREATE OR REPLACE FUNCTION categories_activity_sync() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
  DECLARE
    v_activity activities%ROWTYPE;
  BEGIN
    IF NEW.activity_id IS NULL THEN
      RAISE EXCEPTION 'activity_required' USING ERRCODE = 'not_null_violation';
    END IF;
    -- FOR SHARE: não libera enquanto outra transação desativa a atividade.
    SELECT * INTO v_activity FROM activities WHERE id = NEW.activity_id FOR SHARE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'activity_not_found' USING ERRCODE = 'foreign_key_violation';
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
DROP TRIGGER categories_activity_sync ON categories;--> statement-breakpoint
CREATE TRIGGER categories_activity_sync
  BEFORE INSERT OR UPDATE ON categories
  FOR EACH ROW EXECUTE FUNCTION categories_activity_sync();--> statement-breakpoint

-- ── 3. Sem perguntas na categoria ──

DROP TRIGGER categories_questions_guard ON categories;--> statement-breakpoint
DROP FUNCTION categories_questions_guard();--> statement-breakpoint
ALTER TABLE categories DROP COLUMN extra_fields;
