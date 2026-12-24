import { describe, expect, it } from 'vitest';
import { requestFilterStatuses } from './citizen.js';
import { PANEL_OCCURRENCE_STATUS_LABELS } from './panel.js';
import {
  FINAL_REQUEST_STATUSES,
  REQUEST_STATUSES,
  REQUEST_STATUS_LABELS,
  applyRequestAction,
  availableRequestActions,
} from './request-status.js';
import { PUBLIC_STATUS_TO_OCCURRENCE_STATUS } from './workflow.js';

describe('applyRequestAction', () => {
  it('lets a manager assign an open request', () => {
    expect(applyRequestAction('open', 'assign', 'manager')).toEqual({
      ok: true,
      to: 'in_progress',
    });
  });

  it('lets a manager reject an in-progress request', () => {
    expect(applyRequestAction('in_progress', 'reject', 'manager')).toEqual({
      ok: true,
      to: 'rejected',
    });
  });

  it('only lets the system reopen after the confirmation window', () => {
    expect(applyRequestAction('awaiting_confirmation', 'reopen', 'citizen')).toEqual({
      ok: false,
      reason: 'forbidden',
    });
    expect(applyRequestAction('awaiting_confirmation', 'reopen', 'system')).toEqual({
      ok: true,
      to: 'open',
    });
  });

  it('rejects an action from the wrong status', () => {
    expect(applyRequestAction('in_progress', 'cancel', 'citizen')).toEqual({
      ok: false,
      reason: 'invalid_status',
    });
  });

  it('rejects an action from the wrong actor', () => {
    expect(applyRequestAction('open', 'assign', 'citizen')).toEqual({
      ok: false,
      reason: 'forbidden',
    });
  });

  it('only lets the system auto-confirm', () => {
    expect(applyRequestAction('awaiting_confirmation', 'auto_confirm', 'citizen').ok).toBe(false);
    expect(applyRequestAction('awaiting_confirmation', 'auto_confirm', 'system').ok).toBe(true);
  });
});

describe('availableRequestActions', () => {
  it('lists citizen actions while awaiting confirmation', () => {
    expect(availableRequestActions('awaiting_confirmation', 'citizen')).toEqual([
      'confirm',
      'contest',
    ]);
  });

  it('offers nothing on a final status', () => {
    expect(availableRequestActions('completed', 'tenant_admin')).toEqual([]);
  });
});

describe('REQUEST_STATUSES', () => {
  it('no longer has the duplicate status', () => {
    expect(REQUEST_STATUSES).not.toContain('duplicate');
  });
});

describe('pending_utility (#14)', () => {
  it('is a public status labelled "Pendente (concessionária)" and not final', () => {
    expect(REQUEST_STATUSES).toContain('pending_utility');
    expect(REQUEST_STATUS_LABELS.pending_utility).toBe('Pendente (concessionária)');
    expect(FINAL_REQUEST_STATUSES).not.toContain('pending_utility');
  });

  it('lets a manager reject it, but not the citizen cancel it', () => {
    expect(applyRequestAction('pending_utility', 'reject', 'manager')).toEqual({
      ok: true,
      to: 'rejected',
    });
    expect(applyRequestAction('pending_utility', 'cancel', 'citizen').ok).toBe(false);
  });

  it('maps to the occurrence status of the same name', () => {
    expect(PUBLIC_STATUS_TO_OCCURRENCE_STATUS.pending_utility).toBe('pending_utility');
    expect(PANEL_OCCURRENCE_STATUS_LABELS.pending_utility).toBe('Pendente (concessionária)');
  });

  it('counts as active in the citizen list', () => {
    expect(requestFilterStatuses('active')).toContain('pending_utility');
    expect(requestFilterStatuses('done')).not.toContain('pending_utility');
  });
});
