import {
  CATEGORY_QUESTIONS_MAX,
  CATEGORY_QUESTION_TEXT_MAX,
  type CategoryQuestion,
  type CategoryRow,
} from '@alocidadao/shared';
import { useMutation } from '@tanstack/react-query';
import { ChevronDown, ChevronUp, Plus, Trash2 } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { api } from '../../../api';
import { useSession } from '../../../session/SessionProvider';
import { generalErrorMessage } from '../../../teams/team-errors';
import { Button } from '../../../ui/Button';
import { Dialog, DialogCancelButton } from '../../../ui/Dialog';
import fields from '../../../ui/Field.module.css';
import { questionErrors } from './category-question-errors';
import styles from './CategoryQuestionsDialog.module.css';

export interface CategoryQuestionsDialogProps {
  tenantId: string;
  category: CategoryRow;
  onSaved: (updated: CategoryRow) => void;
  onClose: () => void;
}

/** Para onde o foco vai depois de mudar a lista (o React só tem o elemento depois da pintura). */
type FocusTarget = { uid: string; part: 'text' | 'up' | 'down' } | 'add' | null;

/**
 * Perguntas de sim/não que o cidadão responde ao abrir uma solicitação na categoria (#11).
 * Só a equipe Alô Cidadão (Admin) edita; a lista inteira é salva de uma vez.
 */
export function CategoryQuestionsDialog({
  tenantId,
  category,
  onSaved,
  onClose,
}: CategoryQuestionsDialogProps) {
  const { session } = useSession();
  const id = useId();
  const [questions, setQuestions] = useState<CategoryQuestion[]>(category.questions);
  const [showErrors, setShowErrors] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  // Pedido de foco para depois da próxima pintura (a pergunta nova ou movida ainda não existe).
  const pendingFocus = useRef<FocusTarget>(null);
  const listRef = useRef<HTMLOListElement>(null);
  const addRef = useRef<HTMLButtonElement>(null);

  function focusTarget(target: Exclude<FocusTarget, null>) {
    if (target === 'add') addRef.current?.focus();
    else
      listRef.current
        ?.querySelector<HTMLElement>(`[data-uid="${target.uid}"][data-part="${target.part}"]`)
        ?.focus();
  }

  useEffect(() => {
    const target = pendingFocus.current;
    if (!target) return;
    pendingFocus.current = null;
    focusTarget(target);
  });

  const errors = questionErrors(questions);
  const dirty = JSON.stringify(questions) !== JSON.stringify(category.questions);
  const full = questions.length >= CATEGORY_QUESTIONS_MAX;

  const save = useMutation({
    mutationFn: () =>
      session.withAuth(() =>
        api.backofficeSetCategoryQuestions(tenantId, category.id, {
          questions: questions.map((q) => ({ ...q, text: q.text.trim() })),
        }),
      ),
    onSuccess: onSaved,
    onError: (error) => setServerError(generalErrorMessage(error)),
  });

  function update(uid: string, patch: Partial<CategoryQuestion>) {
    setQuestions((current) => current.map((q) => (q.id === uid ? { ...q, ...patch } : q)));
  }

  function add() {
    const question = { id: crypto.randomUUID(), text: '', risk: false };
    setQuestions((current) => [...current, question]);
    pendingFocus.current = { uid: question.id, part: 'text' };
  }

  function move(index: number, delta: -1 | 1) {
    const target = index + delta;
    const moved = questions[index]!;
    const next = [...questions];
    next.splice(index, 1);
    next.splice(target, 0, moved);
    setQuestions(next);
    // O foco segue a pergunta; no topo ou no fim, vai para o botão que ainda funciona.
    const atEdge = delta === -1 ? target === 0 : target === next.length - 1;
    const sameWay = delta === -1 ? 'up' : 'down';
    const otherWay = delta === -1 ? 'down' : 'up';
    const part = atEdge ? otherWay : sameWay;
    pendingFocus.current = { uid: moved.id, part: next.length === 1 ? 'text' : part };
  }

  function remove(index: number) {
    const next = questions.filter((_, i) => i !== index);
    setQuestions(next);
    const neighbor = next[index] ?? next[index - 1];
    pendingFocus.current = neighbor ? { uid: neighbor.id, part: 'text' } : 'add';
  }

  function submit() {
    setServerError(null);
    if (errors.size > 0) {
      setShowErrors(true);
      const first = questions.find((q) => errors.has(q.id));
      // O campo já está na tela: o foco vai direto, sem esperar a pintura.
      if (first) focusTarget({ uid: first.id, part: 'text' });
      return;
    }
    save.mutate();
  }

  return (
    <Dialog
      title={`Perguntas na abertura · ${category.name}`}
      subtitle={`O cidadão responde Sim ou Não a cada pergunta ao abrir uma solicitação. Até ${CATEGORY_QUESTIONS_MAX} perguntas.`}
      onClose={onClose}
      dirty={dirty}
      footer={
        <>
          {serverError ? (
            <p className={`${fields.error} ${fields.footerError}`} role="alert">
              {serverError}
            </p>
          ) : null}
          <DialogCancelButton disabled={save.isPending} />
          <Button size="sm" disabled={save.isPending || !dirty} onClick={submit}>
            Salvar perguntas
          </Button>
        </>
      }
    >
      <div className={styles.body}>
        {questions.length === 0 ? (
          <p className={fields.help}>Sem perguntas: a abertura segue só com foto e descrição.</p>
        ) : (
          <>
            <ol ref={listRef} className={styles.list}>
              {questions.map((question, index) => {
                const number = index + 1;
                const error = showErrors ? errors.get(question.id) : undefined;
                const errorId = `${id}-${question.id}-error`;
                return (
                  <li key={question.id} className={styles.item}>
                    <div className={fields.field}>
                      <label htmlFor={`${id}-${question.id}`} className={fields.label}>
                        Pergunta {number}
                      </label>
                      <input
                        id={`${id}-${question.id}`}
                        data-uid={question.id}
                        data-part="text"
                        className={fields.input}
                        value={question.text}
                        maxLength={CATEGORY_QUESTION_TEXT_MAX}
                        placeholder="Ex.: O buraco está no meio da pista?"
                        aria-invalid={error ? true : undefined}
                        aria-describedby={error ? errorId : undefined}
                        onChange={(event) => update(question.id, { text: event.target.value })}
                      />
                      {error ? (
                        <p id={errorId} className={fields.error}>
                          {error}
                        </p>
                      ) : null}
                    </div>
                    <div className={styles.row}>
                      <label className={styles.risk}>
                        <input
                          type="checkbox"
                          aria-label={`Indica risco quando a resposta é Sim, pergunta ${number}`}
                          checked={question.risk}
                          onChange={(event) => update(question.id, { risk: event.target.checked })}
                        />
                        <span>Indica risco quando a resposta é Sim</span>
                      </label>
                      <div className={styles.actions}>
                        <button
                          type="button"
                          className={styles.iconButton}
                          data-uid={question.id}
                          data-part="up"
                          aria-label={`Subir pergunta ${number}`}
                          disabled={index === 0}
                          onClick={() => move(index, -1)}
                        >
                          <ChevronUp size={18} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          className={styles.iconButton}
                          data-uid={question.id}
                          data-part="down"
                          aria-label={`Descer pergunta ${number}`}
                          disabled={index === questions.length - 1}
                          onClick={() => move(index, 1)}
                        >
                          <ChevronDown size={18} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          className={`${styles.iconButton} ${styles.danger}`}
                          aria-label={`Remover pergunta ${number}`}
                          onClick={() => remove(index)}
                        >
                          <Trash2 size={18} aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ol>
            {/* Mesmo id com outro sentido ligaria respostas dadas offline à pergunta nova (#11). */}
            <p className={fields.help}>
              Corrigir o texto mantém a pergunta. Para perguntar outra coisa, remova e crie uma
              nova: assim, quem respondeu a antiga no app, ainda sem enviar, responde de novo.
            </p>
          </>
        )}
        <div className={styles.add}>
          <Button
            ref={addRef}
            variant="secondary"
            size="sm"
            icon={<Plus size={16} aria-hidden="true" />}
            disabled={full}
            aria-describedby={full ? `${id}-limit` : undefined}
            onClick={add}
          >
            Adicionar pergunta
          </Button>
          {full ? (
            <span id={`${id}-limit`} className={fields.hint}>
              Limite de {CATEGORY_QUESTIONS_MAX} perguntas.
            </span>
          ) : null}
        </div>
      </div>
    </Dialog>
  );
}
