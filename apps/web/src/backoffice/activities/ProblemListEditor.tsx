import {
  ACTIVITY_PROBLEMS_MAX,
  catalogNameKey,
  PROBLEM_NAME_MAX,
  type Problem,
} from '@alocidadao/shared';
import { Plus } from 'lucide-react';
import { useDeferredValue, useId, useState } from 'react';
import fields from '../../ui/Field.module.css';
import { RiskBadge } from '../../ui/RiskBadge';
import { moveItem, problemRowKey, rowNameTaken, type ProblemRow } from './catalog-rules';
import styles from './EditorPage.module.css';
import { ReorderButtons } from './ReorderButtons';

export interface ProblemListEditorProps {
  rows: readonly ProblemRow[];
  onChange: (rows: ProblemRow[]) => void;
  /** O catálogo inteiro (ativos), para a busca de "Adicionar problema". */
  catalog: readonly Problem[];
  disabled?: boolean;
}

let newKey = 0;

/**
 * Problemas da atividade (RF-10): a lista na ordem do select, com o risco em texto em cada linha,
 * e "Adicionar problema", que busca no catálogo ou cria um novo com o nome digitado.
 */
export function ProblemListEditor({ rows, onChange, catalog, disabled }: ProblemListEditorProps) {
  const id = useId();
  const [search, setSearch] = useState('');
  const [newRisk, setNewRisk] = useState(false);
  const key = catalogNameKey(useDeferredValue(search));
  const inList = new Set(rows.flatMap((row) => (row.kind === 'existing' ? [row.id] : [])));
  const matches =
    key === ''
      ? []
      : catalog
          .filter(
            (problem) => !inList.has(problem.id) && catalogNameKey(problem.name).includes(key),
          )
          .slice(0, 8);
  const trimmed = search.trim();
  const exact = catalog.some((problem) => catalogNameKey(problem.name) === catalogNameKey(trimmed));
  const canCreate = trimmed.length >= 2 && !exact && !rowNameTaken(rows, trimmed);
  const full = rows.length >= ACTIVITY_PROBLEMS_MAX;

  function add(row: ProblemRow) {
    onChange([...rows, row]);
    setSearch('');
    setNewRisk(false);
    document.getElementById(`${id}-search`)?.focus();
  }

  return (
    <div className={fields.field}>
      {rows.length === 0 ? (
        <p className={fields.help}>Nenhum problema ainda: a atividade precisa de ao menos um.</p>
      ) : (
        <ol className={styles.list} aria-label="Problemas, na ordem do select">
          {rows.map((row, index) => (
            <li key={problemRowKey(row)} className={styles.item}>
              <span className={styles.itemIndex}>{index + 1}</span>
              <span className={styles.itemName}>
                {row.name}
                {row.kind === 'new' ? (
                  <span className={styles.itemMeta}> · novo no catálogo</span>
                ) : null}
              </span>
              {row.risk ? (
                <RiskBadge size="sm" />
              ) : (
                <span className={styles.itemMeta}>Sem risco</span>
              )}
              <ReorderButtons
                name={row.name}
                index={index}
                count={rows.length}
                onMove={(delta) => onChange(moveItem(rows, index, delta))}
                onRemove={() => onChange(rows.filter((item) => item !== row))}
                removeLabel="Tirar da atividade"
                disabled={disabled}
              />
            </li>
          ))}
        </ol>
      )}

      {disabled ? null : (
        <div className={fields.field}>
          <label htmlFor={`${id}-search`} className={fields.label}>
            Adicionar problema
          </label>
          <input
            id={`${id}-search`}
            className={fields.input}
            type="search"
            value={search}
            maxLength={PROBLEM_NAME_MAX}
            placeholder="Busque no catálogo ou escreva um nome novo"
            disabled={full}
            aria-describedby={`${id}-add-help`}
            onChange={(event) => setSearch(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== 'Enter') return;
              event.preventDefault();
              const first = matches[0];
              if (first)
                add({ kind: 'existing', id: first.id, name: first.name, risk: first.risk });
              else if (canCreate)
                add({ kind: 'new', key: `new-${++newKey}`, name: trimmed, risk: newRisk });
            }}
          />
          <p id={`${id}-add-help`} className={fields.help}>
            {full
              ? `A atividade já tem ${ACTIVITY_PROBLEMS_MAX} problemas, o máximo.`
              : 'Enter adiciona o primeiro da lista. O risco é do problema e vale em todas as atividades.'}
          </p>
          {matches.length > 0 || canCreate ? (
            <ul className={styles.suggestions} aria-label="Resultados">
              {matches.map((problem) => (
                <li key={problem.id}>
                  <button
                    type="button"
                    className={styles.suggestion}
                    onClick={() =>
                      add({
                        kind: 'existing',
                        id: problem.id,
                        name: problem.name,
                        risk: problem.risk,
                      })
                    }
                  >
                    <span>
                      Adicionar <strong>{problem.name}</strong>
                    </span>
                    {problem.risk ? <RiskBadge size="sm" /> : null}
                  </button>
                </li>
              ))}
              {canCreate ? (
                <li className={styles.item} style={{ border: 0 }}>
                  <span className={styles.itemName}>Criar “{trimmed}” no catálogo</span>
                  <label className={styles.check} style={{ minHeight: 36 }}>
                    <input
                      type="checkbox"
                      checked={newRisk}
                      onChange={(event) => setNewRisk(event.target.checked)}
                    />
                    Indica risco
                  </label>
                  <button
                    type="button"
                    className={styles.suggestion}
                    style={{ width: 'auto' }}
                    onClick={() =>
                      add({ kind: 'new', key: `new-${++newKey}`, name: trimmed, risk: newRisk })
                    }
                  >
                    <Plus size={16} aria-hidden="true" />
                    Criar e adicionar
                  </button>
                </li>
              ) : null}
            </ul>
          ) : null}
        </div>
      )}
    </div>
  );
}
