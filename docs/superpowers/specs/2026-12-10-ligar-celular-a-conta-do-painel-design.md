# Ligar o celular à conta do painel no cadastro do app — design

**Data:** 10/12/2026 · **Base:** código atual de `apps/api/src/auth/app-routes.ts`, `apps/mobile/src/app/(auth)/quase-la.tsx` e `apps/mobile/src/app/(auth)/confirmar-email.tsx`; `panel_find_or_create_manager_user` (migrações 0022 e 0026)

## 1. Intenção

Quem tem acesso ao painel (admin da prefeitura, gestor, equipe Alô Cidadão) é cadastrado só com nome, CPF e e-mail, sem celular. Quando essa pessoa baixa o app para abrir solicitações como cidadã, o app procura a conta pelo celular, não acha nada e abre o cadastro ("Quase lá"). Se ela digita o e-mail que já usa no painel, o cadastro é recusado com `409 email_in_use`, e o app mostra "Este e-mail já está em uso. Deixe em branco ou use outro."

**Decisão do usuário:** a pessoa tem **uma conta só**. Separar as contas do painel e do app (tabelas `users` e `people`) foi avaliado e descartado. As solicitações já ficam ligadas à pessoa e não ao vínculo com a prefeitura, e não há exigência de privacidade que peça a separação.

Esta entrega deixa a pessoa **ligar o celular à conta do painel** confirmando um código enviado ao e-mail dessa conta. Depois disso, ela entra no app pelo celular, na mesma conta, e o painel continua como é hoje.

## 2. Objetivos, não-objetivos e antiobjetivos

**Objetivos**

- No cadastro do app, quando o e-mail digitado é de uma conta **sem celular**, o app oferece a ligação em vez de recusar.
- A ligação só acontece depois que a pessoa confirma o código enviado àquele e-mail.
- Ligado o celular, a pessoa entra no app na conta existente, no modo cidadão (ou agente, se tiver vínculo de agente).

**Não-objetivos**

- **Ligação a partir do Perfil** (`PATCH /me` com e-mail de outra conta): continua `email_in_use`. Quem já criou conta separada no app fica com as duas. Unir contas existentes é outro trabalho.
- **Mudança no login do painel:** continua CPF e código por e-mail.

**Antiobjetivos**

- **Ligar sem o código do e-mail.** Saber o e-mail de alguém não pode bastar para entrar na conta dele.
- **Trocar o celular de uma conta que já tem um.** Essa pessoa deve entrar pelo celular cadastrado. Para a conta com celular, a resposta continua `email_in_use`.

## 3. Regras

**Conta que pode ser ligada** (todas as condições):

- e-mail igual ao digitado, sem diferença de maiúsculas e minúsculas, com espaços aparados (mesma normalização do cadastro);
- `account_status = 'active'` e `deleted_at is null`;
- `phone is null`.

Fora disso, `POST /auth/signup` responde como hoje (`409 email_in_use`).

**Ao confirmar o código:**

- **Celular:** gravado na conta, vindo do `signupToken` (já conferido por SMS).
- **Conta parada no mesmo número:** se o `signupToken` traz `freezeUserId`, essa conta é congelada antes de gravar o celular, como no cadastro. Se o congelamento falhar, a resposta é `409 phone_in_use`.
- **Nome:** fica o da conta. O nome digitado em "Quase lá" é ignorado, porque o painel já tem o nome que a prefeitura cadastrou.
- **Termos:** a tela "Quase lá" já pede o aceite. Se a conta ainda não aceitou a versão atual, o aceite é gravado (`terms_version`, `terms_accepted_at`). Se já aceitou, nada muda.
- **Sessão:** abre sessão de audiência `app` para o aparelho do token. A sessão do app não dá acesso ao painel nem ao backoffice. As rotas do painel exigem `requireAuth(['panel'])`. As do backoffice e do site aceitam `['app', 'panel']` na entrada, mas `requirePlatformStaff` (`apps/api/src/backoffice/staff.ts:41`) só reconhece a equipe com sessão `panel`. Um teste deve travar isso.
- **Corrida:** se outra conta ativa ganhar o mesmo celular entre o envio e a confirmação, ou se a conta deixar de ser elegível (ganhou celular, foi congelada ou excluída), a ligação é recusada sem gravar nada.

**Segurança**

- O código vai para o e-mail da conta, com o mesmo tamanho, validade, limite de tentativas (5) e limite de envios dos outros códigos (`issueChallenge`).
- Propósito novo `account_link`, para que um código de `account_recovery`, `panel_login` ou outro nunca sirva aqui, e vice-versa.
- O desafio fica preso à conta (`user_id`) e o `/auth/link/verify` exige que o `signupToken` seja o mesmo celular e aparelho do cadastro.
- **Conta da equipe Alô Cidadão (`platform_role`):** pode ser ligada (decisão do usuário). A sessão do app não alcança o backoffice.
- **Exposição do e-mail:** a resposta mostra só o e-mail mascarado (`maskEmail`). Ela não revela nada além do que o `email_in_use` de hoje já revela.

## 4. API

### `POST /auth/signup` (muda)

Quando o e-mail é de uma conta elegível (seção 3), a API não insere nada, envia o código e responde:

```json
202 { "status": "email_link", "challengeId": "<uuid>", "maskedEmail": "g•••@exemplo.com" }
```

- O sucesso atual continua `201 { "session": … }`. A resposta passa a ser `signupResponseSchema` (sessão ou `email_link`, em `packages/shared/src/auth.ts`), e o app trata as duas.
- Sem envio possível agora (limite de envios), a resposta é `429 { "code": "code_rate_limited", "retryAfterSeconds" }`.
- A checagem de elegibilidade acontece **antes** do insert, por uma função `SECURITY DEFINER` (o `app_user` não enxerga outras contas pela RLS). A função recebe o e-mail e devolve só `id` e `email` da conta elegível, nunca outros campos.
- Conflito de e-mail com conta não elegível continua sendo detectado pelo `users_email_lower_idx` e vira `409 email_in_use`.

### `POST /auth/link/verify` (nova)

```json
corpo:    { "challengeId": "<uuid>", "code": "123456", "signupToken": "…", "acceptedTermsVersion": "<TERMS_VERSION>" }
200:      { "session": … }
400:      code_invalid | code_expired | code_locked
401:      signup_token_invalid
409:      phone_in_use | link_not_allowed
```

- Confere o código (`consumeCode`) e exige `purpose = 'account_link'`.
- Numa transação com contexto da conta: congela a conta parada, se houver; grava celular e termos por `account_link_phone(p_phone, p_email, p_terms_version)`, que age sobre a conta do contexto e reconfere a elegibilidade no próprio `UPDATE`; abre a sessão.
- `link_not_allowed`: a conta deixou de ser elegível entre o envio e a confirmação.

### Banco (migração nova)

- `verification_codes_purpose_check` passa a aceitar `'account_link'`.
- `auth_find_linkable_account(p_email text)` → `(id uuid, email text)`.
- `account_link_phone(p_phone text, p_email text, p_terms_version text)` → `boolean`, sobre `app_current_user()` (o `app_user` não tem `UPDATE (phone)`).
- As duas funções com `SECURITY DEFINER`, `SET search_path = public, pg_temp`, `EXECUTE` só para `app_user`.

## 5. App

**"Quase lá"** (`quase-la.tsx`)

- Resposta `email_link`: segue para a tela nova `/(auth)/ligar-conta`, levando `challengeId`, `maskedEmail`, `signupToken` e a versão dos termos aceita.
- `email_in_use` continua com a mensagem atual.

**Tela nova "Você já tem uma conta"** (`ligar-conta.tsx`, no molde de `confirmar-email.tsx`)

- Título: "Você já tem uma conta".
- Texto: "Este e-mail já é usado no painel da prefeitura. Enviamos um código para {maskedEmail}. Confirme para usar a mesma conta no app."
- `CodeInput` e o botão "Confirmar", que chama `api.linkVerify` e, com sucesso, `signIn(session)`.
- Erros: as mensagens atuais de `code_invalid`, `code_expired` e `code_locked`. Em `code_expired` ou `code_locked`, o botão "Começar de novo" volta para `/(auth)/entrar`.
- Novas mensagens em `login-flow.ts`:
  - `link_not_allowed`: "Não foi possível usar essa conta. Volte e use outro e-mail."
  - `phone_in_use`: mantém a atual.
- Link "Usar outro e-mail": volta para "Quase lá" com o mesmo `signupToken`.

## 6. Testes

- **Banco** (`packages/db`):
  - `auth_find_linkable_account` acha só conta ativa, não excluída, sem celular, ignorando maiúsculas;
  - `account_link_phone` grava celular e termos, recusa conta com celular, congelada ou excluída, e recusa celular de outra conta ativa;
  - o `app_user` não consegue ler outras contas pela função além de `id` e `email`.
- **API** (`apps/api`):
  - signup com e-mail de conta sem celular responde `email_link` e envia o e-mail;
  - signup com e-mail de conta com celular continua `409 email_in_use`;
  - `link/verify` com código certo entra na conta existente, e depois disso `/auth/phone/verify` com o mesmo celular responde `signed_in` na mesma conta;
  - código de outro propósito é recusado; código de outra conta é recusado;
  - `signupToken` com `freezeUserId` congela a conta parada;
  - conta que ganhou celular depois do envio dá `link_not_allowed`;
  - a sessão do app de uma conta ligada (gestor e equipe Alô Cidadão) recebe 401/403 nas rotas do painel e do backoffice;
  - o nome da conta não muda;
  - o aceite dos termos é gravado quando falta.
- **App** (`apps/mobile`): `login-flow` com as mensagens novas; a "Quase lá" segue para `ligar-conta` com a resposta `email_link`.

## 7. Decisões do usuário (10/12/2026)

1. **Conta da equipe Alô Cidadão** (`platform_role`) pode ligar o celular e usar o app como cidadã.
2. **Nome:** fica o da conta do painel, e o digitado em "Quase lá" é ignorado.
3. **Só o código por e-mail basta**, sem pedir o CPF. A sessão do app não abre o painel nem o backoffice, e o código prova a posse do e-mail.
