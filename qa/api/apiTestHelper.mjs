import { createRequire } from 'node:module';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../..');
const backendDir = path.join(repoRoot, 'backend');
const require = createRequire(import.meta.url);

require(path.join(backendDir, 'node_modules/dotenv')).config({
  path: path.join(backendDir, '.env'),
});
const express = require(path.join(backendDir, 'node_modules/express'));

export async function startQaApiServer() {
  const app = express();
  app.use(express.json());

  app.use('/api/auth', require(path.join(backendDir, 'routes/authRoutes')));
  app.use('/api/cookies', require(path.join(backendDir, 'routes/cookieRoutes')));
  app.use('/api', require(path.join(backendDir, 'routes/userRoutes')));
  app.use('/api', require(path.join(backendDir, 'routes/consentRoutes')));
  app.use('/api', require(path.join(backendDir, 'routes/dsrRoutes')));
  app.use('/api/risks', require(path.join(backendDir, 'routes/riskRoutes')));
  app.use('/api/risk-assessments', require(path.join(backendDir, 'routes/riskAssessmentRoutes')));
  app.use('/api/audits', require(path.join(backendDir, 'routes/auditRoutes')));
  app.use('/api/audits', require(path.join(backendDir, 'routes/auditTeamRoutes')));
  app.use('/api', require(path.join(backendDir, 'routes/auditFindingRoutes')));
  app.use('/api', require(path.join(backendDir, 'routes/capaRoutes')));
  app.use('/api', require(path.join(backendDir, 'routes/evidenceRoutes')));
  app.use('/api/policies', require(path.join(backendDir, 'routes/policyRoutes')));
  app.use('/api/policy-versions', require(path.join(backendDir, 'routes/policyVersionRoutes')));
  app.use('/api/dpia', require(path.join(backendDir, 'routes/dpiaRoutes')));
  app.use('/api/ropa', require(path.join(backendDir, 'routes/ropaRoutes')));
  app.use('/api/data-inventory', require(path.join(backendDir, 'routes/dataInventoryRoutes')));
  app.use('/api/tprm', require(path.join(backendDir, 'routes/tprmRoutes')));
  app.use('/api/incidents', require(path.join(backendDir, 'routes/incidentRoutes')));
  app.use('/api/dashboard', require(path.join(backendDir, 'routes/dashboardRoutes')));
  app.use('/api/compliance', require(path.join(backendDir, 'routes/complianceRoutes')));

  const { safeErrorHandler } = require(path.join(backendDir, 'middleware/errorMiddleware'));
  app.use(safeErrorHandler);

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return {
    server,
    baseUrl: `http://127.0.0.1:${port}`,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

export async function loginAs(baseUrl, email, password, tenantId) {
  const res = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, tenant_id: tenantId }),
  });
  const body = await res.json();
  if (res.status !== 200 || !body?.data?.token) {
    throw new Error(`Login failed for ${email}: ${res.status} ${JSON.stringify(body)}`);
  }
  return body.data;
}

export async function apiReq(baseUrl, method, urlPath, token = null, body = undefined, extraHeaders = {}) {
  const headers = { ...extraHeaders };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers,
    body: body !== undefined ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined,
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: res.status, headers: res.headers, text, json };
}
