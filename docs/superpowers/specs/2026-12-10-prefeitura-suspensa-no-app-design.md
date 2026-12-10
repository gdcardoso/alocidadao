# Solicitações de prefeitura suspensa no app do cidadão — design

**Data:** 10/12/2026 · **Base:** `apps/api/src/citizen/requests.ts`, `auto_confirm_requests()` (migração 0052), `apps/mobile/src/citizen/detail-view.ts` e `requests-view.ts`. Fecha a pendência "o que o cidadão vê numa prefeitura suspensa" de `2026-10-26-telas-backoffice-pencil.md`.

## 1. Intenção

Quando a prefeitura cancela o sistema (`tenants.status = 'suspended'`), solicitação nova já é recusada: a cidade passa a ser "não atendida". As solicitações abertas antes continuavam como se nada tivesse mudado: o cidadão podia contestar (reabrindo para uma fila que ninguém vê), a confirmação automática continuava encerrando, e a tela seguia em "Em análise" para sempre.

**Decisão do usuário:** o histórico continua do cidadão, só para leitura, com um aviso de que a prefeitura saiu do Alô Cidadão. Nada muda de status enquanto ela está suspensa; reativada, tudo volta ao normal.

## 2. Regras

Valem para solicitação de prefeitura suspensa com status **em andamento** (`open`, `in_progress`, `awaiting_confirmation`). As já encerradas (`completed`, `rejected`, `cancelled`) aparecem como hoje.

1. **Leitura:** lista e detalhe continuam iguais, com fotos e linha do tempo.
2. **Aviso no detalhe** (no lugar do aviso do status): título "A prefeitura não atende mais pelo Alô Cidadão"; texto "A {nome de exibição} não atende mais pelo Alô Cidadão. Para acompanhar, ligue para a central: {telefone}." Sem telefone cadastrado: "… Para acompanhar, procure a prefeitura."
3. **Na lista:** o cartão perde o destaque de "aguardando você" e a linha de data ganha "· Prefeitura fora do Alô Cidadão".
4. **Ações:** confirmar e contestar ficam escondidos no app e a API recusa com `409 tenant_suspended`. Cancelar continua (só fecha o que é do cidadão).
5. **Confirmação automática:** `auto_confirm_requests()` ignora prefeitura suspensa. Reativada, as que passaram dos 7 dias são confirmadas na rodada seguinte.
6. **Reativação:** nada é gravado na suspensão; as regras dependem só do status atual da prefeitura.

## 3. Contrato

- `requestCardSchema.serviceEnded?: boolean`: `true` quando a prefeitura está suspensa.
- `requestDetailSchema.serviceEnded?: { tenantName: string; centralPhone: string | null } | null`.
- Os dois campos são opcionais, para o app instalado (e o cache dele) continuar lendo respostas antigas e novas.
- `POST /citizen/requests/:id/confirm` e `/contest`: `409 { code: 'tenant_suspended' }`.

## 4. Fora do escopo

- **Transições automáticas por prazo do workflow** (`process_workflow_auto_transitions`) numa prefeitura suspensa: continuam como hoje. Ficam para decidir à parte.
- Aviso por push ao cidadão no momento da suspensão.

## 5. Testes

- **Banco:** a confirmação automática pula prefeitura suspensa e volta a confirmar quando ela é reativada.
- **API:** lista e detalhe trazem `serviceEnded`; confirmar e contestar dão `409 tenant_suspended`; cancelar funciona; prefeitura ativa não traz `serviceEnded`.
- **App:** aviso e rodapé do detalhe; cartão sem destaque e com o texto; mensagem de `tenant_suspended`.
