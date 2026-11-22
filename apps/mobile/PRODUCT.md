# Product

<!-- impeccable:product-schema 1 -->

Escopo: o app mobile do Alô Cidadão (`apps/mobile`), com a área do cidadão e a do agente de campo. O painel web (`apps/web`) e o site (`apps/site`) ainda não têm registro próprio.

## Platform

adaptive

O app é um só (React Native + Expo, Android e iOS). Decisão de 22/11/2026: daqui em diante, ele segue as convenções de cada sistema. O app atual ainda usa uma linguagem visual única nos dois, registrada em `docs/design-system.md`. A passagem para convenções por sistema é um trabalho futuro, e ainda não há regra decidida sobre o que muda e o que fica igual.

## Users

- **Cidadão.** Morador de cidade cuja prefeitura contratou o Alô Cidadão. É de qualquer idade e letramento digital e costuma usar o app na rua, no sol, com uma mão e com a rede fraca. Ele vê um problema (buraco, poste apagado, lixo, poda) e quer avisar a prefeitura, acompanhar o atendimento e dizer se foi resolvido.
- **Agente de campo.** Servidor de uma equipe da prefeitura (Obras, Limpeza Urbana…). Recebe as atividades da equipe, vai até o local, executa e comprova com foto e relato, ou registra um impedimento. Trabalha muitas vezes sem internet.
- A mesma pessoa pode ter os dois perfis (um servidor que também é cidadão). Nesse caso, o app mostra a troca de modo.
- Gestores e administradores usam o painel web, não o app.

## Product Purpose

Fechar o ciclo de uma irregularidade urbana entre o cidadão e a prefeitura: o cidadão relata, o gestor atribui a uma equipe, o agente executa, e o cidadão confirma ou contesta. O sucesso é um problema que sai da rua e um cidadão que vê isso acontecer.

Momento atual (22/11/2026): demonstração para vender, sem prefeitura cliente. A demo usa a Prefeitura de Goiânia com dados do seed (`pnpm db:seed:dev`). O critério de pronto do MVP é uma demonstração ponta a ponta em aparelhos Android e iOS reais, com um atendimento feito offline e push a cada mudança de status (`docs/planejamento-mvp.md`).

## Positioning

- **Ciclo fechado.** A prefeitura não encerra sozinha: o cidadão vê o antes e o depois (a foto dele e a foto do agente) e confirma ou contesta. Sem resposta em 7 dias, o sistema confirma.
- **Agente no mesmo app.** A equipe de campo recebe, executa e comprova pelo mesmo app, inclusive sem internet.
- **Barato e rápido de implantar.** SaaS de baixo custo (infraestrutura de ~US$ 20–35/mês), pensado para prefeituras sem estrutura de TI.
- **Menos duplicidade.** Quem vê um problema já registrado ali perto entra na solicitação existente em vez de abrir outra, e o pedido ganha força.

## Operating Context

- **Cidadão:** rua, luz forte, uma mão, interrupções, rede fraca ou ausente. A solicitação feita sem rede vai para uma fila e é enviada quando a conexão volta.
- **Agente:** em campo, muitas vezes offline. As ações entram numa fila local (SQLite) e sincronizam depois, com ações idempotentes na API (`docs/decisoes/0002-recursos-nativos-offline-e-push.md`).
- **Notificações:** push a cada mudança de status (FCM e APNs diretos, sem intermediário).
- **Avaliação:** gestores de prefeitura veem o app numa demonstração, junto do painel web.

## Capabilities and Constraints

- **Cidadão:**
  - entrar pelo celular, com código pelo WhatsApp;
  - nova solicitação: de 1 a 3 fotos, local por GPS (ajustável no mapa, com limite de distância), tipo e observação opcional;
  - aviso de solicitação parecida aqui perto;
  - recusa quando a cidade não usa o Alô Cidadão (com a orientação do 156);
  - lista com filtros (Todas, Em andamento, Concluídas) e detalhe com linha do tempo;
  - cancelar enquanto está Aberta; confirmar ou contestar (com comentário e foto) quando a prefeitura conclui;
  - perfil com nome, celular, e-mail de recuperação, termos, privacidade, sair e excluir conta.
- **Agente:** lista e mapa das atividades; detalhe com as instruções do gestor, o local e a rota, e as fotos e relatos dos cidadãos; iniciar, concluir (fotos e relato) e registrar impedimento (motivo, detalhes e foto opcional).
- **Status da solicitação:** Aberta, Em atendimento, Aguardando confirmação, Concluída, Cancelada, Recusada e Duplicada. O fluxo é fixo no MVP. O protocolo é sequencial por prefeitura e ano (ex.: `2026-000123`) e só aparece no detalhe.
- **Terminologia** (decidida em 22/11/2026):
  - O cidadão abre e acompanha uma **solicitação**; o app do cidadão não usa "relato". Quem vê o mesmo problema "entra nesta solicitação".
  - No app do agente, o trabalho é uma **atividade**, e o que cada cidadão disse é um **relato**.
  - A anotação da equipe no detalhe do cidadão se chama "Relato da equipe".
- **Técnico:** Expo SDK 58 com development build (sem Expo Go); dados isolados por prefeitura (Row-Level Security); as categorias são da prefeitura (copiadas de um catálogo padrão), e a ordem delas vem da API.
- **Em aberto:**
  - O que muda por sistema na passagem para `adaptive`.
  - Ordenar as categorias por uso: não existe dado de frequência nem campo de ordem.
  - Mostrar quem confirmou (cidadão ou sistema): a API não informa hoje.

## Brand Commitments

- Nome: **Alô Cidadão**. Assinatura: "Você faz uma cidade melhor".
- A fonte oficial da marca são os SVGs aprovados em 23/10/2026, em `design/marca/vetor/` (símbolo, logo, logo negativa, ícone do app).
- A logo nunca é recolorida, distorcida nem colocada sobre foto. Em fundo claro, o símbolo vai direto; em fundo azul ou escuro, vai dentro de um quadrado branco de cantos arredondados.
- A onda e a cidade (o grafismo verde e amarelo) ficam só na abertura do app e no login do painel. A onda só existe como recorte de protótipo (`design/marca/onda.png`); o vetor precisa vir do designer.
- Voz: português claro, direto e respeitoso, falando com "você". Os textos dizem o que aconteceu e o que fazer em seguida, sem jargão técnico (sem coordenadas, sem códigos de erro).

## Evidence on Hand

- Dados de demonstração do seed (Goiânia: prefeitura, equipes, agente, cidadãos, solicitações e atividades) e as fotos de exemplo do seed.
- Arte da marca em `design/marca/` e telas no Pencil, em `design/alocidadao.pen`.
- Capturas antigas do app em `apps/mobile/.screenshots/` (23 e 24/10/2026).
- Termos de Uso e Política de Privacidade dentro do app (`src/legal/`).
- **Não existem:** prefeitura cliente, depoimentos, números de uso ou casos reais. Nada disso pode ser inventado.

## Product Principles

1. **O lugar é a informação principal.** O cidadão pensa em "o buraco da minha rua", não em protocolo. O local precisa estar sempre presente e legível.
2. **Sem rede não é erro.** Toda ação que pode esperar vai para a fila, e a tela diz isso com calma. Só pedem rede as ações que dependem da resposta da prefeitura (cancelar, confirmar, contestar).
3. **O ciclo só fecha com o cidadão.** Concluir é da prefeitura, mas confirmar é do cidadão. O antes e o depois ficam lado a lado.
4. **Uma ação principal por tela, ao alcance do polegar.**
5. **Dizer só o que é verdade.** A interface não promete nem afirma o que o sistema não sabe (por exemplo, não agradece "por confirmar" uma confirmação automática).

## Accessibility & Inclusion

- WCAG AA: texto com contraste de 4,5:1 e bordas de campos e ícones com 3:1. Cor nunca é o único sinal.
- Corpo de texto com no mínimo 16. Respeitar a fonte do sistema (Dynamic Type e escala do Android) sem cortar texto; com escala de 130% ou mais, a grade de categorias passa a 2 colunas.
- Alvos de toque com no mínimo 48 de altura (com as exceções documentadas no design system).
- Todo ícone tocável tem `accessibilityLabel`, e os estados (selecionado, ocupado, desativado) são anunciados.
- Respeitar "reduzir movimento".
- O público inclui pessoas mais velhas e pessoas com pouca familiaridade com apps.
