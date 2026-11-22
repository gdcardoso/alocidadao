import {
  CircleAlert,
  CircleCheck,
  CircleX,
  HardHat,
  Hourglass,
  type LucideIcon,
} from 'lucide-react-native';
import { Text, View } from 'react-native';
import { fonts, radius, makeStyles, useColors, type ColorToken } from './theme';

/** Tom do aviso conforme o status da solicitação. */
export type StatusNoticeTone = 'open' | 'progress' | 'awaiting' | 'rejected' | 'done';

const TONES: Record<
  StatusNoticeTone,
  { icon: LucideIcon; bg: ColorToken; border: ColorToken; fg: ColorToken }
> = {
  open: {
    icon: Hourglass,
    bg: 'openNotice',
    border: 'borderInput',
    fg: 'textSecondary',
  },
  progress: { icon: HardHat, bg: 'primarySoft', border: 'primary', fg: 'primary' },
  awaiting: {
    icon: CircleAlert,
    bg: 'warningSoft',
    border: 'warning',
    fg: 'warning',
  },
  rejected: { icon: CircleX, bg: 'dangerSoft', border: 'danger', fg: 'danger' },
  // O Pencil não desenhou a concluída: segue o selo "Concluída" da lista.
  done: { icon: CircleCheck, bg: 'successSoft', border: 'success', fg: 'success' },
};

export interface StatusNoticeProps {
  tone: StatusNoticeTone;
  title: string;
  text: string;
  /** Troca o ícone do tom (ex.: cancelada usa o tom da aberta com outro ícone). */
  icon?: LucideIcon;
}

/** Aviso de status no topo do detalhe: raio 20, padding 16, ícone 22, título 16/600, texto 15. */
export function StatusNotice({ tone, title, text, icon }: StatusNoticeProps) {
  const styles = useStyles();
  const colors = useColors();
  const bg = colors[TONES[tone].bg];
  const border = colors[TONES[tone].border];
  const fg = colors[TONES[tone].fg];
  const Icon = icon ?? TONES[tone].icon;
  return (
    <View style={[styles.notice, { backgroundColor: bg, borderColor: border }]} accessible>
      <Icon size={22} color={fg} />
      <View style={styles.texts}>
        <Text style={styles.title}>{title}</Text>
        <Text style={styles.text}>{text}</Text>
      </View>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  notice: {
    flexDirection: 'row',
    gap: 12,
    borderRadius: radius.card,
    borderWidth: 1,
    padding: 16,
  },
  texts: { flex: 1, gap: 4 },
  title: { fontFamily: fonts.bodySemibold, fontSize: 16, color: colors.textPrimary },
  text: { fontFamily: fonts.body, fontSize: 15, color: colors.textPrimary },
}));
