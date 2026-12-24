import {
  TRANSITION_COMMENT_MAX,
  TRANSITION_REASON_MAX,
  TRANSITION_REASON_MIN,
  type AvailableWorkflowTransition,
  type WorkflowTransitionBody,
} from '@alocidadao/shared';

/**
 * Os campos de texto de uma transição do fluxo, iguais no diálogo da gaveta e no cartão dos
 * Impedimentos: rótulo, ajuda, mínimo, o que falta e o que vai para a API. O motor grava o
 * motivo no lugar do comentário (com motivo, ele é o único texto) e, na etapa do cidadão,
 * publica a mensagem.
 */
export type TransitionTextKey = 'reason' | 'citizen' | 'comment';
export type TransitionTexts = Record<TransitionTextKey, string>;
export const EMPTY_TRANSITION_TEXTS: TransitionTexts = { reason: '', citizen: '', comment: '' };

interface TextSpec {
  key: TransitionTextKey;
  label: string;
  hint: string;
  help: string;
  max: number;
}

function toCitizen(t: AvailableWorkflowTransition): boolean {
  return t.toStepType === 'citizen';
}

/**
 * O texto escrito chega a quem relatou (motivo ou observação visível, ou a mensagem). Com os
 * textos, um campo opcional só conta quando preenchido: o efeito não promete "recebe o texto"
 * para uma observação em branco.
 */
export function transitionCitizensRead(
  t: AvailableWorkflowTransition,
  texts?: TransitionTexts,
): boolean {
  if (!t.visibleToCitizen && !toCitizen(t)) return false;
  if (!texts || t.requirements.reason || t.requirements.comment) return true;
  return (toCitizen(t) ? texts.citizen : texts.comment).trim() !== '';
}

export function transitionTextSpecs(t: AvailableWorkflowTransition): TextSpec[] {
  const req = t.requirements;
  const specs: TextSpec[] = [];
  if (req.reason) {
    specs.push({
      key: 'reason',
      label: t.visibleToCitizen ? 'Motivo para quem relatou' : 'Motivo',
      hint: 'obrigatório',
      help: t.visibleToCitizen
        ? 'Quem relatou recebe este texto.'
        : 'Fica no histórico, só para a prefeitura.',
      max: TRANSITION_REASON_MAX,
    });
  }
  if (toCitizen(t)) {
    specs.push({
      key: 'citizen',
      label: 'Mensagem para quem relatou',
      hint: req.comment ? 'obrigatório' : 'opcional',
      help: 'Quem relatou recebe este texto com a conclusão do atendimento.',
      max: TRANSITION_COMMENT_MAX,
    });
  } else if (!req.reason) {
    specs.push({
      key: 'comment',
      label: t.visibleToCitizen ? 'Observação para quem relatou' : 'Comentário interno',
      hint: req.comment ? 'obrigatório' : 'opcional',
      help: t.visibleToCitizen
        ? 'Quem relatou recebe este texto.'
        : 'Fica no histórico, para quem cuida da próxima etapa.',
      max: TRANSITION_COMMENT_MAX,
    });
  }
  return specs;
}

/** O que falta nos textos, na ordem dos campos, e o campo que resolve; `null` quando completo. */
export function transitionTextMissing(
  t: AvailableWorkflowTransition,
  texts: TransitionTexts,
): { key: TransitionTextKey; text: string } | null {
  const req = t.requirements;
  const reason = texts.reason.trim();
  if (req.reason && reason.length < TRANSITION_REASON_MIN) {
    return {
      key: 'reason',
      text:
        reason === ''
          ? 'Escreva o motivo.'
          : `Escreva pelo menos ${TRANSITION_REASON_MIN} caracteres no motivo.`,
    };
  }
  if (req.comment && toCitizen(t) && !texts.citizen.trim()) {
    return { key: 'citizen', text: 'Escreva a mensagem para quem relatou.' };
  }
  if (req.comment && !toCitizen(t) && !req.reason && !texts.comment.trim()) {
    return { key: 'comment', text: 'Escreva o comentário.' };
  }
  return null;
}

/** A parte de texto do corpo da transição. */
export function transitionTextBody(
  t: AvailableWorkflowTransition,
  texts: TransitionTexts,
): Pick<WorkflowTransitionBody, 'comment' | 'publicNote' | 'reason'> {
  const req = t.requirements;
  const reason = texts.reason.trim();
  const text = toCitizen(t) ? texts.citizen.trim() : texts.comment.trim();
  const showComment = !req.reason && !toCitizen(t);
  return {
    ...(text && (showComment || (toCitizen(t) && req.comment)) ? { comment: text } : {}),
    ...(toCitizen(t) && text ? { publicNote: text } : {}),
    ...(reason ? { reason } : {}),
  };
}
