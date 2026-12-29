// Dados puros (sem react-native), para os testes em Node.

/**
 * Tokens visuais do app, em papéis com valor claro e escuro. O claro vem do Pencil
 * (docs/superpowers/specs/2026-10-23-telas-cidadao-pencil.md, seção 3); o escuro, da etapa 1
 * do adaptive (docs/superpowers/specs/2026-11-22-app-adaptive-etapa-1.md), com o contraste
 * medido (WCAG AA).
 *
 * `primary`, `success`, `warning` e `danger` são cores de texto, ícone e contorno: no escuro
 * clareiam. Os `*Fill` são preenchimentos com texto ou ícone branco por cima (botões, círculos
 * de categoria, marcadores) e ficam iguais nos dois temas, porque é ali que a marca aparece.
 */
const light = {
  // Os 22 tokens do arquivo.
  bg: '#F5F7FA',
  surface: '#FFFFFF',
  textPrimary: '#0F172A',
  textSecondary: '#475569',
  // Os mesmos do painel e do design system (audit A11): `#64748B` dava 4,4:1 sobre `bg`.
  textPlaceholder: '#5B6B82',
  border: '#E2E8F0',
  borderInput: '#7C8798',
  primary: '#0057B8',
  primaryStrong: '#003F87',
  primarySoft: '#E6EFFA',
  onPrimary: '#FFFFFF',
  success: '#007A4A',
  successSoft: '#E6F5EE',
  // `#B45309` passava por 0,01 sobre `warning-soft` (4,51:1); este dá 5,4:1.
  warning: '#A14A08',
  warningSoft: '#FEF3C7',
  danger: '#B91C1C',
  dangerSoft: '#FEE2E2',
  brandGreen: '#009E60',
  brandYellow: '#F2C300',
  onBrandGreen: '#FFFFFF',
  onBrandYellow: '#0F172A',
  brandGreenOnBlue: '#3DDC97',
  // Preenchimentos com branco por cima: iguais nos dois temas.
  primaryFill: '#0057B8',
  successFill: '#007A4A',
  warningFill: '#B45309',
  warningFillPressed: '#78350F',
  dangerFill: '#B91C1C',
  // Valores literais usados nas telas.
  openNotice: '#F1F5F9',
  scrim: '#0F172A8C',
  photoOverlay: '#0F172AB3',
  photoGradientEnd: '#0F172AD9',
  glass: '#FFFFFFF2',
  galleryText: '#CBD5E1',
  sheetHandle: '#CBD5E1',
  // Galeria (7): fundo, bordas das fotos vizinhas, botão Fechar e indicadores.
  galleryBg: '#000000',
  galleryEdge: '#334155',
  galleryButton: '#FFFFFF26',
  galleryDot: '#FFFFFF66',
  // Fundos da pilha de fotos.
  photoStackBack: '#94A3B8',
  photoStackMiddle: '#64748B',
  /** Espaço da foto enquanto carrega ou quando não carregou. */
  photoEmpty: '#CBD5E1',
  // Agente (A1/A5): texto âmbar escuro sobre `warning-soft`.
  warningStrong: '#78350F',
};

export type ColorToken = keyof typeof light;
export type ThemeColors = Record<ColorToken, string>;

const dark: ThemeColors = {
  bg: '#0B1120',
  surface: '#162032',
  textPrimary: '#F1F5F9', // 14,9:1 sobre surface
  textSecondary: '#B6C2D2', // 9,0:1
  textPlaceholder: '#8A99AD', // 5,6:1
  border: '#26334A',
  borderInput: '#6B7A90', // 3,7:1 (contorno de campo)
  primary: '#6AA6F0', // 6,5:1
  primaryStrong: '#003F87',
  primarySoft: '#173458', // `primary` sobre ele: 5,0:1
  onPrimary: '#FFFFFF',
  success: '#4CC38A', // 7,4:1
  successSoft: '#12352A',
  warning: '#F0A040', // 7,6:1
  warningSoft: '#3A2A10',
  danger: '#F87171', // 5,9:1
  dangerSoft: '#3B1719',
  brandGreen: '#009E60',
  brandYellow: '#F2C300',
  onBrandGreen: '#FFFFFF',
  onBrandYellow: '#0F172A',
  brandGreenOnBlue: '#3DDC97',
  primaryFill: '#0057B8',
  successFill: '#007A4A',
  warningFill: '#B45309',
  warningFillPressed: '#78350F',
  dangerFill: '#B91C1C',
  openNotice: '#1E293B',
  scrim: '#000000A6',
  photoOverlay: '#0F172AB3',
  photoGradientEnd: '#0F172AD9',
  glass: '#162032F2',
  galleryText: '#CBD5E1',
  sheetHandle: '#475569',
  galleryBg: '#000000',
  galleryEdge: '#334155',
  galleryButton: '#FFFFFF26',
  galleryDot: '#FFFFFF66',
  photoStackBack: '#334155',
  photoStackMiddle: '#475569',
  photoEmpty: '#1E293B',
  warningStrong: '#FCD9A0', // 10,3:1 sobre warningSoft
};

export type ColorScheme = 'light' | 'dark';

export const palettes: Record<ColorScheme, ThemeColors> = { light, dark };
