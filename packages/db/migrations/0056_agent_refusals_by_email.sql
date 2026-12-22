-- Gestor também como agente (#7 a). O gestor é cadastrado com nome, CPF e e-mail, sem celular, e o
-- cadastro de agente achava a pessoa só pelo celular: tentava criar outra conta com o mesmo e-mail e
-- caía em users_email_lower_idx ("e-mail cadastrado com outro celular", falso). Agora, quando o
-- celular não acha ninguém, procura também pelo e-mail e recusa dizendo o motivo:
--   - conta com outro celular: email_in_use, como antes;
--   - conta da equipe Alô Cidadão: staff_email_not_allowed;
--   - conta sem celular de quem está cadastrando (o gestor se pondo como agente):
--     own_account_without_phone;
--   - conta sem celular de outra pessoa: email_without_phone.
-- O painel nunca grava celular em conta que já existe: um número digitado errado daria o app a um
-- estranho, e ninguém corrigiria depois (panel_change_agent_phone recusa quem é gestor). A pessoa
-- liga o celular pelo app, que confirma o número por SMS e a conta pelo código enviado ao e-mail
-- (POST /auth/signup → /auth/link/verify, account_link_phone); depois o cadastro a acha pelo
-- celular. Achada pelo celular sem e-mail, com o e-mail informado já em outra conta: recusa
-- (email_in_other_account) em vez de deixar cair no índice. O resto é igual ao da 0043.

CREATE OR REPLACE FUNCTION panel_find_or_create_agent_user(p_name text, p_phone text, p_email text)
  RETURNS TABLE (id uuid, email text)
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
  DECLARE
    v_id uuid;
    v_email text;
    v_phone text;
    v_platform_role platform_role;
  BEGIN
    PERFORM panel_require_manager('panel_find_or_create_agent_user', false);

    SELECT u.id, u.email, u.platform_role INTO v_id, v_email, v_platform_role
    FROM users u
    WHERE u.phone = p_phone AND u.account_status = 'active' AND u.deleted_at IS NULL
    FOR UPDATE;

    IF v_id IS NULL AND p_email IS NOT NULL THEN
      SELECT u.id, u.email, u.phone, u.platform_role INTO v_id, v_email, v_phone, v_platform_role
      FROM users u
      WHERE lower(u.email) = lower(p_email) AND u.account_status = 'active' AND u.deleted_at IS NULL
      FOR UPDATE;
      IF v_platform_role IS NOT NULL THEN
        RAISE EXCEPTION 'staff_email_not_allowed' USING ERRCODE = 'check_violation';
      ELSIF v_phone IS NOT NULL THEN
        RAISE EXCEPTION 'email_in_use' USING ERRCODE = 'check_violation';
      ELSIF v_id = app_current_user() THEN
        RAISE EXCEPTION 'own_account_without_phone' USING ERRCODE = 'check_violation';
      ELSIF v_id IS NOT NULL THEN
        RAISE EXCEPTION 'email_without_phone' USING ERRCODE = 'check_violation';
      END IF;
    END IF;

    IF v_platform_role IS NOT NULL THEN
      RAISE EXCEPTION 'staff_account_not_allowed' USING ERRCODE = 'check_violation';
    END IF;
    IF v_id IS NULL THEN
      INSERT INTO users (name, phone, email) VALUES (p_name, p_phone, p_email)
      RETURNING users.id, users.email INTO v_id, v_email;
    ELSIF v_email IS NULL AND p_email IS NOT NULL THEN
      -- O e-mail recupera a conta no app e é o segundo fator do painel; fora do modo suporte, não
      -- grava em quem tem acesso de gestão em qualquer prefeitura ou qualquer vínculo (até de
      -- cidadão) em outra. Mesma trava de panel_change_agent_email.
      IF NOT app_is_platform_staff() AND EXISTS (
        SELECT 1 FROM memberships m
        WHERE m.user_id = v_id
          AND (m.role IN ('manager', 'tenant_admin') OR m.tenant_id <> app_current_tenant())
      ) THEN
        RAISE EXCEPTION 'email_change_not_allowed'
          USING ERRCODE = 'check_violation';
      END IF;
      IF EXISTS (SELECT 1 FROM users u WHERE lower(u.email) = lower(p_email) AND u.id <> v_id) THEN
        RAISE EXCEPTION 'email_in_other_account' USING ERRCODE = 'check_violation';
      END IF;
      UPDATE users u SET email = p_email WHERE u.id = v_id
      RETURNING u.email INTO v_email;
    END IF;

    id := v_id;
    email := v_email;
    RETURN NEXT;
  END;
  $$;
--> statement-breakpoint
