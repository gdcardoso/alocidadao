# Achados que a crítica não deve trazer de novo

- **Cor dos selos de situação da atividade** (`ui/status-tone.ts`, coluna Atividade de Em
  atendimento e gaveta): "Impedida" em `danger` e "Aguardando revisão" em `success` ficam como
  estão. São as mesmas cores que o agente vê no app, e a exceção à regra do vermelho só para ação
  destrutiva está registrada em `docs/design-system.md` (Selo de status do agente). Decidido em
  2026-12-20.
- **Atribuir em lote sem equipe pré-marcada** (`triage/BatchAssignDialog.tsx`): o lote começa sem
  equipe marcada, mesmo havendo equipe com agente ativo, ao contrário do Atribuir individual (que
  marca a sugerida). É de propósito: em várias ocorrências de uma vez, a pessoa escolhe a equipe
  explicitamente. Decidido em 2026-12-22.

- **Gaveta com atividade de campo aberta não tem botão principal** (decisão do usuário, 2026-12-26, A126): as transições do fluxo ficam todas secundárias enquanto a equipe está em campo (assigned, in_execution, rework_requested, impeded). Mudar de etapa é desvio; não reabrir como "falta ação dominante".

- **O número do sino conta só os não lidos de ocorrências ainda abertas** (decisão do usuário, 2026-12-27, A145): os avisos de ocorrência concluída, recusada, cancelada ou juntada ficam no grupo "Já encerradas", sem contar no número. Não reabrir como "o número não bate com os não lidos".

- **Recusar com pesos diferentes conforme a etapa** (A180, crítica 68): na triagem, recusar é decisão comum e usa `danger-outline`; depois de atribuída é exceção e vai em `danger-text`; nos Impedimentos é uma das opções do próximo passo. Regra registrada em `docs/design-system.md` (Decisão pública num caminho só). Não reabrir como "três formas de Recusar".

- **Gestores e Secretarias como abas** (decisão do usuário, 2026-12-26, A215/A216, crítica 69): Gestores continua aba de "Equipes e agentes" e Secretarias, aba de Categorias. Não reabrir como "escondidos no menu".

- **"Atribuir a uma equipe" sem nome de equipe na gaveta** (A241, crítica 69): o botão abre o diálogo onde a equipe é escolhida (a sugerida vem marcada lá). Nos Impedimentos o nome aparece porque a equipe já foi escolhida na própria tela. Não reabrir.
