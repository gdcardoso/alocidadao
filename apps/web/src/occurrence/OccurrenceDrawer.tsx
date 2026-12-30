import type { OccurrenceDetail } from '@alocidadao/shared';
import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { AssignDialog } from './AssignDialog';
import styles from './OccurrenceDrawer.module.css';
import { useOpenOccurrencePage } from './occurrence-page';
import { PointPanel } from './PointPanel';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface OccurrenceDrawerProps {
  tenantId: string;
  /** Do tablet para cima, ao lado da lista em vez de por cima (Em atendimento, Todos os relatos). */
  beside?: boolean;
  /** Triagem (#13): "Selecionar próximos" no painel soma os relatos à seleção da lista. */
  /** Soma à seleção e devolve quantas entraram de fato (o anúncio fica com quem buscou). */
  onSelectNearby?: (occurrenceIds: string[]) => number;
}

/**
 * Gaveta com o painel do ponto, guardada na URL em `?ocorrencia=`. Fica por cima da área da
 * página (o pai é `position: relative`) ou, com `beside`, ao lado da lista. Os outros parâmetros
 * da URL não mudam.
 */
export function OccurrenceDrawer({
  tenantId,
  beside = false,
  onSelectNearby,
}: OccurrenceDrawerProps) {
  const [params, setParams] = useSearchParams();
  const raw = params.get('ocorrencia');
  const occurrenceId = raw && UUID.test(raw) ? raw : null;
  // Ocorrência da W2 (Atribuir a uma equipe), aberta a partir do painel do ponto.
  const [assignTarget, setAssignTarget] = useState<OccurrenceDetail | null>(null);
  const openPage = useOpenOccurrencePage();

  function setOccurrence(next: string | null) {
    setParams(
      (previous) => {
        const search = new URLSearchParams(previous);
        if (next) search.set('ocorrencia', next);
        else search.delete('ocorrencia');
        return search;
      },
      { replace: true },
    );
  }

  // Ao abrir, o foco vai para a gaveta (que vem depois da lista no DOM); ao fechar, volta para
  // quem abriu, se ainda está na página.
  const drawerRef = useRef<HTMLDivElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const wasOpen = useRef(false);
  useEffect(() => {
    // A linha selecionada, se ela mesma recebe foco (as tabelas com clique na linha); senão o
    // botão dela. Sem isso, Esc em Em atendimento jogava o foco no body (A294).
    const selectedRow = () => {
      const row = document.querySelector<HTMLElement>('tr[data-selected="true"]');
      if (!row) return null;
      return row.tabIndex >= 0 ? row : row.querySelector<HTMLElement>('button');
    };
    const isOpen = occurrenceId !== null;
    if (isOpen && !wasOpen.current) {
      const active = document.activeElement;
      // Aberta pelo atalho J/K (foco no body), quem "abriu" é o botão da linha selecionada:
      // ao fechar com Esc, o foco volta para a linha e o teclado não perde a posição.
      const rowButton = selectedRow();
      openerRef.current =
        active instanceof HTMLElement && active !== document.body ? active : rowButton;
      drawerRef.current?.focus({ preventScroll: true });
    } else if (isOpen && wasOpen.current) {
      // J/K trocou de linha com a gaveta aberta: ao fechar, o foco volta para a linha atual.
      const rowButton = selectedRow();
      if (rowButton && (!openerRef.current || openerRef.current.closest('tr'))) {
        openerRef.current = rowButton;
      }
    } else if (!isOpen && wasOpen.current) {
      const opener = openerRef.current;
      openerRef.current = null;
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    }
    wasOpen.current = isOpen;
  }, [occurrenceId]);

  // Esc fecha a gaveta, a menos que haja um diálogo aberto (ele fecha primeiro).
  useEffect(() => {
    if (!occurrenceId) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape' || document.querySelector('[role="dialog"]')) return;
      setOccurrence(null);
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  });

  return (
    <>
      {occurrenceId ? (
        <div
          ref={drawerRef}
          data-occurrence-drawer=""
          className={beside ? `${styles.drawer} ${styles.beside}` : styles.drawer}
          tabIndex={-1}
        >
          <PointPanel
            key={`${tenantId}:${occurrenceId}`}
            occurrenceId={occurrenceId}
            onClose={() => setOccurrence(null)}
            onAssign={setAssignTarget}
            onSelectNearby={onSelectNearby}
            onExpand={(protocol) => openPage(occurrenceId, protocol)}
            onChanged={(result) => {
              // A junção pode manter a outra (a que tem atividade): a gaveta segue a que ficou.
              if (result.kind === 'merge' && result.survivorId !== occurrenceId) {
                setOccurrence(result.survivorId);
              }
            }}
          />
        </div>
      ) : null}
      {assignTarget ? (
        <AssignDialog
          occurrence={assignTarget}
          onClose={() => setAssignTarget(null)}
          onAssigned={() => setAssignTarget(null)}
        />
      ) : null}
    </>
  );
}
