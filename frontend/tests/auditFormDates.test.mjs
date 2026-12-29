import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { installMinimalDom } from './helpers/domShim.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const frontendRoot = path.resolve(__dirname, '..');

function findElements(root, predicate, acc = []) {
  if (!root || typeof root !== 'object') return acc;
  if (predicate(root)) acc.push(root);
  for (const child of root.childNodes || []) {
    findElements(child, predicate, acc);
  }
  return acc;
}

describe('AuditForm Date & Optional Text Normalization Regression Tests', () => {
  let viteServer;
  let React;
  let createRoot;
  let AuditForm;
  let buildAuditPayload;
  let formatDateInputValue;
  let doc;
  let EventObj;
  let container;
  let root;

  before(async () => {
    const dom = installMinimalDom();
    doc = dom.doc;
    EventObj = dom.EventObj;

    viteServer = await createServer({
      root: frontendRoot,
      server: { middlewareMode: true },
      appType: 'custom',
      logLevel: 'silent',
    });

    React = (await import('react')).default;
    ({ createRoot } = await import('react-dom/client'));
    ({ default: AuditForm, buildAuditPayload, formatDateInputValue } = await viteServer.ssrLoadModule(
      '/src/components/audit/AuditForm.jsx'
    ));
  });

  after(async () => {
    if (viteServer) await viteServer.close();
  });

  beforeEach(() => {
    globalThis.sessionStorage.clear();
    globalThis.sessionStorage.setItem(
      'trustsphere_user',
      JSON.stringify({ id: 14, email: 'lead14@t1.invalid', first_name: 'Lead', last_name: 'Auditor' })
    );
    globalThis.fetch = async () =>
      new Response(
        JSON.stringify({
          data: [{ id: 14, email: 'lead14@t1.invalid', first_name: 'Lead', last_name: 'Auditor' }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );

    doc.body.childNodes = [];
    container = doc.createElement('div');
    doc.body.appendChild(container);
    root = createRoot(container);
  });

  function setInputValue(el, value) {
    const protoSetter = Object.getOwnPropertyDescriptor(globalThis.HTMLElement.prototype, 'value').set;
    protoSetter.call(el, value);
    el.dispatchEvent(new EventObj('input', { bubbles: true }));
  }

  it('normalizes empty date strings and optional text fields to null on CREATE and EDIT submission', () => {
    const payload = buildAuditPayload({
      audit_code: '  AUD-32  ',
      title: '  RBAC Test Audit ',
      description: '   ',
      audit_type: 'INTERNAL',
      lead_auditor_id: 14,
      status: 'PLANNED',
      planned_start_date: '',
      planned_end_date: '  ',
      actual_start_date: '',
      actual_end_date: '',
      scope: '',
      objectives: '   ',
    });

    assert.equal(payload.audit_code, 'AUD-32');
    assert.equal(payload.title, 'RBAC Test Audit');
    assert.equal(payload.description, null);
    assert.equal(payload.planned_start_date, null);
    assert.equal(payload.planned_end_date, null);
    assert.equal(payload.actual_start_date, null);
    assert.equal(payload.actual_end_date, null);
    assert.equal(payload.scope, null);
    assert.equal(payload.objectives, null);
  });

  it('formats existing Date and YYYY-MM-DD strings cleanly for date inputs', () => {
    assert.equal(formatDateInputValue(null), '');
    assert.equal(formatDateInputValue('0000-00-00'), '');
    assert.equal(formatDateInputValue('2026-10-01'), '2026-10-01');
    assert.equal(formatDateInputValue(new Date(2026, 9, 1)), '2026-10-01');
  });

  it('submits null instead of empty strings when editing an existing audit and clearing dates/optional text', async () => {
    let submittedPayload = null;
    root.render(
      React.createElement(AuditForm, {
        initialData: {
          id: 32,
          audit_code: 'AUD-RBAC-032',
          title: 'Old Title',
          description: '',
          audit_type: 'INTERNAL',
          lead_auditor_id: 14,
          status: 'PLANNED',
          planned_start_date: '2026-10-01',
          planned_end_date: '',
          actual_start_date: '',
          actual_end_date: '',
          scope: '',
          objectives: '',
        },
        onClose: () => {},
        onSuccess: () => {},
        onSubmitForm: async (data) => {
          submittedPayload = data;
        },
      })
    );

    await new Promise((r) => setTimeout(r, 40));

    const titleInput = findElements(container, (el) => el.tagName === 'INPUT' && el.name === 'title')[0];
    const plannedStartInput = findElements(
      container,
      (el) => el.tagName === 'INPUT' && el.name === 'planned_start_date'
    )[0];
    assert.equal(plannedStartInput.value, '2026-10-01');

    setInputValue(titleInput, 'RBAC Test Audit');
    // Explicitly clear planned_start_date
    setInputValue(plannedStartInput, '');

    const form = findElements(container, (el) => el.tagName === 'FORM')[0];
    form.dispatchEvent(new EventObj('submit', { bubbles: true, cancelable: true }));
    await new Promise((r) => setTimeout(r, 40));

    assert.ok(submittedPayload);
    assert.equal(submittedPayload.title, 'RBAC Test Audit');
    assert.strictEqual(submittedPayload.planned_start_date, null);
    assert.strictEqual(submittedPayload.planned_end_date, null);
    assert.strictEqual(submittedPayload.actual_start_date, null);
    assert.strictEqual(submittedPayload.actual_end_date, null);
    assert.strictEqual(submittedPayload.scope, null);
    assert.strictEqual(submittedPayload.objectives, null);
  });
});
