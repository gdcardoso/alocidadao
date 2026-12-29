import type { FormDefinition, Zone } from './activity-catalog.js';
import type { IconGroup } from './enums.js';

/**
 * Catálogo inicial (planilha do sócio, Anexos A, B e C do PRD em tasks/prd-catalogo-atividades).
 * A migração 0073 grava exatamente isto; `activity-catalog-migration.test.ts` confere o banco contra
 * estas constantes, e o script de liberação das prefeituras de teste usa a secretaria sugerida.
 * Os ids dos campos e das opções são fixos: as respostas apontam para eles.
 */

export interface SeedGroup {
  name: string;
  iconGroup: IconGroup;
}

export interface SeedForm {
  name: string;
  isDefault?: boolean;
  definition: FormDefinition;
}

export interface SeedActivity {
  name: string;
  group: string;
  icon: string;
  zones: Zone[];
  /** Nomes dos problemas, em ordem; os de risco estão em `SEED_RISK_PROBLEMS`. */
  problems: string[];
  allowOther: boolean;
  form: string;
  clusterRadiusM: number;
  mode?: 'request' | 'link_only';
  /** Secretaria do catálogo sugerida (só o script das prefeituras de teste usa). */
  department: string;
}

export const SEED_GROUPS: readonly SeedGroup[] = [
  { name: 'Zeladoria e Infraestrutura Urbana', iconGroup: 'infrastructure' },
  { name: 'Meio Ambiente e Áreas Verdes', iconGroup: 'environment' },
  { name: 'Trânsito e Transporte', iconGroup: 'infrastructure' },
  { name: 'Vigilância Sanitária e Saúde Pública', iconGroup: 'public_services' },
  { name: 'Fiscalização de Posturas e Obras', iconGroup: 'public_services' },
  { name: 'Assistência Social e Segurança', iconGroup: 'public_services' },
  { name: 'Ouvidoria Geral e Serviços Administrativos', iconGroup: 'public_services' },
  { name: 'Manutenção de Estradas Vicinais', iconGroup: 'infrastructure' },
  { name: 'Pontes, Mata-Burros e Drenagem Rural', iconGroup: 'infrastructure' },
  { name: 'Infraestrutura e Serviços Públicos no Campo', iconGroup: 'public_services' },
  { name: 'Apoio ao Produtor e Meio Ambiente Rural', iconGroup: 'environment' },
];

const PHOTOS_REQUIRED = { mode: 'required', min: 1, max: 3 } as const;
const PHOTOS_OPTIONAL = { mode: 'optional', min: 0, max: 3 } as const;
const PHOTOS_HIDDEN = { mode: 'hidden', min: 0, max: 0 } as const;

const RURAL_ROAD_FIELDS: FormDefinition['fields'] = [
  {
    id: '69c0faf4-25bf-4c8c-8f74-5842d6e33c8a',
    type: 'text',
    label: 'Ponto de referência',
    help: 'Nome da fazenda, córrego, comunidade ou km aproximado.',
    required: true,
    maxLength: 200,
  },
  {
    id: '28168a86-c6d6-40e1-a20f-c3fbd24173a4',
    type: 'select',
    label: 'Situação da via',
    required: true,
    options: [
      {
        id: '86780db6-a76e-4bd2-8363-0fa7162723b3',
        label: 'Trânsito totalmente bloqueado (urgente)',
        risk: true,
      },
      {
        id: '59468dbc-ae45-412f-8823-af4a1ab6bd98',
        label: 'Trânsito em meia pista ou risco alto',
        risk: true,
      },
      {
        id: 'f9a99b4e-cf08-4635-b802-a595488f5763',
        label: 'Transitando com dificuldade (manutenção preventiva)',
        risk: false,
      },
    ],
  },
  {
    id: 'e17f4e69-cdd5-4da1-9d3f-0ffa3d942b1b',
    type: 'checkbox',
    label: 'Esta via é rota de ônibus escolar ou de caminhão de leite',
    required: false,
  },
];

export const SEED_FORMS: readonly SeedForm[] = [
  {
    name: 'Padrão',
    isDefault: true,
    definition: {
      photos: PHOTOS_REQUIRED,
      description: { mode: 'optional' },
      location: { mode: 'required' },
      allowAnonymous: false,
      fields: [],
    },
  },
  {
    name: 'Pavimentação',
    definition: {
      photos: PHOTOS_REQUIRED,
      description: { mode: 'optional' },
      location: { mode: 'required' },
      allowAnonymous: false,
      fields: [
        {
          id: '2670d466-dad7-43ee-b599-43c7daf6d3f3',
          type: 'yes_no',
          label: 'O buraco está no meio da pista?',
          required: false,
          riskOnYes: true,
        },
        {
          id: '0fe75a2b-ca59-40c7-9fba-94323d33ddc2',
          type: 'yes_no',
          label: 'O buraco já causou algum acidente?',
          required: false,
          riskOnYes: true,
        },
      ],
    },
  },
  {
    name: 'Iluminação',
    definition: {
      photos: PHOTOS_REQUIRED,
      description: { mode: 'optional' },
      location: { mode: 'required' },
      allowAnonymous: false,
      fields: [
        {
          id: '9be1a7a6-082b-42c9-b382-c0000881f6d1',
          type: 'text',
          label: 'Número da plaqueta do poste',
          help: 'Fica numa plaqueta presa ao poste.',
          required: false,
          maxLength: 30,
        },
        {
          id: '1539a18b-8031-431f-aff6-314619e2240f',
          type: 'select',
          label: 'Tipo de defeito',
          required: true,
          options: [
            {
              id: 'f7ea19bf-a274-40f3-90b0-45882ab6641d',
              label: 'Lâmpada apagada à noite',
              risk: false,
            },
            {
              id: 'b9bbcfae-98fc-4568-96f7-29830d45d84c',
              label: 'Acesa durante o dia',
              risk: false,
            },
            { id: 'cdf0947d-ae38-4abe-af82-ca9dc5a7e64a', label: 'Piscando', risk: false },
            {
              id: '34d99575-44f1-4535-8bcb-4034b3e04d1c',
              label: 'Poste danificado ou caído',
              risk: true,
            },
          ],
        },
      ],
    },
  },
  {
    name: 'Cascalho / Terra',
    definition: {
      photos: PHOTOS_REQUIRED,
      description: { mode: 'optional' },
      location: { mode: 'required' },
      allowAnonymous: false,
      fields: [
        {
          id: 'a188a369-70ba-4a3a-a5e5-a3a472134f62',
          type: 'select',
          label: 'Finalidade',
          required: true,
          options: [
            {
              id: '87d3698b-b3fa-4283-bb90-36b97625161f',
              label: 'Nivelamento de lote',
              risk: false,
            },
            { id: 'd1c54c50-5d24-4fb3-93db-6282509e20c5', label: 'Quintal alagadiço', risk: false },
            { id: 'e874c1de-8921-4862-b0d1-8f72a21f43ce', label: 'Acesso ou garagem', risk: false },
            { id: 'fdea9a63-ccb9-4f9a-ba07-0941068ab9e2', label: 'Obra comunitária', risk: false },
          ],
        },
        {
          id: '7563800d-cb5e-4c85-a29e-80c82d539197',
          type: 'number',
          label: 'Quantidade estimada',
          help: 'Número de viagens de caminhão caçamba.',
          required: true,
          min: 1,
          max: 5,
          unit: 'caçambas',
          integer: true,
        },
        {
          id: '6027d009-ddb4-48e3-9afd-4d8f036c9fb8',
          type: 'checkbox',
          label:
            'Confirmo que a rua e a entrada comportam manobra e basculamento de caminhão caçamba sem fiação baixa',
          required: false,
        },
        {
          id: '57dcd23b-1120-4ca4-bb48-9da55b76b590',
          type: 'checkbox',
          label:
            'Estou ciente de que o pedido passará por vistoria técnica e seguirá o cronograma da prefeitura',
          required: true,
        },
      ],
    },
  },
  {
    name: 'Estradas rurais',
    definition: {
      photos: PHOTOS_OPTIONAL,
      description: { mode: 'optional' },
      location: { mode: 'required' },
      allowAnonymous: false,
      fields: RURAL_ROAD_FIELDS,
    },
  },
  {
    name: 'Pontes',
    definition: {
      photos: PHOTOS_OPTIONAL,
      description: { mode: 'optional' },
      location: { mode: 'required' },
      allowAnonymous: false,
      fields: [
        ...RURAL_ROAD_FIELDS,
        {
          id: 'c70ce7e2-f9e5-4698-8ceb-a0f12709ecd5',
          type: 'select',
          label: 'Tipo de estrutura',
          required: true,
          options: [
            { id: '343c5891-e8a6-403e-8565-b8a256f62af6', label: 'Madeira', risk: false },
            { id: 'c1e013d8-4f86-4961-baa1-05aab6815369', label: 'Concreto', risk: false },
            { id: '4ab5d799-4962-4f83-810f-83121877367e', label: 'Tubo ou manilha', risk: false },
          ],
        },
      ],
    },
  },
  {
    name: 'Patrulha Mecanizada',
    definition: {
      photos: PHOTOS_OPTIONAL,
      description: { mode: 'optional' },
      location: { mode: 'required' },
      allowAnonymous: false,
      fields: [
        {
          id: '5ab53aa1-7763-49c2-9fe5-bf76d60cff35',
          type: 'select',
          label: 'Serviço desejado',
          required: true,
          options: [
            { id: '22f87861-d8cf-475c-a8f2-813850ac7a4b', label: 'Gradagem', risk: false },
            { id: 'ed5aab41-171d-44a8-a191-6826cf31ceb1', label: 'Aração', risk: false },
            { id: 'c8085932-3d44-45c0-82ce-d909755714ac', label: 'Silagem', risk: false },
            {
              id: 'ebc2cc05-f9e6-4de0-9195-535d14355cfa',
              label: 'Terraplanagem ou curva de nível',
              risk: false,
            },
          ],
        },
        {
          id: '94e497f0-f96c-481d-8d63-8e4359a7987a',
          type: 'number',
          label: 'Área aproximada',
          required: true,
          min: 0.1,
          max: 10000,
          unit: 'hectares',
          integer: false,
        },
        {
          id: 'a27c162c-80c3-43d6-8b55-9e275d550fb5',
          type: 'text',
          label: 'Inscrição Estadual ou CAF',
          help: 'Opcional: ajuda a confirmar o enquadramento como pequeno produtor.',
          required: false,
          maxLength: 30,
        },
      ],
    },
  },
  {
    name: 'Denúncia',
    definition: {
      photos: PHOTOS_REQUIRED,
      description: { mode: 'optional' },
      location: { mode: 'required' },
      allowAnonymous: true,
      fields: [],
    },
  },
  {
    name: 'Atendimento',
    definition: {
      photos: PHOTOS_OPTIONAL,
      description: { mode: 'required' },
      location: { mode: 'optional' },
      allowAnonymous: false,
      fields: [],
    },
  },
  {
    name: 'Tributos',
    definition: {
      photos: PHOTOS_HIDDEN,
      description: { mode: 'required' },
      location: { mode: 'optional' },
      allowAnonymous: false,
      fields: [
        {
          id: '625fedd9-1756-4139-b7ac-f5b95cd94575',
          type: 'link',
          label: 'Emitir segunda via de guia',
        },
      ],
    },
  },
];

/** Problemas que indicam risco (RF-03). */
export const SEED_RISK_PROBLEMS: ReadonlySet<string> = new Set([
  'Ponto de alagamento',
  'Poda de árvore (risco de queda ou encostando na fiação)',
  'Árvore caída',
  'Queimada urbana',
  'Semáforo apagado',
  'Barreira ou deslizamento de terra',
  'Queda de ponte',
  'Cabeceira cedendo ou risco estrutural',
  'Queimada irregular em pastagem ou mata',
  'Animal solto em estrada',
]);

const URBAN: Zone[] = ['urban'];
const RURAL: Zone[] = ['rural'];
const BOTH: Zone[] = ['urban', 'rural'];

export const SEED_ACTIVITIES: readonly SeedActivity[] = [
  // Zeladoria e Infraestrutura Urbana
  {
    name: 'Pavimentação e Vias',
    group: 'Zeladoria e Infraestrutura Urbana',
    icon: 'construction',
    zones: URBAN,
    problems: [
      'Tapa-buraco',
      'Afundamento de asfalto',
      'Manutenção de calçada pública',
      'Recapeamento',
    ],
    allowOther: true,
    form: 'Pavimentação',
    clusterRadiusM: 30,
    department: 'Obras',
  },
  {
    name: 'Iluminação Pública',
    group: 'Zeladoria e Infraestrutura Urbana',
    icon: 'lightbulb',
    zones: URBAN,
    problems: [
      'Lâmpada queimada',
      'Poste apagado',
      'Luminária piscando ou quebrada',
      'Novo ponto de luz',
    ],
    allowOther: true,
    form: 'Iluminação',
    clusterRadiusM: 25,
    department: 'Iluminação Pública',
  },
  {
    name: 'Drenagem e Chuvas',
    group: 'Zeladoria e Infraestrutura Urbana',
    icon: 'cloud-rain-wind',
    zones: URBAN,
    problems: [
      'Bueiro ou boca de lobo entupido',
      'Tampa de bueiro quebrada ou ausente',
      'Ponto de alagamento',
    ],
    allowOther: true,
    form: 'Padrão',
    clusterRadiusM: 30,
    department: 'Infraestrutura',
  },
  {
    name: 'Limpeza Urbana',
    group: 'Zeladoria e Infraestrutura Urbana',
    icon: 'trash-2',
    zones: URBAN,
    problems: [
      'Coleta de lixo domiciliar atrasada',
      'Recolhimento de entulho ou volumosos (móveis velhos, galhos)',
      'Varrição de rua',
    ],
    allowOther: true,
    form: 'Padrão',
    clusterRadiusM: 30,
    department: 'Limpeza Urbana',
  },
  {
    name: 'Apoio a Obras / Materiais',
    group: 'Zeladoria e Infraestrutura Urbana',
    icon: 'truck',
    zones: URBAN,
    problems: ['Fornecimento de cascalho ou terra para aterro'],
    allowOther: false,
    form: 'Cascalho / Terra',
    clusterRadiusM: 30,
    department: 'Obras',
  },
  // Meio Ambiente e Áreas Verdes
  {
    name: 'Arborização',
    group: 'Meio Ambiente e Áreas Verdes',
    icon: 'trees',
    zones: URBAN,
    problems: [
      'Poda de árvore (risco de queda ou encostando na fiação)',
      'Árvore caída',
      'Plantio de árvore',
    ],
    allowOther: true,
    form: 'Padrão',
    clusterRadiusM: 30,
    department: 'Meio Ambiente',
  },
  {
    name: 'Manutenção de Espaços',
    group: 'Meio Ambiente e Áreas Verdes',
    icon: 'shrub',
    zones: URBAN,
    problems: [
      'Mato alto em praça',
      'Mato alto em canteiro',
      'Mato alto em terreno baldio público',
    ],
    allowOther: true,
    form: 'Padrão',
    clusterRadiusM: 50,
    department: 'Parques e Jardins',
  },
  {
    name: 'Denúncias Ambientais',
    group: 'Meio Ambiente e Áreas Verdes',
    icon: 'megaphone',
    zones: URBAN,
    problems: [
      'Descarte irregular de lixo ou entulho',
      'Queimada urbana',
      'Poluição sonora (som alto, perturbação)',
      'Maus-tratos a animais',
      'Animal solto ou morto em via pública',
    ],
    allowOther: true,
    form: 'Denúncia',
    clusterRadiusM: 50,
    department: 'Meio Ambiente',
  },
  // Trânsito e Transporte
  {
    name: 'Sinalização',
    group: 'Trânsito e Transporte',
    icon: 'signpost',
    zones: URBAN,
    problems: [
      'Placa de trânsito caída, danificada ou encoberta',
      'Faixa de pedestre ou lombada apagada',
    ],
    allowOther: true,
    form: 'Padrão',
    clusterRadiusM: 50,
    department: 'Mobilidade e Trânsito',
  },
  {
    name: 'Semáforos',
    group: 'Trânsito e Transporte',
    icon: 'traffic-cone',
    zones: URBAN,
    problems: ['Semáforo apagado', 'Semáforo piscando em amarelo ou dessincronizado'],
    allowOther: true,
    form: 'Padrão',
    clusterRadiusM: 30,
    department: 'Mobilidade e Trânsito',
  },
  {
    name: 'Fiscalização de Trânsito',
    group: 'Trânsito e Transporte',
    icon: 'car-front',
    zones: URBAN,
    problems: ['Veículo abandonado na via', 'Estacionamento irregular (garagem ou vaga especial)'],
    allowOther: true,
    form: 'Denúncia',
    clusterRadiusM: 30,
    department: 'Mobilidade e Trânsito',
  },
  {
    name: 'Transporte Coletivo',
    group: 'Trânsito e Transporte',
    icon: 'bus',
    zones: URBAN,
    problems: ['Abrigo ou ponto de ônibus danificado', 'Atraso ou itinerário de linha municipal'],
    allowOther: true,
    form: 'Atendimento',
    clusterRadiusM: 50,
    department: 'Transportes',
  },
  // Vigilância Sanitária e Saúde Pública
  {
    name: 'Combate a Endemias',
    group: 'Vigilância Sanitária e Saúde Pública',
    icon: 'bug',
    zones: URBAN,
    problems: [
      'Foco do mosquito Aedes aegypti (água parada, piscina sem tratamento)',
      'Escorpiões',
      'Ratos',
      'Caramujos',
    ],
    allowOther: true,
    form: 'Denúncia',
    clusterRadiusM: 50,
    department: 'Saúde',
  },
  {
    name: 'Vigilância Sanitária',
    group: 'Vigilância Sanitária e Saúde Pública',
    icon: 'shield-check',
    zones: URBAN,
    problems: ['Falta de higiene em estabelecimento comercial', 'Venda de produto vencido'],
    allowOther: true,
    form: 'Denúncia',
    clusterRadiusM: 30,
    department: 'Vigilância Sanitária',
  },
  {
    name: 'Serviços de Saúde',
    group: 'Vigilância Sanitária e Saúde Pública',
    icon: 'stethoscope',
    zones: URBAN,
    problems: [
      'Manutenção predial em UBS ou UPA',
      'Falta de medicamento na rede municipal',
      'Elogio ao atendimento de saúde',
      'Reclamação do atendimento de saúde',
    ],
    allowOther: true,
    form: 'Atendimento',
    clusterRadiusM: 30,
    department: 'Saúde',
  },
  // Fiscalização de Posturas e Obras
  {
    name: 'Obras Irregulares',
    group: 'Fiscalização de Posturas e Obras',
    icon: 'hard-hat',
    zones: URBAN,
    problems: ['Construção sem alvará', 'Calçada obstruída por obra ou comércio'],
    allowOther: true,
    form: 'Denúncia',
    clusterRadiusM: 30,
    department: 'Urbanismo',
  },
  {
    name: 'Terrenos Particulares',
    group: 'Fiscalização de Posturas e Obras',
    icon: 'fence',
    zones: URBAN,
    problems: ['Lote baldio sujo ou sem muro ou calçada'],
    allowOther: false,
    form: 'Denúncia',
    clusterRadiusM: 30,
    department: 'Urbanismo',
  },
  {
    name: 'Comércio Ambulante',
    group: 'Fiscalização de Posturas e Obras',
    icon: 'shopping-cart',
    zones: URBAN,
    problems: ['Vendedor irregular obstruindo a via'],
    allowOther: false,
    form: 'Denúncia',
    clusterRadiusM: 50,
    department: 'Urbanismo',
  },
  // Assistência Social e Segurança
  {
    name: 'Abordagem Social',
    group: 'Assistência Social e Segurança',
    icon: 'hand-heart',
    zones: URBAN,
    problems: ['Acolhimento de pessoa em situação de rua'],
    allowOther: false,
    form: 'Padrão',
    clusterRadiusM: 100,
    department: 'Assistência Social',
  },
  {
    name: 'Guarda Municipal',
    group: 'Assistência Social e Segurança',
    icon: 'shield',
    zones: URBAN,
    problems: [
      'Vandalismo em patrimônio público (pichação, depredação)',
      'Ronda preventiva em escola ou praça',
    ],
    allowOther: true,
    form: 'Denúncia',
    clusterRadiusM: 50,
    department: 'Segurança Pública',
  },
  // Ouvidoria Geral e Serviços Administrativos (zonas urbana e rural)
  {
    name: 'Acesso à Informação (LAI)',
    group: 'Ouvidoria Geral e Serviços Administrativos',
    icon: 'file-search',
    zones: BOTH,
    problems: ['Pedido de dados públicos'],
    allowOther: false,
    form: 'Atendimento',
    clusterRadiusM: 0,
    department: 'Ouvidoria',
  },
  {
    name: 'Elogios e Sugestões',
    group: 'Ouvidoria Geral e Serviços Administrativos',
    icon: 'message-square-heart',
    zones: BOTH,
    problems: ['Sugestão de melhoria', 'Elogio a servidor'],
    allowOther: true,
    form: 'Atendimento',
    clusterRadiusM: 0,
    department: 'Ouvidoria',
  },
  {
    name: 'Tributos',
    group: 'Ouvidoria Geral e Serviços Administrativos',
    icon: 'receipt',
    zones: BOTH,
    problems: ['Dúvida ou revisão de IPTU', 'Segunda via de guia'],
    allowOther: false,
    form: 'Tributos',
    clusterRadiusM: 0,
    department: 'Finanças',
  },
  // Manutenção de Estradas Vicinais
  {
    name: 'Patrolamento e Nivelamento',
    group: 'Manutenção de Estradas Vicinais',
    icon: 'tractor',
    zones: RURAL,
    problems: ['Costela de vaca', 'Erosão na estrada', 'Buracos na estrada'],
    allowOther: true,
    form: 'Estradas rurais',
    clusterRadiusM: 500,
    department: 'Transportes',
  },
  {
    name: 'Cascalhamento',
    group: 'Manutenção de Estradas Vicinais',
    icon: 'shovel',
    zones: RURAL,
    problems: ['Atoleiro ou lamaçal em ponto crítico'],
    allowOther: false,
    form: 'Estradas rurais',
    clusterRadiusM: 500,
    department: 'Transportes',
  },
  {
    name: 'Desobstrução de Vias',
    group: 'Manutenção de Estradas Vicinais',
    icon: 'axe',
    zones: RURAL,
    problems: ['Árvore caída', 'Barreira ou deslizamento de terra'],
    allowOther: true,
    form: 'Estradas rurais',
    clusterRadiusM: 500,
    department: 'Transportes',
  },
  {
    name: 'Roçagem de Margens',
    group: 'Manutenção de Estradas Vicinais',
    icon: 'scissors',
    zones: RURAL,
    problems: ['Mato alto nas laterais prejudicando a visibilidade'],
    allowOther: false,
    form: 'Estradas rurais',
    clusterRadiusM: 500,
    department: 'Transportes',
  },
  // Pontes, Mata-Burros e Drenagem Rural
  {
    name: 'Pontes e Pontilhões',
    group: 'Pontes, Mata-Burros e Drenagem Rural',
    icon: 'bridge',
    zones: RURAL,
    problems: [
      'Queda de ponte',
      'Madeira podre ou solta no tablado',
      'Cabeceira cedendo ou risco estrutural',
    ],
    allowOther: true,
    form: 'Pontes',
    clusterRadiusM: 300,
    department: 'Infraestrutura',
  },
  {
    name: 'Mata-Burros',
    group: 'Pontes, Mata-Burros e Drenagem Rural',
    icon: 'grip-horizontal',
    zones: RURAL,
    problems: [
      'Manutenção de mata-burro',
      'Trilho de mata-burro quebrado',
      'Limpeza por baixo do mata-burro',
      'Instalação de novo mata-burro',
    ],
    allowOther: true,
    form: 'Estradas rurais',
    clusterRadiusM: 300,
    department: 'Infraestrutura',
  },
  {
    name: 'Bueiros e Manilhas',
    group: 'Pontes, Mata-Burros e Drenagem Rural',
    icon: 'cylinder',
    zones: RURAL,
    problems: [
      'Bueiro ou boca de lobo entupido',
      'Manilha quebrada',
      'Instalação de tubulação para escoamento',
    ],
    allowOther: true,
    form: 'Estradas rurais',
    clusterRadiusM: 300,
    department: 'Infraestrutura',
  },
  {
    name: 'Curvas de Nível / Bacias de Contenção',
    group: 'Pontes, Mata-Burros e Drenagem Rural',
    icon: 'mountain',
    zones: RURAL,
    problems: ['Manutenção de caixa seca (bolsão)'],
    allowOther: false,
    form: 'Estradas rurais',
    clusterRadiusM: 300,
    department: 'Infraestrutura',
  },
  // Infraestrutura e Serviços Públicos no Campo
  {
    name: 'Transporte Escolar Rural',
    group: 'Infraestrutura e Serviços Públicos no Campo',
    icon: 'school',
    zones: RURAL,
    problems: [
      'Atraso do ônibus escolar',
      'Falta de ônibus escolar',
      'Ônibus escolar em estado precário',
      'Inclusão de rota ou ponto',
    ],
    allowOther: true,
    form: 'Atendimento',
    clusterRadiusM: 0,
    department: 'Educação',
  },
  {
    name: 'Iluminação em Comunidades/Distritos',
    group: 'Infraestrutura e Serviços Públicos no Campo',
    icon: 'lamp',
    zones: RURAL,
    problems: ['Lâmpada queimada', 'Lâmpada queimada na entrada de propriedade'],
    allowOther: true,
    form: 'Iluminação',
    clusterRadiusM: 100,
    department: 'Iluminação Pública',
  },
  {
    name: 'Abastecimento de Água (Poços/Cisternas)',
    group: 'Infraestrutura e Serviços Públicos no Campo',
    icon: 'droplet',
    zones: RURAL,
    problems: ['Bomba de poço comunitário com defeito', 'Pedido de caminhão-pipa'],
    allowOther: true,
    form: 'Padrão',
    clusterRadiusM: 300,
    department: 'Saneamento',
  },
  {
    name: 'Saúde Rural',
    group: 'Infraestrutura e Serviços Públicos no Campo',
    icon: 'hospital',
    zones: RURAL,
    problems: ['Atendimento itinerante', 'Manutenção de posto de saúde distrital'],
    allowOther: true,
    form: 'Atendimento',
    clusterRadiusM: 0,
    department: 'Saúde',
  },
  // Apoio ao Produtor e Meio Ambiente Rural
  {
    name: 'Fomento Agropecuário (Patrulha Mecanizada)',
    group: 'Apoio ao Produtor e Meio Ambiente Rural',
    icon: 'wheat',
    zones: RURAL,
    problems: ['Agendamento de horas-máquina'],
    allowOther: false,
    form: 'Patrulha Mecanizada',
    clusterRadiusM: 0,
    department: 'Agricultura e Abastecimento',
  },
  {
    name: 'Denúncias Ambientais Rurais',
    group: 'Apoio ao Produtor e Meio Ambiente Rural',
    icon: 'flame',
    zones: RURAL,
    problems: [
      'Queimada irregular em pastagem ou mata',
      'Desmatamento ilegal',
      'Assoreamento ou contaminação de córrego ou nascente',
    ],
    allowOther: true,
    form: 'Denúncia',
    clusterRadiusM: 500,
    department: 'Meio Ambiente',
  },
  {
    name: 'Sanidade Animal',
    group: 'Apoio ao Produtor e Meio Ambiente Rural',
    icon: 'paw-print',
    zones: RURAL,
    problems: ['Animal solto em estrada', 'Suspeita de doença de notificação obrigatória'],
    allowOther: true,
    form: 'Padrão',
    clusterRadiusM: 300,
    department: 'Agricultura e Abastecimento',
  },
  {
    name: 'Coleta de Lixo Rural / Embalagens',
    group: 'Apoio ao Produtor e Meio Ambiente Rural',
    icon: 'recycle',
    zones: RURAL,
    problems: ['Ponto de coleta em comunidade afastada'],
    allowOther: false,
    form: 'Padrão',
    clusterRadiusM: 300,
    department: 'Limpeza Urbana',
  },
];

/**
 * Destino das categorias antigas (Anexo C), pela chave do nome (`catalogNameKey`). `problem` nulo
 * é "Outro", com a descrição original mantida. Nome fora da lista vai para Elogios e Sugestões ›
 * Outro (`LEGACY_FALLBACK`).
 */
export const LEGACY_CATEGORY_MAP: Readonly<
  Record<string, { activity: string; problem: string | null }>
> = {
  'buraco na via': { activity: 'Pavimentação e Vias', problem: 'Tapa-buraco' },
  calcada: { activity: 'Pavimentação e Vias', problem: 'Manutenção de calçada pública' },
  iluminacao: { activity: 'Iluminação Pública', problem: 'Lâmpada queimada' },
  esgoto: { activity: 'Drenagem e Chuvas', problem: null },
  'lixo e entulho': {
    activity: 'Limpeza Urbana',
    problem: 'Recolhimento de entulho ou volumosos (móveis velhos, galhos)',
  },
  'poda de arvore': {
    activity: 'Arborização',
    problem: 'Poda de árvore (risco de queda ou encostando na fiação)',
  },
  sinalizacao: {
    activity: 'Sinalização',
    problem: 'Placa de trânsito caída, danificada ou encoberta',
  },
  animal: { activity: 'Denúncias Ambientais', problem: 'Animal solto ou morto em via pública' },
  outro: { activity: 'Elogios e Sugestões', problem: null },
};
export const LEGACY_FALLBACK = { activity: 'Elogios e Sugestões', problem: null } as const;

/** Nomes dos problemas do catálogo inicial, sem repetição, na ordem em que aparecem. */
export function seedProblemNames(): string[] {
  return [...new Set(SEED_ACTIVITIES.flatMap((activity) => activity.problems))];
}
