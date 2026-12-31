import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from '../frontend/node_modules/vite/dist/node/index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');
const backendDir = path.join(repoRoot, 'backend');
const frontendDir = path.join(repoRoot, 'frontend');

const require = createRequire(import.meta.url);
require(path.join(backendDir, 'node_modules/dotenv')).config({
  path: path.join(backendDir, '.env'),
});
const express = require(path.join(backendDir, 'node_modules/express'));

const API_PORT = Number(process.env.QA_API_PORT || 5055);
const UI_PORT = Number(process.env.QA_UI_PORT || 5179);

const app = express();
app.use(express.json());

app.get('/', (_req, res) => {
  res.json({ message: 'TrustSphere QA backend harness is running' });
});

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

const apiServer = http.createServer(app);
await new Promise((resolve) => apiServer.listen(API_PORT, '127.0.0.1', resolve));
console.log(`[QA Harness] Backend API listening on http://127.0.0.1:${API_PORT}`);

const viteServer = await createViteServer({
  root: frontendDir,
  configFile: path.join(frontendDir, 'vite.config.js'),
  cacheDir: path.join(os.tmpdir(), 'trustsphere-qa-vite-cache'),
  server: {
    port: UI_PORT,
    strictPort: true,
    host: '127.0.0.1',
    proxy: {
      '/api': {
        target: `http://127.0.0.1:${API_PORT}`,
        changeOrigin: true,
      },
    },
  },
  logLevel: 'error',
});

await viteServer.listen();
console.log(`[QA Harness] Frontend Vite listening on http://127.0.0.1:${UI_PORT}`);

const shutdown = async () => {
  await viteServer.close();
  apiServer.close();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
