-- Avisos da pendência da concessionária (#14): push ao cidadão na entrada e na retomada, e
-- lembrete no sino do painel a cada 15 dias de espera. Ver tasks/prd-pendente-concessionaria.

-- Push (0052): tipos request_pending_utility e request_resumed.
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

      IF NEW.from_status IS NULL AND NEW.to_status = 'assigned' THEN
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

-- Lembrete: para os admins e os gestores da secretaria da etapa, por ocorrência que espera há 15
-- dias ou mais sem lembrete nos últimos 15. Chamado pelo agendador da API; devolve quantas
-- ocorrências foram lembradas.
CREATE FUNCTION notify_pending_utility_reminders()
  RETURNS int
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
  DECLARE
    v_cand record;
    v_count int := 0;
    v_inserted int;
  BEGIN
    -- Duas instâncias da API rodam a manutenção ao mesmo tempo (ADR 0002): sem a trava, as duas
    -- avaliam o NOT EXISTS antes do commit da outra e gravam o lembrete em dobro. Quem não pega a
    -- trava sai; a próxima rodada já vê o que a outra gravou.
    IF NOT pg_try_advisory_xact_lock(hashtext('notify_pending_utility_reminders')) THEN
      RETURN 0;
    END IF;

    FOR v_cand IN
      SELECT
        ow.tenant_id,
        ow.occurrence_id,
        ow.current_department_id,
        floor(extract(epoch FROM now() - ow.entered_at) / 86400)::int AS days_pending,
        first_request.protocol
      FROM occurrence_workflows ow
      JOIN workflow_steps s ON s.tenant_id = ow.tenant_id AND s.id = ow.current_step_id
      JOIN tenants t ON t.id = ow.tenant_id
      -- Sem relato não há protocolo para o aviso: a ocorrência nem entra no lote.
      JOIN LATERAL (
        SELECT r.protocol FROM requests r
        WHERE r.tenant_id = ow.tenant_id AND r.occurrence_id = ow.occurrence_id
        ORDER BY r.created_at, r.id
        LIMIT 1
      ) first_request ON true
      WHERE ow.closed_at IS NULL
        AND s.public_status = 'pending_utility'
        AND t.status <> 'suspended'
        AND ow.entered_at <= now() - interval '15 days'
        -- Um lembrete a cada 15 dias de espera: nenhum desde a entrada na etapa nos últimos 15.
        AND NOT EXISTS (
          SELECT 1 FROM panel_notifications pn
          WHERE pn.tenant_id = ow.tenant_id
            AND pn.occurrence_id = ow.occurrence_id
            AND pn.kind = 'utility_pending_reminder'
            AND pn.created_at > greatest(ow.entered_at, now() - interval '15 days')
        )
      ORDER BY ow.entered_at, ow.id
      LIMIT 500
    LOOP
      INSERT INTO panel_notifications
        (tenant_id, user_id, kind, protocol, occurrence_id, details)
      SELECT
        v_cand.tenant_id,
        u.id,
        'utility_pending_reminder',
        v_cand.protocol,
        v_cand.occurrence_id,
        jsonb_build_object('daysPending', v_cand.days_pending)
      FROM users u
      WHERE u.account_status = 'active'
        AND u.deleted_at IS NULL
        AND EXISTS (
          SELECT 1 FROM memberships m
          WHERE m.tenant_id = v_cand.tenant_id
            AND m.user_id = u.id
            AND m.status = 'active'
            AND (
              m.role = 'tenant_admin'
              OR (
                m.role = 'manager'
                AND EXISTS (
                  SELECT 1 FROM department_managers dm
                  WHERE dm.tenant_id = v_cand.tenant_id
                    AND dm.department_id = v_cand.current_department_id
                    AND dm.user_id = u.id
                )
              )
            )
        );
      GET DIAGNOSTICS v_inserted = ROW_COUNT;
      IF v_inserted > 0 THEN
        v_count := v_count + 1;
      END IF;
    END LOOP;
    RETURN v_count;
  END;
  $$;--> statement-breakpoint
REVOKE ALL ON FUNCTION notify_pending_utility_reminders() FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION notify_pending_utility_reminders() TO app_user;--> statement-breakpoint

-- Deduplicação do lembrete sem varrer o sino inteiro a cada rodada.
CREATE INDEX panel_notifications_utility_reminder_idx
  ON panel_notifications (tenant_id, occurrence_id, created_at)
  WHERE kind = 'utility_pending_reminder';
