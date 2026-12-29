import { formDefinitionSchema } from '@alocidadao/shared';
import { describe, expect, it } from 'vitest';
import {
  emptyFormDefinition,
  formIssues,
  moveItem,
  needsReorder,
  newField,
  newOption,
  orderedIdsAfterSave,
  problemsBody,
  rowNameTaken,
  withPhotoLimit,
  withPhotoMode,
  type ProblemRow,
} from './catalog-rules';

const ID_A = '00000000-0000-4000-8000-00000000000a';
const ID_B = '00000000-0000-4000-8000-00000000000b';

describe('moveItem', () => {
  it('troca com o vizinho e ignora o que sairia da lista', () => {
    expect(moveItem(['a', 'b', 'c'], 0, 1)).toEqual(['b', 'a', 'c']);
    expect(moveItem(['a', 'b', 'c'], 2, -1)).toEqual(['a', 'c', 'b']);
    expect(moveItem(['a', 'b'], 0, -1)).toEqual(['a', 'b']);
    expect(moveItem(['a', 'b'], 1, 1)).toEqual(['a', 'b']);
  });
});

describe('fotos do formulário', () => {
  it('oculta zera; opcional não tem mínimo; obrigatória pede ao menos uma', () => {
    const rule = { mode: 'optional' as const, min: 0, max: 3 };
    expect(withPhotoMode(rule, 'hidden')).toEqual({ mode: 'hidden', min: 0, max: 0 });
    expect(withPhotoMode(rule, 'required')).toEqual({ mode: 'required', min: 1, max: 3 });
    expect(withPhotoMode({ mode: 'hidden', min: 0, max: 0 }, 'optional')).toEqual({
      mode: 'optional',
      min: 0,
      max: 1,
    });
    expect(withPhotoMode({ mode: 'required', min: 2, max: 3 }, 'optional')).toEqual({
      mode: 'optional',
      min: 0,
      max: 3,
    });
  });

  it('mínimo e máximo ficam entre 1 e 3 e não se cruzam', () => {
    const rule = { mode: 'required' as const, min: 1, max: 1 };
    expect(withPhotoLimit(rule, 'min', 3)).toEqual({ mode: 'required', min: 3, max: 3 });
    expect(withPhotoLimit({ mode: 'required', min: 3, max: 3 }, 'max', 2)).toEqual({
      mode: 'required',
      min: 2,
      max: 2,
    });
    expect(withPhotoLimit(rule, 'max', 9).max).toBe(3);
    expect(withPhotoLimit(rule, 'max', 0).max).toBe(1);
    // Opcional não tem mínimo; oculta não tem limite.
    expect(withPhotoLimit({ mode: 'optional', min: 0, max: 3 }, 'min', 2).min).toBe(0);
    expect(withPhotoLimit({ mode: 'hidden', min: 0, max: 0 }, 'max', 2).max).toBe(0);
  });

  it('o formulário novo passa no esquema da API', () => {
    expect(formDefinitionSchema.safeParse(emptyFormDefinition()).success).toBe(true);
  });
});

describe('formIssues', () => {
  it('campo sem rótulo e lista com opções vazias, repetidas ou poucas', () => {
    const select = newField('select');
    if (select.type !== 'select') throw new Error('tipo');
    const form = {
      ...emptyFormDefinition(),
      fields: [newField('text'), { ...select, label: 'Tamanho' }],
    };
    expect(formIssues(form).map((issue) => issue.text)).toEqual([
      'Campo 1: escreva o rótulo.',
      '“Tamanho”: preencha todas as opções.',
    ]);

    const repeated = {
      ...select,
      label: 'Tamanho',
      options: [
        { ...newOption(), label: 'Grande' },
        { ...newOption(), label: 'grande' },
      ],
    };
    expect(formIssues({ ...emptyFormDefinition(), fields: [repeated] })[0]?.text).toBe(
      '“Tamanho”: há opções repetidas.',
    );

    const single = { ...select, label: 'Tamanho', options: [{ ...newOption(), label: 'Único' }] };
    expect(formIssues({ ...emptyFormDefinition(), fields: [single] })[0]?.text).toBe(
      '“Tamanho”: uma lista precisa de ao menos 2 opções.',
    );
  });

  it('número com mínimo acima do máximo', () => {
    const number = { ...newField('number'), label: 'Quantidade', min: 5, max: 2 };
    expect(formIssues({ ...emptyFormDefinition(), fields: [number as never] })[0]?.text).toBe(
      '“Quantidade”: o mínimo passa do máximo.',
    );
  });

  it('um campo de cada tipo, preenchido, passa sem aviso e no esquema da API', () => {
    const fields = (['yes_no', 'text', 'number', 'select', 'checkbox', 'link'] as const).map(
      (type, index) => {
        const field = newField(type);
        return field.type === 'select'
          ? {
              ...field,
              label: `Campo ${index}`,
              options: field.options.map((option, i) => ({ ...option, label: `Opção ${i}` })),
            }
          : { ...field, label: `Campo ${index}` };
      },
    );
    const form = { ...emptyFormDefinition(), fields };
    expect(formIssues(form)).toEqual([]);
    expect(formDefinitionSchema.safeParse(form).success).toBe(true);
  });
});

describe('ordem dos problemas', () => {
  const buraco: ProblemRow = { kind: 'existing', id: ID_A, name: 'Buraco', risk: true };
  const cratera: ProblemRow = { kind: 'existing', id: ID_B, name: 'Cratera', risk: false };
  const novo: ProblemRow = { kind: 'new', key: 'n1', name: ' Afundamento ', risk: false };

  it('separa os do catálogo dos novos', () => {
    expect(problemsBody([buraco, novo, cratera])).toEqual({
      problemIds: [ID_A, ID_B],
      newProblems: [{ name: 'Afundamento', risk: false }],
    });
  });

  it('só pede o segundo envio quando um novo fica antes de um do catálogo', () => {
    expect(needsReorder([buraco, cratera, novo])).toBe(false);
    expect(needsReorder([buraco, novo, cratera])).toBe(true);
    expect(needsReorder([buraco, cratera])).toBe(false);
  });

  it('acha o id dos novos pelo nome depois de salvo', () => {
    const saved = [
      { id: ID_A, name: 'Buraco' },
      { id: ID_B, name: 'Cratera' },
      { id: 'novo-id', name: 'Afundamento' },
    ];
    expect(orderedIdsAfterSave([buraco, novo, cratera], saved)).toEqual([ID_A, 'novo-id', ID_B]);
    expect(orderedIdsAfterSave([novo], [])).toBeNull();
  });

  it('nome repetido na lista, sem diferenciar acento', () => {
    expect(rowNameTaken([buraco, novo], 'afundamento')).toBe(true);
    expect(rowNameTaken([cratera], 'CRATERA')).toBe(true);
    expect(rowNameTaken([buraco], 'Bueiro')).toBe(false);
  });
});
