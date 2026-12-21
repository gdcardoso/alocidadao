import { WORKFLOW_NAME_MAX, type WorkflowSummary } from '@alocidadao/shared';
import { describe, expect, it } from 'vitest';
import { cloneSourceText, cloneWorkflowName } from './clone-workflow';

function summary(versions: WorkflowSummary['versions'], published: number | null): WorkflowSummary {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    name: 'Buraco',
    description: null,
    isDefault: false,
    sourceTemplateVersionId: null,
    publishedVersionNumber: published,
    hasDraft: versions.some((v) => v.status === 'draft'),
    categories: [],
    versions,
  };
}

const version = (versionNumber: number, status: 'draft' | 'published' | 'archived') => ({
  versionId: `00000000-0000-4000-8000-00000000000${versionNumber}`,
  versionNumber,
  status,
  activeInstanceCount: 0,
});

describe('cloneWorkflowName', () => {
  it('sugere "Cópia de" e corta no limite do nome', () => {
    expect(cloneWorkflowName('Buraco')).toBe('Cópia de Buraco');
    expect(cloneWorkflowName('x'.repeat(WORKFLOW_NAME_MAX))).toHaveLength(WORKFLOW_NAME_MAX);
  });

  it('não parte um emoji ao meio no limite', () => {
    const prefix = 'Cópia de ';
    const name = 'a'.repeat(WORKFLOW_NAME_MAX - prefix.length - 1) + '🕳️';
    const result = cloneWorkflowName(name);
    expect(result.length).toBeLessThanOrEqual(WORKFLOW_NAME_MAX);
    expect(result).not.toMatch(/[\uD800-\uDBFF]$/);
    expect(result.endsWith('a')).toBe(true);
  });
});

describe('cloneSourceText', () => {
  it('avisa que copia o rascunho quando há um', () => {
    expect(cloneSourceText(summary([version(2, 'draft'), version(1, 'published')], 1))).toBe(
      'Copia o rascunho atual (v2), não a versão publicada.',
    );
  });

  it('diz a versão publicada quando não há rascunho', () => {
    expect(cloneSourceText(summary([version(3, 'published'), version(2, 'archived')], 3))).toBe(
      'Copia a versão publicada (v3).',
    );
  });
});
