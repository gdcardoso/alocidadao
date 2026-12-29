-- Dados do catálogo de atividades (ver tasks/prd-catalogo-atividades, Anexos A, B e C do PRD).
-- 1. Catálogo inicial da planilha do sócio: 11 categorias internas, os problemas específicos, 10
--    formulários e 39 atividades. Gerado de packages/shared/src/activity-catalog-seed.ts; o teste
--    activity-catalog-migration.test.ts confere o banco contra o seed. Não libera nada para ninguém.
-- 2. Categorias antigas de todas as prefeituras (Anexo C): cada uma vai para a atividade do mesmo
--    nome, ou para a do mapa, ou para Elogios e Sugestões. As que caem na mesma atividade numa
--    prefeitura viram uma liberação só (a que tem workflow, senão a de mais ocorrências, senão a
--    mais antiga), e as ocorrências e solicitações passam para ela sem trocar nenhum id. Cada
--    solicitação recebe o problema da categoria de origem (ou "Outro") e a cópia em extra.problem,
--    sem risco, para has_risk não mudar no passado. Categoria sem nenhuma ocorrência é apagada.
-- 3. O modelo "Buraco na Via" passa a sugerir Pavimentação e Vias.
-- Rodar de novo não muda nada: o catálogo usa ON CONFLICT e só categorias sem atividade entram.

-- ── 1. Catálogo inicial ──

INSERT INTO activity_groups (name, icon_group) VALUES
  ('Zeladoria e Infraestrutura Urbana', 'infrastructure'),
  ('Meio Ambiente e Áreas Verdes', 'environment'),
  ('Trânsito e Transporte', 'infrastructure'),
  ('Vigilância Sanitária e Saúde Pública', 'public_services'),
  ('Fiscalização de Posturas e Obras', 'public_services'),
  ('Assistência Social e Segurança', 'public_services'),
  ('Ouvidoria Geral e Serviços Administrativos', 'public_services'),
  ('Manutenção de Estradas Vicinais', 'infrastructure'),
  ('Pontes, Mata-Burros e Drenagem Rural', 'infrastructure'),
  ('Infraestrutura e Serviços Públicos no Campo', 'public_services'),
  ('Apoio ao Produtor e Meio Ambiente Rural', 'environment')
ON CONFLICT (name_key) DO NOTHING;--> statement-breakpoint

INSERT INTO problems (name, risk) VALUES
  ('Tapa-buraco', false),
  ('Afundamento de asfalto', false),
  ('Manutenção de calçada pública', false),
  ('Recapeamento', false),
  ('Lâmpada queimada', false),
  ('Poste apagado', false),
  ('Luminária piscando ou quebrada', false),
  ('Novo ponto de luz', false),
  ('Bueiro ou boca de lobo entupido', false),
  ('Tampa de bueiro quebrada ou ausente', false),
  ('Ponto de alagamento', true),
  ('Coleta de lixo domiciliar atrasada', false),
  ('Recolhimento de entulho ou volumosos (móveis velhos, galhos)', false),
  ('Varrição de rua', false),
  ('Fornecimento de cascalho ou terra para aterro', false),
  ('Poda de árvore (risco de queda ou encostando na fiação)', true),
  ('Árvore caída', true),
  ('Plantio de árvore', false),
  ('Mato alto em praça', false),
  ('Mato alto em canteiro', false),
  ('Mato alto em terreno baldio público', false),
  ('Descarte irregular de lixo ou entulho', false),
  ('Queimada urbana', true),
  ('Poluição sonora (som alto, perturbação)', false),
  ('Maus-tratos a animais', false),
  ('Animal solto ou morto em via pública', false),
  ('Placa de trânsito caída, danificada ou encoberta', false),
  ('Faixa de pedestre ou lombada apagada', false),
  ('Semáforo apagado', true),
  ('Semáforo piscando em amarelo ou dessincronizado', false),
  ('Veículo abandonado na via', false),
  ('Estacionamento irregular (garagem ou vaga especial)', false),
  ('Abrigo ou ponto de ônibus danificado', false),
  ('Atraso ou itinerário de linha municipal', false),
  ('Foco do mosquito Aedes aegypti (água parada, piscina sem tratamento)', false),
  ('Escorpiões', false),
  ('Ratos', false),
  ('Caramujos', false),
  ('Falta de higiene em estabelecimento comercial', false),
  ('Venda de produto vencido', false),
  ('Manutenção predial em UBS ou UPA', false),
  ('Falta de medicamento na rede municipal', false),
  ('Elogio ao atendimento de saúde', false),
  ('Reclamação do atendimento de saúde', false),
  ('Construção sem alvará', false),
  ('Calçada obstruída por obra ou comércio', false),
  ('Lote baldio sujo ou sem muro ou calçada', false),
  ('Vendedor irregular obstruindo a via', false),
  ('Acolhimento de pessoa em situação de rua', false),
  ('Vandalismo em patrimônio público (pichação, depredação)', false),
  ('Ronda preventiva em escola ou praça', false),
  ('Pedido de dados públicos', false),
  ('Sugestão de melhoria', false),
  ('Elogio a servidor', false),
  ('Dúvida ou revisão de IPTU', false),
  ('Segunda via de guia', false),
  ('Costela de vaca', false),
  ('Erosão na estrada', false),
  ('Buracos na estrada', false),
  ('Atoleiro ou lamaçal em ponto crítico', false),
  ('Barreira ou deslizamento de terra', true),
  ('Mato alto nas laterais prejudicando a visibilidade', false),
  ('Queda de ponte', true),
  ('Madeira podre ou solta no tablado', false),
  ('Cabeceira cedendo ou risco estrutural', true),
  ('Manutenção de mata-burro', false),
  ('Trilho de mata-burro quebrado', false),
  ('Limpeza por baixo do mata-burro', false),
  ('Instalação de novo mata-burro', false),
  ('Manilha quebrada', false),
  ('Instalação de tubulação para escoamento', false),
  ('Manutenção de caixa seca (bolsão)', false),
  ('Atraso do ônibus escolar', false),
  ('Falta de ônibus escolar', false),
  ('Ônibus escolar em estado precário', false),
  ('Inclusão de rota ou ponto', false),
  ('Lâmpada queimada na entrada de propriedade', false),
  ('Bomba de poço comunitário com defeito', false),
  ('Pedido de caminhão-pipa', false),
  ('Atendimento itinerante', false),
  ('Manutenção de posto de saúde distrital', false),
  ('Agendamento de horas-máquina', false),
  ('Queimada irregular em pastagem ou mata', true),
  ('Desmatamento ilegal', false),
  ('Assoreamento ou contaminação de córrego ou nascente', false),
  ('Animal solto em estrada', true),
  ('Suspeita de doença de notificação obrigatória', false),
  ('Ponto de coleta em comunidade afastada', false)
ON CONFLICT (name_key) DO NOTHING;--> statement-breakpoint

INSERT INTO forms (name, definition, is_default) VALUES
  ('Padrão', '{"photos":{"mode":"required","min":1,"max":3},"description":{"mode":"optional"},"location":{"mode":"required"},"allowAnonymous":false,"fields":[]}'::jsonb, true),
  ('Pavimentação', '{"photos":{"mode":"required","min":1,"max":3},"description":{"mode":"optional"},"location":{"mode":"required"},"allowAnonymous":false,"fields":[{"id":"2670d466-dad7-43ee-b599-43c7daf6d3f3","type":"yes_no","label":"O buraco está no meio da pista?","required":false,"riskOnYes":true},{"id":"0fe75a2b-ca59-40c7-9fba-94323d33ddc2","type":"yes_no","label":"O buraco já causou algum acidente?","required":false,"riskOnYes":true}]}'::jsonb, false),
  ('Iluminação', '{"photos":{"mode":"required","min":1,"max":3},"description":{"mode":"optional"},"location":{"mode":"required"},"allowAnonymous":false,"fields":[{"id":"9be1a7a6-082b-42c9-b382-c0000881f6d1","type":"text","label":"Número da plaqueta do poste","help":"Fica numa plaqueta presa ao poste.","required":false,"maxLength":30},{"id":"1539a18b-8031-431f-aff6-314619e2240f","type":"select","label":"Tipo de defeito","required":true,"options":[{"id":"f7ea19bf-a274-40f3-90b0-45882ab6641d","label":"Lâmpada apagada à noite","risk":false},{"id":"b9bbcfae-98fc-4568-96f7-29830d45d84c","label":"Acesa durante o dia","risk":false},{"id":"cdf0947d-ae38-4abe-af82-ca9dc5a7e64a","label":"Piscando","risk":false},{"id":"34d99575-44f1-4535-8bcb-4034b3e04d1c","label":"Poste danificado ou caído","risk":true}]}]}'::jsonb, false),
  ('Cascalho / Terra', '{"photos":{"mode":"required","min":1,"max":3},"description":{"mode":"optional"},"location":{"mode":"required"},"allowAnonymous":false,"fields":[{"id":"a188a369-70ba-4a3a-a5e5-a3a472134f62","type":"select","label":"Finalidade","required":true,"options":[{"id":"87d3698b-b3fa-4283-bb90-36b97625161f","label":"Nivelamento de lote","risk":false},{"id":"d1c54c50-5d24-4fb3-93db-6282509e20c5","label":"Quintal alagadiço","risk":false},{"id":"e874c1de-8921-4862-b0d1-8f72a21f43ce","label":"Acesso ou garagem","risk":false},{"id":"fdea9a63-ccb9-4f9a-ba07-0941068ab9e2","label":"Obra comunitária","risk":false}]},{"id":"7563800d-cb5e-4c85-a29e-80c82d539197","type":"number","label":"Quantidade estimada","help":"Número de viagens de caminhão caçamba.","required":true,"min":1,"max":5,"unit":"caçambas","integer":true},{"id":"6027d009-ddb4-48e3-9afd-4d8f036c9fb8","type":"checkbox","label":"Confirmo que a rua e a entrada comportam manobra e basculamento de caminhão caçamba sem fiação baixa","required":false},{"id":"57dcd23b-1120-4ca4-bb48-9da55b76b590","type":"checkbox","label":"Estou ciente de que o pedido passará por vistoria técnica e seguirá o cronograma da prefeitura","required":true}]}'::jsonb, false),
  ('Estradas rurais', '{"photos":{"mode":"optional","min":0,"max":3},"description":{"mode":"optional"},"location":{"mode":"required"},"allowAnonymous":false,"fields":[{"id":"69c0faf4-25bf-4c8c-8f74-5842d6e33c8a","type":"text","label":"Ponto de referência","help":"Nome da fazenda, córrego, comunidade ou km aproximado.","required":true,"maxLength":200},{"id":"28168a86-c6d6-40e1-a20f-c3fbd24173a4","type":"select","label":"Situação da via","required":true,"options":[{"id":"86780db6-a76e-4bd2-8363-0fa7162723b3","label":"Trânsito totalmente bloqueado (urgente)","risk":true},{"id":"59468dbc-ae45-412f-8823-af4a1ab6bd98","label":"Trânsito em meia pista ou risco alto","risk":true},{"id":"f9a99b4e-cf08-4635-b802-a595488f5763","label":"Transitando com dificuldade (manutenção preventiva)","risk":false}]},{"id":"e17f4e69-cdd5-4da1-9d3f-0ffa3d942b1b","type":"checkbox","label":"Esta via é rota de ônibus escolar ou de caminhão de leite","required":false}]}'::jsonb, false),
  ('Pontes', '{"photos":{"mode":"optional","min":0,"max":3},"description":{"mode":"optional"},"location":{"mode":"required"},"allowAnonymous":false,"fields":[{"id":"69c0faf4-25bf-4c8c-8f74-5842d6e33c8a","type":"text","label":"Ponto de referência","help":"Nome da fazenda, córrego, comunidade ou km aproximado.","required":true,"maxLength":200},{"id":"28168a86-c6d6-40e1-a20f-c3fbd24173a4","type":"select","label":"Situação da via","required":true,"options":[{"id":"86780db6-a76e-4bd2-8363-0fa7162723b3","label":"Trânsito totalmente bloqueado (urgente)","risk":true},{"id":"59468dbc-ae45-412f-8823-af4a1ab6bd98","label":"Trânsito em meia pista ou risco alto","risk":true},{"id":"f9a99b4e-cf08-4635-b802-a595488f5763","label":"Transitando com dificuldade (manutenção preventiva)","risk":false}]},{"id":"e17f4e69-cdd5-4da1-9d3f-0ffa3d942b1b","type":"checkbox","label":"Esta via é rota de ônibus escolar ou de caminhão de leite","required":false},{"id":"c70ce7e2-f9e5-4698-8ceb-a0f12709ecd5","type":"select","label":"Tipo de estrutura","required":true,"options":[{"id":"343c5891-e8a6-403e-8565-b8a256f62af6","label":"Madeira","risk":false},{"id":"c1e013d8-4f86-4961-baa1-05aab6815369","label":"Concreto","risk":false},{"id":"4ab5d799-4962-4f83-810f-83121877367e","label":"Tubo ou manilha","risk":false}]}]}'::jsonb, false),
  ('Patrulha Mecanizada', '{"photos":{"mode":"optional","min":0,"max":3},"description":{"mode":"optional"},"location":{"mode":"required"},"allowAnonymous":false,"fields":[{"id":"5ab53aa1-7763-49c2-9fe5-bf76d60cff35","type":"select","label":"Serviço desejado","required":true,"options":[{"id":"22f87861-d8cf-475c-a8f2-813850ac7a4b","label":"Gradagem","risk":false},{"id":"ed5aab41-171d-44a8-a191-6826cf31ceb1","label":"Aração","risk":false},{"id":"c8085932-3d44-45c0-82ce-d909755714ac","label":"Silagem","risk":false},{"id":"ebc2cc05-f9e6-4de0-9195-535d14355cfa","label":"Terraplanagem ou curva de nível","risk":false}]},{"id":"94e497f0-f96c-481d-8d63-8e4359a7987a","type":"number","label":"Área aproximada","required":true,"min":0.1,"max":10000,"unit":"hectares","integer":false},{"id":"a27c162c-80c3-43d6-8b55-9e275d550fb5","type":"text","label":"Inscrição Estadual ou CAF","help":"Opcional: ajuda a confirmar o enquadramento como pequeno produtor.","required":false,"maxLength":30}]}'::jsonb, false),
  ('Denúncia', '{"photos":{"mode":"required","min":1,"max":3},"description":{"mode":"optional"},"location":{"mode":"required"},"allowAnonymous":true,"fields":[]}'::jsonb, false),
  ('Atendimento', '{"photos":{"mode":"optional","min":0,"max":3},"description":{"mode":"required"},"location":{"mode":"optional"},"allowAnonymous":false,"fields":[]}'::jsonb, false),
  ('Tributos', '{"photos":{"mode":"hidden","min":0,"max":0},"description":{"mode":"required"},"location":{"mode":"optional"},"allowAnonymous":false,"fields":[{"id":"625fedd9-1756-4139-b7ac-f5b95cd94575","type":"link","label":"Emitir segunda via de guia"}]}'::jsonb, false)
ON CONFLICT (name_key) DO NOTHING;--> statement-breakpoint

INSERT INTO activities (name, icon, icon_group, group_id, zone_urban, zone_rural, allow_other, form_id, cluster_radius_m, mode, origin)
SELECT v.name, v.icon, v.icon_group::icon_group, g.id, v.zone_urban, v.zone_rural, v.allow_other, f.id, v.radius, v.mode, 'base'
FROM (VALUES
  ('Pavimentação e Vias', 'construction', 'infrastructure', 'Zeladoria e Infraestrutura Urbana', true, false, true, 'Pavimentação', 30, 'request'),
  ('Iluminação Pública', 'lightbulb', 'infrastructure', 'Zeladoria e Infraestrutura Urbana', true, false, true, 'Iluminação', 25, 'request'),
  ('Drenagem e Chuvas', 'cloud-rain-wind', 'infrastructure', 'Zeladoria e Infraestrutura Urbana', true, false, true, 'Padrão', 30, 'request'),
  ('Limpeza Urbana', 'trash-2', 'infrastructure', 'Zeladoria e Infraestrutura Urbana', true, false, true, 'Padrão', 30, 'request'),
  ('Apoio a Obras / Materiais', 'truck', 'infrastructure', 'Zeladoria e Infraestrutura Urbana', true, false, false, 'Cascalho / Terra', 30, 'request'),
  ('Arborização', 'trees', 'environment', 'Meio Ambiente e Áreas Verdes', true, false, true, 'Padrão', 30, 'request'),
  ('Manutenção de Espaços', 'shrub', 'environment', 'Meio Ambiente e Áreas Verdes', true, false, true, 'Padrão', 50, 'request'),
  ('Denúncias Ambientais', 'megaphone', 'environment', 'Meio Ambiente e Áreas Verdes', true, false, true, 'Denúncia', 50, 'request'),
  ('Sinalização', 'signpost', 'infrastructure', 'Trânsito e Transporte', true, false, true, 'Padrão', 50, 'request'),
  ('Semáforos', 'traffic-cone', 'infrastructure', 'Trânsito e Transporte', true, false, true, 'Padrão', 30, 'request'),
  ('Fiscalização de Trânsito', 'car-front', 'infrastructure', 'Trânsito e Transporte', true, false, true, 'Denúncia', 30, 'request'),
  ('Transporte Coletivo', 'bus', 'infrastructure', 'Trânsito e Transporte', true, false, true, 'Atendimento', 50, 'request'),
  ('Combate a Endemias', 'bug', 'public_services', 'Vigilância Sanitária e Saúde Pública', true, false, true, 'Denúncia', 50, 'request'),
  ('Vigilância Sanitária', 'shield-check', 'public_services', 'Vigilância Sanitária e Saúde Pública', true, false, true, 'Denúncia', 30, 'request'),
  ('Serviços de Saúde', 'stethoscope', 'public_services', 'Vigilância Sanitária e Saúde Pública', true, false, true, 'Atendimento', 30, 'request'),
  ('Obras Irregulares', 'hard-hat', 'public_services', 'Fiscalização de Posturas e Obras', true, false, true, 'Denúncia', 30, 'request'),
  ('Terrenos Particulares', 'fence', 'public_services', 'Fiscalização de Posturas e Obras', true, false, false, 'Denúncia', 30, 'request'),
  ('Comércio Ambulante', 'shopping-cart', 'public_services', 'Fiscalização de Posturas e Obras', true, false, false, 'Denúncia', 50, 'request'),
  ('Abordagem Social', 'hand-heart', 'public_services', 'Assistência Social e Segurança', true, false, false, 'Padrão', 100, 'request'),
  ('Guarda Municipal', 'shield', 'public_services', 'Assistência Social e Segurança', true, false, true, 'Denúncia', 50, 'request'),
  ('Acesso à Informação (LAI)', 'file-search', 'public_services', 'Ouvidoria Geral e Serviços Administrativos', true, true, false, 'Atendimento', 0, 'request'),
  ('Elogios e Sugestões', 'message-square-heart', 'public_services', 'Ouvidoria Geral e Serviços Administrativos', true, true, true, 'Atendimento', 0, 'request'),
  ('Tributos', 'receipt', 'public_services', 'Ouvidoria Geral e Serviços Administrativos', true, true, false, 'Tributos', 0, 'request'),
  ('Patrolamento e Nivelamento', 'tractor', 'infrastructure', 'Manutenção de Estradas Vicinais', false, true, true, 'Estradas rurais', 500, 'request'),
  ('Cascalhamento', 'shovel', 'infrastructure', 'Manutenção de Estradas Vicinais', false, true, false, 'Estradas rurais', 500, 'request'),
  ('Desobstrução de Vias', 'axe', 'infrastructure', 'Manutenção de Estradas Vicinais', false, true, true, 'Estradas rurais', 500, 'request'),
  ('Roçagem de Margens', 'scissors', 'infrastructure', 'Manutenção de Estradas Vicinais', false, true, false, 'Estradas rurais', 500, 'request'),
  ('Pontes e Pontilhões', 'bridge', 'infrastructure', 'Pontes, Mata-Burros e Drenagem Rural', false, true, true, 'Pontes', 300, 'request'),
  ('Mata-Burros', 'grip-horizontal', 'infrastructure', 'Pontes, Mata-Burros e Drenagem Rural', false, true, true, 'Estradas rurais', 300, 'request'),
  ('Bueiros e Manilhas', 'cylinder', 'infrastructure', 'Pontes, Mata-Burros e Drenagem Rural', false, true, true, 'Estradas rurais', 300, 'request'),
  ('Curvas de Nível / Bacias de Contenção', 'mountain', 'infrastructure', 'Pontes, Mata-Burros e Drenagem Rural', false, true, false, 'Estradas rurais', 300, 'request'),
  ('Transporte Escolar Rural', 'school', 'public_services', 'Infraestrutura e Serviços Públicos no Campo', false, true, true, 'Atendimento', 0, 'request'),
  ('Iluminação em Comunidades/Distritos', 'lamp', 'public_services', 'Infraestrutura e Serviços Públicos no Campo', false, true, true, 'Iluminação', 100, 'request'),
  ('Abastecimento de Água (Poços/Cisternas)', 'droplet', 'public_services', 'Infraestrutura e Serviços Públicos no Campo', false, true, true, 'Padrão', 300, 'request'),
  ('Saúde Rural', 'hospital', 'public_services', 'Infraestrutura e Serviços Públicos no Campo', false, true, true, 'Atendimento', 0, 'request'),
  ('Fomento Agropecuário (Patrulha Mecanizada)', 'wheat', 'environment', 'Apoio ao Produtor e Meio Ambiente Rural', false, true, false, 'Patrulha Mecanizada', 0, 'request'),
  ('Denúncias Ambientais Rurais', 'flame', 'environment', 'Apoio ao Produtor e Meio Ambiente Rural', false, true, true, 'Denúncia', 500, 'request'),
  ('Sanidade Animal', 'paw-print', 'environment', 'Apoio ao Produtor e Meio Ambiente Rural', false, true, true, 'Padrão', 300, 'request'),
  ('Coleta de Lixo Rural / Embalagens', 'recycle', 'environment', 'Apoio ao Produtor e Meio Ambiente Rural', false, true, false, 'Padrão', 300, 'request')
) AS v (name, icon, icon_group, group_name, zone_urban, zone_rural, allow_other, form_name, radius, mode)
JOIN activity_groups g ON g.name = v.group_name
JOIN forms f ON f.name = v.form_name
ON CONFLICT (name_key) DO NOTHING;--> statement-breakpoint

INSERT INTO activity_problems (activity_id, problem_id, position)
SELECT a.id, p.id, v.position
FROM (VALUES
  ('Pavimentação e Vias', 'Tapa-buraco', 0),
  ('Pavimentação e Vias', 'Afundamento de asfalto', 1),
  ('Pavimentação e Vias', 'Manutenção de calçada pública', 2),
  ('Pavimentação e Vias', 'Recapeamento', 3),
  ('Iluminação Pública', 'Lâmpada queimada', 0),
  ('Iluminação Pública', 'Poste apagado', 1),
  ('Iluminação Pública', 'Luminária piscando ou quebrada', 2),
  ('Iluminação Pública', 'Novo ponto de luz', 3),
  ('Drenagem e Chuvas', 'Bueiro ou boca de lobo entupido', 0),
  ('Drenagem e Chuvas', 'Tampa de bueiro quebrada ou ausente', 1),
  ('Drenagem e Chuvas', 'Ponto de alagamento', 2),
  ('Limpeza Urbana', 'Coleta de lixo domiciliar atrasada', 0),
  ('Limpeza Urbana', 'Recolhimento de entulho ou volumosos (móveis velhos, galhos)', 1),
  ('Limpeza Urbana', 'Varrição de rua', 2),
  ('Apoio a Obras / Materiais', 'Fornecimento de cascalho ou terra para aterro', 0),
  ('Arborização', 'Poda de árvore (risco de queda ou encostando na fiação)', 0),
  ('Arborização', 'Árvore caída', 1),
  ('Arborização', 'Plantio de árvore', 2),
  ('Manutenção de Espaços', 'Mato alto em praça', 0),
  ('Manutenção de Espaços', 'Mato alto em canteiro', 1),
  ('Manutenção de Espaços', 'Mato alto em terreno baldio público', 2),
  ('Denúncias Ambientais', 'Descarte irregular de lixo ou entulho', 0),
  ('Denúncias Ambientais', 'Queimada urbana', 1),
  ('Denúncias Ambientais', 'Poluição sonora (som alto, perturbação)', 2),
  ('Denúncias Ambientais', 'Maus-tratos a animais', 3),
  ('Denúncias Ambientais', 'Animal solto ou morto em via pública', 4),
  ('Sinalização', 'Placa de trânsito caída, danificada ou encoberta', 0),
  ('Sinalização', 'Faixa de pedestre ou lombada apagada', 1),
  ('Semáforos', 'Semáforo apagado', 0),
  ('Semáforos', 'Semáforo piscando em amarelo ou dessincronizado', 1),
  ('Fiscalização de Trânsito', 'Veículo abandonado na via', 0),
  ('Fiscalização de Trânsito', 'Estacionamento irregular (garagem ou vaga especial)', 1),
  ('Transporte Coletivo', 'Abrigo ou ponto de ônibus danificado', 0),
  ('Transporte Coletivo', 'Atraso ou itinerário de linha municipal', 1),
  ('Combate a Endemias', 'Foco do mosquito Aedes aegypti (água parada, piscina sem tratamento)', 0),
  ('Combate a Endemias', 'Escorpiões', 1),
  ('Combate a Endemias', 'Ratos', 2),
  ('Combate a Endemias', 'Caramujos', 3),
  ('Vigilância Sanitária', 'Falta de higiene em estabelecimento comercial', 0),
  ('Vigilância Sanitária', 'Venda de produto vencido', 1),
  ('Serviços de Saúde', 'Manutenção predial em UBS ou UPA', 0),
  ('Serviços de Saúde', 'Falta de medicamento na rede municipal', 1),
  ('Serviços de Saúde', 'Elogio ao atendimento de saúde', 2),
  ('Serviços de Saúde', 'Reclamação do atendimento de saúde', 3),
  ('Obras Irregulares', 'Construção sem alvará', 0),
  ('Obras Irregulares', 'Calçada obstruída por obra ou comércio', 1),
  ('Terrenos Particulares', 'Lote baldio sujo ou sem muro ou calçada', 0),
  ('Comércio Ambulante', 'Vendedor irregular obstruindo a via', 0),
  ('Abordagem Social', 'Acolhimento de pessoa em situação de rua', 0),
  ('Guarda Municipal', 'Vandalismo em patrimônio público (pichação, depredação)', 0),
  ('Guarda Municipal', 'Ronda preventiva em escola ou praça', 1),
  ('Acesso à Informação (LAI)', 'Pedido de dados públicos', 0),
  ('Elogios e Sugestões', 'Sugestão de melhoria', 0),
  ('Elogios e Sugestões', 'Elogio a servidor', 1),
  ('Tributos', 'Dúvida ou revisão de IPTU', 0),
  ('Tributos', 'Segunda via de guia', 1),
  ('Patrolamento e Nivelamento', 'Costela de vaca', 0),
  ('Patrolamento e Nivelamento', 'Erosão na estrada', 1),
  ('Patrolamento e Nivelamento', 'Buracos na estrada', 2),
  ('Cascalhamento', 'Atoleiro ou lamaçal em ponto crítico', 0),
  ('Desobstrução de Vias', 'Árvore caída', 0),
  ('Desobstrução de Vias', 'Barreira ou deslizamento de terra', 1),
  ('Roçagem de Margens', 'Mato alto nas laterais prejudicando a visibilidade', 0),
  ('Pontes e Pontilhões', 'Queda de ponte', 0),
  ('Pontes e Pontilhões', 'Madeira podre ou solta no tablado', 1),
  ('Pontes e Pontilhões', 'Cabeceira cedendo ou risco estrutural', 2),
  ('Mata-Burros', 'Manutenção de mata-burro', 0),
  ('Mata-Burros', 'Trilho de mata-burro quebrado', 1),
  ('Mata-Burros', 'Limpeza por baixo do mata-burro', 2),
  ('Mata-Burros', 'Instalação de novo mata-burro', 3),
  ('Bueiros e Manilhas', 'Bueiro ou boca de lobo entupido', 0),
  ('Bueiros e Manilhas', 'Manilha quebrada', 1),
  ('Bueiros e Manilhas', 'Instalação de tubulação para escoamento', 2),
  ('Curvas de Nível / Bacias de Contenção', 'Manutenção de caixa seca (bolsão)', 0),
  ('Transporte Escolar Rural', 'Atraso do ônibus escolar', 0),
  ('Transporte Escolar Rural', 'Falta de ônibus escolar', 1),
  ('Transporte Escolar Rural', 'Ônibus escolar em estado precário', 2),
  ('Transporte Escolar Rural', 'Inclusão de rota ou ponto', 3),
  ('Iluminação em Comunidades/Distritos', 'Lâmpada queimada', 0),
  ('Iluminação em Comunidades/Distritos', 'Lâmpada queimada na entrada de propriedade', 1),
  ('Abastecimento de Água (Poços/Cisternas)', 'Bomba de poço comunitário com defeito', 0),
  ('Abastecimento de Água (Poços/Cisternas)', 'Pedido de caminhão-pipa', 1),
  ('Saúde Rural', 'Atendimento itinerante', 0),
  ('Saúde Rural', 'Manutenção de posto de saúde distrital', 1),
  ('Fomento Agropecuário (Patrulha Mecanizada)', 'Agendamento de horas-máquina', 0),
  ('Denúncias Ambientais Rurais', 'Queimada irregular em pastagem ou mata', 0),
  ('Denúncias Ambientais Rurais', 'Desmatamento ilegal', 1),
  ('Denúncias Ambientais Rurais', 'Assoreamento ou contaminação de córrego ou nascente', 2),
  ('Sanidade Animal', 'Animal solto em estrada', 0),
  ('Sanidade Animal', 'Suspeita de doença de notificação obrigatória', 1),
  ('Coleta de Lixo Rural / Embalagens', 'Ponto de coleta em comunidade afastada', 0)
) AS v (activity_name, problem_name, position)
JOIN activities a ON a.name = v.activity_name
JOIN problems p ON p.name = v.problem_name
ON CONFLICT (activity_id, problem_id) DO NOTHING;--> statement-breakpoint

-- ── 2. Categorias antigas ──

CREATE TEMP TABLE legacy_category_map (
  name_key text PRIMARY KEY,
  activity_name text NOT NULL,
  problem_name text
) ON COMMIT DROP;--> statement-breakpoint

INSERT INTO legacy_category_map (name_key, activity_name, problem_name) VALUES
  ('buraco na via', 'Pavimentação e Vias', 'Tapa-buraco'),
  ('calcada', 'Pavimentação e Vias', 'Manutenção de calçada pública'),
  ('iluminacao', 'Iluminação Pública', 'Lâmpada queimada'),
  ('esgoto', 'Drenagem e Chuvas', NULL),
  ('lixo e entulho', 'Limpeza Urbana', 'Recolhimento de entulho ou volumosos (móveis velhos, galhos)'),
  ('poda de arvore', 'Arborização', 'Poda de árvore (risco de queda ou encostando na fiação)'),
  ('sinalizacao', 'Sinalização', 'Placa de trânsito caída, danificada ou encoberta'),
  ('animal', 'Denúncias Ambientais', 'Animal solto ou morto em via pública'),
  ('outro', 'Elogios e Sugestões', NULL);--> statement-breakpoint

DO $$
DECLARE
  v_fallback uuid := (SELECT id FROM activities WHERE name = 'Elogios e Sugestões');
  v_merged integer := 0;
  v_deleted integer := 0;
  v_released integer := 0;
  v_fallback_count integer := 0;
  v_requests integer := 0;
BEGIN
  IF v_fallback IS NULL THEN
    RAISE EXCEPTION 'catálogo sem a atividade Elogios e Sugestões';
  END IF;

  -- Destino de cada categoria ainda sem atividade: a atividade do mesmo nome, a do mapa ou a de
  -- reserva. O problema só vem do mapa; nos demais casos é "Outro".
  CREATE TEMP TABLE legacy_targets ON COMMIT DROP AS
  SELECT
    c.id AS category_id,
    c.tenant_id,
    c.workflow_id,
    c.created_at,
    coalesce(same.id, mapped.id, v_fallback) AS activity_id,
    CASE WHEN same.id IS NULL AND mapped.id IS NOT NULL THEN p.id END AS problem_id,
    (same.id IS NULL AND mapped.id IS NULL) AS fallback,
    (SELECT count(*) FROM occurrences o WHERE o.tenant_id = c.tenant_id AND o.category_id = c.id)
      AS occurrence_count
  FROM categories c
  LEFT JOIN activities same ON same.name_key = department_name_key(c.name)
  LEFT JOIN legacy_category_map m ON m.name_key = department_name_key(c.name)
  LEFT JOIN activities mapped ON mapped.name = m.activity_name
  LEFT JOIN problems p ON p.name = m.problem_name
  WHERE c.activity_id IS NULL;

  SELECT count(*) INTO v_fallback_count FROM legacy_targets WHERE fallback AND occurrence_count > 0;

  -- Problema e cópia em cada solicitação, pela categoria de origem (antes de unir).
  UPDATE requests r SET
    problem_id = t.problem_id,
    problem_other = (t.problem_id IS NULL),
    extra = r.extra || jsonb_build_object('problem', CASE
      WHEN t.problem_id IS NULL
        THEN jsonb_build_object('id', NULL, 'name', 'Outro', 'risk', false, 'other', true)
      ELSE jsonb_build_object(
        'id', t.problem_id, 'name', (SELECT name FROM problems WHERE id = t.problem_id),
        'risk', false, 'other', false)
    END)
  FROM legacy_targets t
  WHERE r.tenant_id = t.tenant_id AND r.category_id = t.category_id AND r.problem_id IS NULL
    AND NOT r.problem_other;
  GET DIAGNOSTICS v_requests = ROW_COUNT;

  -- A liberação que fica, por prefeitura e atividade (só onde houve ocorrência).
  CREATE TEMP TABLE legacy_keepers ON COMMIT DROP AS
  SELECT DISTINCT ON (t.tenant_id, t.activity_id)
    t.tenant_id, t.activity_id, t.category_id AS keeper_id
  FROM legacy_targets t
  WHERE EXISTS (
    SELECT 1 FROM legacy_targets x
    WHERE x.tenant_id = t.tenant_id AND x.activity_id = t.activity_id AND x.occurrence_count > 0
  )
  ORDER BY t.tenant_id, t.activity_id, (t.workflow_id IS NULL), t.occurrence_count DESC,
    t.created_at, t.category_id;

  -- Ocorrências das demais passam para a que fica (as solicitações vão junto: ON UPDATE CASCADE).
  UPDATE occurrences o SET category_id = k.keeper_id
  FROM legacy_targets t
  JOIN legacy_keepers k ON k.tenant_id = t.tenant_id AND k.activity_id = t.activity_id
  WHERE o.tenant_id = t.tenant_id AND o.category_id = t.category_id
    AND t.category_id <> k.keeper_id;

  -- Apaga as categorias que não ficam (as unidas e as sem nenhuma ocorrência).
  DELETE FROM categories c
  USING legacy_targets t
  WHERE c.id = t.category_id
    AND NOT EXISTS (SELECT 1 FROM legacy_keepers k WHERE k.keeper_id = t.category_id);
  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  SELECT count(*) - count(DISTINCT (tenant_id, activity_id)) INTO v_merged
    FROM legacy_targets WHERE occurrence_count > 0;

  -- A que fica vira a liberação da atividade (o gatilho copia nome, ícone e raio).
  UPDATE categories c SET activity_id = k.activity_id
  FROM legacy_keepers k
  WHERE c.id = k.keeper_id;
  GET DIAGNOSTICS v_released = ROW_COUNT;

  RAISE NOTICE '[migração] atividades: % liberações a partir das categorias antigas, % categorias unidas, % apagadas, % solicitações com problema; % categorias com ocorrências foram para Elogios e Sugestões',
    v_released, v_merged, v_deleted, v_requests, v_fallback_count;
END
$$;--> statement-breakpoint

ALTER TABLE categories ALTER COLUMN activity_id SET NOT NULL;--> statement-breakpoint

-- ── 3. Modelo de workflow ──

UPDATE workflow_templates SET suggested_category = 'Pavimentação e Vias'
  WHERE department_name_key(suggested_category) = 'buraco na via';
