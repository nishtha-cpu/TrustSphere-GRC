import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { installMinimalDom } from './helpers/domShim.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const frontendRoot = path.resolve(__dirname, '..');

function collectText(node) {
  if (!node) return '';
  if (typeof node.textContent === 'string' && (!node.childNodes || node.childNodes.length === 0)) {
    return node.textContent;
  }
  return (node.childNodes || []).map(collectText).join(' ');
}

function findAll(node, predicate, out = []) {
  if (!node) return out;
  if (predicate(node)) out.push(node);
  for (const child of node.childNodes || []) {
    findAll(child, predicate, out);
  }
  return out;
}

describe('PrayogBharti TPRM V2.0 Frontend Role-Specific Workspace', () => {
  let viteServer;
  let React;
  let createRoot;
  let AuthProvider;
  let TPRMManagementPage;
  let TPRMQuestionnaireWorkspace;
  let doc;
  let container;
  let root;

  const SAMPLE_QUESTION = {
    question_id: 1,
    section_id: 10,
    question_number: 1,
    section_title: 'Organizational Information Security',
    question_text: 'Does the vendor hold industry-standard information security certifications?',
    evidence_expected: 'Copy of issued certificate(s) / roadmap',
    is_required: true,
    status_options: ['Yes', 'No', 'Partial', 'Not Applicable'],
    risk_rating_options: ['High', 'Medium', 'Low', 'No Risk'],
    vendor_status: 'Yes',
    vendor_response: 'ISO 27001 certified',
    evaluator_risk_rating: null,
    evaluator_conclusion: '',
    evidence: [],
  };

  before(async () => {
    const dom = installMinimalDom();
    doc = dom.doc;

    viteServer = await createServer({
      root: frontendRoot,
      server: { middlewareMode: true },
      appType: 'custom',
      logLevel: 'silent',
    });

    React = (await import('react')).default;
    ({ createRoot } = await import('react-dom/client'));
    ({ AuthProvider } = await viteServer.ssrLoadModule('/src/context/AuthContext.jsx'));
    ({ default: TPRMManagementPage } = await viteServer.ssrLoadModule('/src/pages/TPRMManagementPage.jsx'));
    ({ default: TPRMQuestionnaireWorkspace } = await viteServer.ssrLoadModule(
      '/src/components/tprm/TPRMQuestionnaireWorkspace.jsx'
    ));
  });

  after(async () => {
    if (viteServer) await viteServer.close();
  });

  beforeEach(() => {
    globalThis.sessionStorage.clear();
    doc.body.childNodes = [];
    container = doc.createElement('div');
    doc.body.appendChild(container);
    root = createRoot(container);
  });

  it('TPRMManagementPage renders Assigned Questionnaires portal for vendor respondent without internal tabs', async () => {
    globalThis.sessionStorage.setItem('trustsphere_token', 'jwt-vendor');
    globalThis.sessionStorage.setItem(
      'trustsphere_user',
      JSON.stringify({ id: 50, userId: 50, tenantId: 1, email: 'vendor@ext.invalid', roles: [] })
    );

    globalThis.fetch = async (url) => {
      if (url.includes('/api/auth/me')) {
        return new Response(
          JSON.stringify({ data: { user: { id: 50, userId: 50, tenantId: 1, email: 'vendor@ext.invalid', roles: [] } } }),
          { status: 200 }
        );
      }
      if (url.includes('/api/tprm/assessments')) {
        return new Response(
          JSON.stringify({
            data: [
              {
                id: 99,
                assessment_number: 'TPRA-99',
                vendor_name: 'Acme SaaS',
                application_name: 'Acme HR',
                questionnaire_version_label: '2.0',
                total_questions: 109,
                answered_questions: 12,
                rated_questions: 0,
                evidence_count: 1,
                status: 'IN_PROGRESS',
              },
            ],
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ data: [] }), { status: 200 });
    };

    await React.act(async () => {
      root.render(
        React.createElement(AuthProvider, null, React.createElement(TPRMManagementPage, { onNavigate: () => {} }))
      );
      await new Promise((r) => setTimeout(r, 150));
    });

    const text = collectText(container);
    assert.ok(text.includes('Vendor Respondent Portal'));
    assert.ok(text.includes('TPRA-99'));
    assert.equal(text.includes('Register Vendor'), false);
    assert.equal(text.includes('Question Bank'), false);
  });

  it('TPRMQuestionnaireWorkspace hides evaluator risk rating inputs from vendor respondents and enables them for internal evaluators', async () => {
    const buildPayload = (isEvaluator) => ({
      assessment: {
        id: 99,
        assessment_number: 'TPRA-99',
        vendor_name: 'Acme SaaS',
        application_name: 'Acme HR',
        status: isEvaluator ? 'SUBMITTED' : 'IN_PROGRESS',
        evidence_count: 0,
        rated_count: 0,
      },
      version: {
        id: 1,
        version_label: '2.0',
        title: 'Third Party Vendor Security & Privacy Assessment Questionnaire',
        classification: 'Confidential',
      },
      sections: [{ id: 10, section_order: 1, title: 'Organizational Information Security', question_count: 1 }],
      items: [SAMPLE_QUESTION],
      history: [],
      permissions: {
        is_evaluator: isEvaluator,
        is_read_only_auditor: false,
        is_vendor_respondent: !isEvaluator,
        can_edit_vendor_responses: !isEvaluator,
        can_edit_evaluator_fields: isEvaluator,
      },
    });

    // 1. Vendor Respondent view
    globalThis.sessionStorage.setItem('trustsphere_token', 'jwt-vendor');
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ data: buildPayload(false) }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });

    await React.act(async () => {
      root.render(React.createElement(TPRMQuestionnaireWorkspace, { assessmentId: 99, onBack: () => {} }));
      await new Promise((r) => setTimeout(r, 150));
    });

    let text = container.textContent || collectText(container);
    assert.ok(text.includes('Q1'), `Expected Q1 in workspace text, got: ${text.slice(0, 200)}`);
    assert.ok(text.includes('Evidence Expected:'));
    assert.equal(text.includes('Risk Rating (PrayogBharti)'), false);
    assert.equal(text.includes('Finalize Outcome'), false);

    // 2. Internal Evaluator view (new assessmentId forces fresh load effect)
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ data: buildPayload(true) }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });

    await React.act(async () => {
      root.render(React.createElement(TPRMQuestionnaireWorkspace, { assessmentId: 100, onBack: () => {} }));
      await new Promise((r) => setTimeout(r, 150));
    });

    text = container.textContent || collectText(container);
    assert.ok(text.includes('Risk Rating (PrayogBharti)'));
    assert.ok(text.includes('Finalize Outcome'));
    const buttons = findAll(container, (n) => n.tagName === 'BUTTON').map((b) => b.textContent || collectText(b));
    assert.equal(buttons.some((t) => t.includes('Save Risk Ratings')), true);
  });
});
