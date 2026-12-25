-- Roteiros (#13, ver tasks/prd-atribuicao-agrupada/techspec.md).
-- migrator: commit-after
-- (o ADD VALUE de workflow_event_kind só vale depois do commit: a próxima migração do lote pode usá-lo.)
-- 1. routes: conjunto nomeado de relatos atribuídos de uma vez à mesma equipe. O estado das paradas e
--    do roteiro é derivado do status das atividades; nada aqui guarda andamento.
-- 2. work_orders.route_id / route_position / route_removed_at: a parada é a própria atividade.
--    Reatribuir cria outra atividade, sem roteiro, e a parada sai sozinha.
-- 3. notify_from_status_event: parada de roteiro não gera "Nova atividade" por parada.
-- 4. notify_route_assigned: uma push "Novo roteiro" por agente da equipe (app_user não grava na fila).

-- ── 1. Roteiros ──

-- A parada tirada do roteiro fica no histórico do workflow sem trocar de etapa.
ALTER TYPE workflow_event_kind ADD VALUE IF NOT EXISTS 'route_removed';--> statement-breakpoint

CREATE TABLE routes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  name text NOT NULL,
  -- Secretaria da execução (destino da atribuição); define quem vê o roteiro, além de quem criou.
  department_id uuid NOT NULL,
  team_id uuid NOT NULL,
  due_at timestamptz NOT NULL,
  instructions text,
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT routes_tenant_id_id_unique UNIQUE (tenant_id, id),
  CONSTRAINT routes_department_fk FOREIGN KEY (tenant_id, department_id)
    REFERENCES departments (tenant_id, id),
  CONSTRAINT routes_team_fk FOREIGN KEY (tenant_id, team_id)
    REFERENCES teams (tenant_id, id),
  CONSTRAINT routes_name_check CHECK (length(btrim(name)) BETWEEN 1 AND 80)
);--> statement-breakpoint
CREATE INDEX routes_tenant_department_created_idx
  ON routes (tenant_id, department_id, created_at DESC);--> statement-breakpoint

ALTER TABLE routes ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE routes FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON routes FOR ALL TO app_user
  USING (tenant_id = app_current_tenant())
  WITH CHECK (tenant_id = app_current_tenant());--> statement-breakpoint
-- O nome não muda depois de criado (MVP) e o roteiro não é apagado: só leitura e inserção.
GRANT SELECT, INSERT ON routes TO app_user;--> statement-breakpoint

-- ── 2. Paradas nas atividades ──

ALTER TABLE work_orders
  ADD COLUMN route_id uuid,
  ADD COLUMN route_position smallint,
  ADD COLUMN route_removed_at timestamptz,
  ADD CONSTRAINT work_orders_route_fk FOREIGN KEY (tenant_id, route_id)
    REFERENCES routes (tenant_id, id),
  ADD CONSTRAINT work_orders_route_check CHECK (
    (route_id IS NULL AND route_position IS NULL AND route_removed_at IS NULL)
    OR (route_id IS NOT NULL AND route_position IS NOT NULL AND route_position BETWEEN 1 AND 25)
  ),
  -- Uma posição por parada ainda no roteiro. Deferível: reordenar troca posições na mesma transação.
  -- (Índice único parcial não aceita DEFERRABLE; a exclusão com WHERE aceita.)
  ADD CONSTRAINT work_orders_route_position_excl
    EXCLUDE USING btree (route_id WITH =, route_position WITH =)
    WHERE (route_id IS NOT NULL AND route_removed_at IS NULL)
    DEFERRABLE INITIALLY DEFERRED;--> statement-breakpoint
CREATE INDEX work_orders_tenant_route_idx
  ON work_orders (tenant_id, route_id) WHERE route_id IS NOT NULL;--> statement-breakpoint

-- ── 3. Aviso por parada (igual à 0065, com a exceção do roteiro) ──

CREATE OR REPLACE FUNCTION notify_from_status_event()
  RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
  DECLARE
    v_citizen_id uuid;
    v_protocol text;
    v_kind text;
    v_bell_kind text;
    v_bell_details jsonb;
    v_target_department_id uuid;
  BEGIN
    IF NEW.work_order_id IS NOT NULL THEN
      SELECT r.protocol INTO v_protocol
      FROM requests r
      WHERE r.tenant_id = NEW.tenant_id AND r.occurrence_id = NEW.occurrence_id
      ORDER BY r.created_at, r.id
      LIMIT 1;
      IF v_protocol IS NULL THEN
        RETURN NULL;
      END IF;
      -- Mesmo status nos dois lados (prazo mudado, parada tirada do roteiro): só histórico, sem aviso.
      IF NEW.from_status IS NOT DISTINCT FROM NEW.to_status THEN
        RETURN NULL;
      END IF;

      -- Parada de roteiro não avisa sozinha: o roteiro manda uma push só (notify_route_assigned).
      IF NEW.from_status IS NULL AND NEW.to_status = 'assigned' AND NOT EXISTS (
        SELECT 1 FROM work_orders wo
        WHERE wo.tenant_id = NEW.tenant_id AND wo.id = NEW.work_order_id AND wo.route_id IS NOT NULL
      ) THEN
        v_kind := 'work_order_assigned';
      ELSIF NEW.to_status = 'rework_requested' THEN
        v_kind := 'work_order_rework';
      END IF;
      IF v_kind IS NOT NULL THEN
        INSERT INTO notification_outbox (tenant_id, user_id, channel, kind, protocol, work_order_id)
        SELECT NEW.tenant_id, tm.user_id, 'push', v_kind, v_protocol, NEW.work_order_id
        FROM work_orders wo
        JOIN team_members tm ON tm.tenant_id = wo.tenant_id AND tm.team_id = wo.team_id
        JOIN users u ON u.id = tm.user_id
        WHERE wo.tenant_id = NEW.tenant_id
          AND wo.id = NEW.work_order_id
          AND u.account_status = 'active'
          AND u.deleted_at IS NULL
          AND tm.user_id IS DISTINCT FROM NEW.actor_user_id
          AND EXISTS (
            SELECT 1 FROM memberships m
            WHERE m.tenant_id = NEW.tenant_id
              AND m.user_id = tm.user_id
              AND m.role = 'field_agent'
              AND m.status = 'active'
          );
      END IF;

      IF NEW.to_status = 'awaiting_review' THEN
        v_bell_kind := 'work_order_completed';
        v_bell_details := jsonb_build_object('withPhotos', EXISTS (
          SELECT 1 FROM photos p
          WHERE p.tenant_id = NEW.tenant_id
            AND p.work_order_id = NEW.work_order_id
            AND p.purpose = 'completion'
            AND p.created_at = now()
        ));
      ELSIF NEW.to_status = 'impeded' THEN
        v_bell_kind := 'work_order_impeded';
      END IF;

    ELSIF NEW.request_id IS NOT NULL THEN
      SELECT r.citizen_id, r.protocol INTO v_citizen_id, v_protocol
      FROM requests r
      WHERE r.tenant_id = NEW.tenant_id AND r.id = NEW.request_id;
      IF v_protocol IS NULL THEN
        RETURN NULL;
      END IF;

      IF NEW.from_status IS NOT NULL
        AND NEW.actor_user_id IS DISTINCT FROM v_citizen_id
        AND NEW.to_status <> 'completed' THEN
        -- #14: saída da pendência da concessionária (para a triagem ou a execução) é "retomado";
        -- a entrada tem aviso próprio. Os dois só por push.
        v_kind := CASE
          WHEN NEW.from_status = 'pending_utility' AND NEW.to_status IN ('open', 'in_progress')
            THEN 'request_resumed'
          ELSE CASE NEW.to_status
            WHEN 'in_progress' THEN 'request_in_progress'
            WHEN 'pending_utility' THEN 'request_pending_utility'
            WHEN 'rejected' THEN 'request_rejected'
            WHEN 'awaiting_confirmation' THEN 'request_awaiting_confirmation'
            WHEN 'open' THEN 'request_reopened'
          END
        END;
      END IF;
      IF v_kind IS NOT NULL THEN
        INSERT INTO notification_outbox (tenant_id, user_id, channel, kind, protocol, request_id)
        SELECT NEW.tenant_id, u.id, c.channel, v_kind, v_protocol, NEW.request_id
        FROM users u
        CROSS JOIN (VALUES ('push'), ('email')) AS c(channel)
        WHERE u.id = v_citizen_id
          AND u.account_status = 'active'
          AND u.deleted_at IS NULL
          AND (c.channel = 'push' OR v_kind = 'request_awaiting_confirmation');
      END IF;

      IF NEW.from_status IS NULL AND NEW.to_status = 'open'
        AND NOT EXISTS (
          SELECT 1 FROM requests r
          WHERE r.tenant_id = NEW.tenant_id
            AND r.occurrence_id = NEW.occurrence_id
            AND r.id <> NEW.request_id
        ) THEN
        v_bell_kind := 'occurrence_new';
      ELSIF NEW.from_status = 'awaiting_confirmation' AND NEW.to_status = 'open'
        AND NEW.actor_user_id = v_citizen_id THEN
        v_bell_kind := 'request_contested';
      ELSIF NEW.to_status = 'cancelled' AND NEW.actor_user_id = v_citizen_id THEN
        v_bell_kind := 'request_cancelled';
      END IF;
    END IF;

    IF v_bell_kind IS NOT NULL THEN
      -- Posto atual da instância ativa; fallback para o setor da categoria.
      SELECT COALESCE(ow.current_department_id, cat.department_id)
      INTO v_target_department_id
      FROM occurrences o
      JOIN categories cat ON cat.tenant_id = o.tenant_id AND cat.id = o.category_id
      LEFT JOIN occurrence_workflows ow
        ON ow.tenant_id = o.tenant_id
        AND ow.occurrence_id = o.id
        AND ow.closed_at IS NULL
      WHERE o.tenant_id = NEW.tenant_id AND o.id = NEW.occurrence_id;

      INSERT INTO panel_notifications
        (tenant_id, user_id, kind, protocol, occurrence_id, work_order_id, details)
      SELECT NEW.tenant_id, u.id, v_bell_kind, v_protocol, NEW.occurrence_id, NEW.work_order_id,
        v_bell_details
      FROM users u
      WHERE u.account_status = 'active'
        AND u.deleted_at IS NULL
        AND u.id IS DISTINCT FROM NEW.actor_user_id
        AND EXISTS (
          SELECT 1 FROM memberships m
          WHERE m.tenant_id = NEW.tenant_id
            AND m.user_id = u.id
            AND m.status = 'active'
            AND (
              m.role = 'tenant_admin'
              OR (
                m.role = 'manager'
                AND v_target_department_id IS NOT NULL
                AND EXISTS (
                  SELECT 1 FROM department_managers dm
                  WHERE dm.tenant_id = NEW.tenant_id
                    AND dm.department_id = v_target_department_id
                    AND dm.user_id = u.id
                )
              )
            )
        );
    END IF;

    RETURN NULL;
  END;
  $$;--> statement-breakpoint

-- ── 4. Push única do roteiro ──

-- Uma push por agente ativo da equipe, menos quem criou. O protocolo é o da primeira parada (a coluna
-- é obrigatória); o texto usa details. Só quem criou o roteiro, na prefeitura do contexto, e uma vez
-- só: chamar de novo não enfileira outra push.
CREATE FUNCTION notify_route_assigned(p_route_id uuid)
  RETURNS integer
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
  DECLARE
    v_route routes%ROWTYPE;
    v_protocol text;
    v_stops integer;
    v_count integer;
  BEGIN
    SELECT * INTO v_route FROM routes
      WHERE id = p_route_id AND tenant_id = app_current_tenant()
        AND created_by = app_current_user();
    IF NOT FOUND THEN
      RAISE EXCEPTION 'route_not_found' USING ERRCODE = 'no_data_found';
    END IF;
    IF EXISTS (
      SELECT 1 FROM notification_outbox o
      WHERE o.tenant_id = v_route.tenant_id
        AND o.kind = 'route_assigned'
        AND o.details->>'routeId' = v_route.id::text
    ) THEN
      RETURN 0;
    END IF;

    SELECT count(*)::int INTO v_stops FROM work_orders wo
      WHERE wo.tenant_id = v_route.tenant_id AND wo.route_id = v_route.id
        AND wo.route_removed_at IS NULL;
    SELECT r.protocol INTO v_protocol
      FROM work_orders wo
      JOIN requests r ON r.tenant_id = wo.tenant_id AND r.occurrence_id = wo.occurrence_id
      WHERE wo.tenant_id = v_route.tenant_id AND wo.route_id = v_route.id
        AND wo.route_removed_at IS NULL
      ORDER BY wo.route_position, r.created_at, r.id
      LIMIT 1;
    IF v_protocol IS NULL OR v_stops = 0 THEN
      RETURN 0;
    END IF;

    INSERT INTO notification_outbox (tenant_id, user_id, channel, kind, protocol, details)
    SELECT v_route.tenant_id, tm.user_id, 'push', 'route_assigned', v_protocol,
      jsonb_build_object('routeId', v_route.id, 'routeName', v_route.name, 'stopCount', v_stops)
    FROM team_members tm
    JOIN users u ON u.id = tm.user_id
    WHERE tm.tenant_id = v_route.tenant_id
      AND tm.team_id = v_route.team_id
      AND u.account_status = 'active'
      AND u.deleted_at IS NULL
      AND tm.user_id IS DISTINCT FROM v_route.created_by
      AND EXISTS (
        SELECT 1 FROM memberships m
        WHERE m.tenant_id = v_route.tenant_id
          AND m.user_id = tm.user_id
          AND m.role = 'field_agent'
          AND m.status = 'active'
      );
    GET DIAGNOSTICS v_count = ROW_COUNT;
    RETURN v_count;
  END;
  $$;--> statement-breakpoint
REVOKE ALL ON FUNCTION notify_route_assigned(uuid) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION notify_route_assigned(uuid) TO app_user;
--> statement-breakpoint
-- Idempotência de notify_route_assigned: acha a push do roteiro sem varrer a fila.
CREATE INDEX notification_outbox_route_assigned_idx
  ON notification_outbox (tenant_id, (details->>'routeId'))
  WHERE kind = 'route_assigned';
