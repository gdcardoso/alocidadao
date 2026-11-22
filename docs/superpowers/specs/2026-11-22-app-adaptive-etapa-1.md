# App mobile adaptive: etapa 1 (essenciais nativos e modo escuro)

22/11/2026 · Brief aprovado no `/impeccable shape apps/mobile`. Contexto do produto em `apps/mobile/PRODUCT.md` (plataforma `adaptive`).

## Para quem e para quê

- **Público:** o cidadão (todas as idades, na rua, sob sol, com uma mão), o agente de campo (muitas vezes sem internet) e o gestor de prefeitura que avalia a demo num iPhone ou num Android.
- **Tipo de superfície:** _Operate_ (o usuário vai lá para concluir uma tarefa).
- **Critério:** quem usa iPhone ou Android todo dia não tropeça em nada que pareça de outro sistema.

## Resultado esperado

- O app passa no "teste do usuário fluente" nos dois sistemas.
- A identidade do Alô Cidadão continua reconhecível: o azul, as cores de status, os círculos de categoria, a logo e o símbolo.
- O modo escuro funciona e segue a configuração do aparelho.
- O ciclo do produto não muda: Nova → acompanhar → confirmar ou contestar.

## Direção

- **A estrutura e os controles são do sistema; a marca vive no conteúdo.**
  - Ficam nativos, tematizados com a cor da marca: barra de abas, cabeçalhos, voltar, diálogos, painéis e seletores.
  - Ficam desenhados iguais nos dois sistemas: cartões de solicitação, círculos de categoria, selos de status, pilha de fotos, antes e depois e linha do tempo.
- **Fontes:** Lexend só nos títulos grandes das telas principais. Corpo, rótulos e controles usam a fonte do sistema (Roboto no Android, San Francisco no iOS), com os estilos de texto de cada plataforma, que acompanham o tamanho de fonte do aparelho.
- **Nova solicitação:**
  - Android: FAB estendido ("Nova", ícone de câmera) sobre a lista.
  - iOS: botão grande "Nova solicitação" (câmera), fixo acima da barra de abas, no alcance do polegar.
  - A barra de abas passa a ter só seções: Solicitações e Perfil. No agente: Atividades e Perfil.

## O que muda

- Barra de abas nativa no lugar da pílula flutuante.
- Cabeçalho e voltar nativos, pela pilha de navegação: gesto de voltar com prévia no Android e deslizar da borda no iOS.
- Confirmações (descartar, cancelar, sair, excluir conta) com o diálogo do sistema. A confirmação ao fechar com dados preenchidos também protege o gesto de voltar.
- Aviso de solicitação parecida num painel nativo: folha no iOS, painel inferior no Android.
- Filtros da lista (e Lista/Mapa do agente):
  - Android: chips de filtro do Material;
  - iOS: controle segmentado.
- Alvos de toque com o mínimo de cada sistema: 48 dp e 44 pt. Sobem "Ajustar" (hoje 40), adicionar foto (32) e os chips (40).
- Modo escuro completo: cores por papel com valor claro e escuro, logo negativa (`design/marca/vetor/logo-negativa.svg`) e contraste WCAG AA conferido.

## O que fica

- Fluxos, textos, regras e o modelo de dados.
- Cartões, categorias, selos, fotos e linha do tempo (só ganham versão escura).
- A câmera e os ícones Lucide no conteúdo. Nas barras do sistema, os ícones são do próprio sistema.
- O layout de tablet (etapa própria). O iPad continua ativo como hoje.

**Fora de propósito:**

- Material You (cores do papel de parede): a cor é da marca.
- Refazer as telas do zero.
- Mudar textos.

## Estados que precisam funcionar

- Claro e escuro.
- Fonte em 100% e em 130% ou mais.
- Com e sem rede.
- Lista vazia, com 1 e com muitas solicitações.
- Endereço longo, ausente e sendo buscado.
- Painéis e diálogos com o teclado aberto.
- Usuário com os dois perfis (troca entre cidadão e agente).
- Todas as transições são as do sistema, e "reduzir movimento" continua respeitado.

## Decisões em aberto

- **APIs do Expo SDK 58:** confirmar na documentação da versão antes de usar as abas nativas do expo-router, as folhas com altura definida (`formSheet`) do react-native-screens e o gesto de voltar com prévia.
- **Azul no escuro:** `#0057B8` não passa sobre fundo escuro. Propor uma variante e medir o contraste.
- **Tela de abertura no escuro:** a imagem é clara (cidade e faixa). Ela fica clara ou ganha uma versão escura? Decidir com as duas versões lado a lado.
- **iPad:** ativo sem layout próprio; decidir na etapa de tablet.
- **Depois da etapa:** atualizar `docs/design-system.md` e o Pencil (`design/alocidadao.pen`) e gerar o DESIGN.md com `/impeccable document`.

## Ordem de construção

Cada parte é testada no emulador antes da próxima.

1. Modo escuro e cores por papel.
2. Navegação e ação Nova.
3. Cabeçalho e voltar.
4. Diálogos e painéis.
5. Filtros e alvos de toque.
