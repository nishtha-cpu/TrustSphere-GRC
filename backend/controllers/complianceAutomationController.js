const complianceService = require('../services/complianceAutomationService');
const notificationService = require('../services/notificationService');

function sendError(res, err, fallbackMsg) {
  const status = err.status || 500;
  if (status >= 500) {
    console.error(`[ComplianceAutomationController] ${fallbackMsg}:`, err);
    return res.status(500).json({ status: 'error', message: fallbackMsg });
  }
  return res.status(status).json({ status: 'error', message: err.message });
}

async function getOverview(req, res) {
  try {
    const data = await complianceService.getComplianceOverview(req.user.tenantId);
    res.json({ status: 'success', data });
  } catch (err) {
    sendError(res, err, 'Failed to load compliance overview');
  }
}

async function listControls(req, res) {
  try {
    const controls = await complianceService.listControls(req.user.tenantId, req.query);
    res.json({ status: 'success', count: controls.length, data: controls });
  } catch (err) {
    sendError(res, err, 'Failed to list compliance controls');
  }
}

async function createControl(req, res) {
  try {
    const created = await complianceService.createControl(req.body, req.user.tenantId, req.user.userId, {
      ip: req.ip,
      userAgent: req.headers['user-agent'],
    });
    res.status(201).json({ status: 'success', message: 'Compliance control created', data: created });
  } catch (err) {
    sendError(res, err, 'Failed to create compliance control');
  }
}

async function updateControl(req, res) {
  try {
    const updated = await complianceService.updateControl(req.params.id, req.body, req.user.tenantId, req.user.userId, {
      ip: req.ip,
      userAgent: req.headers['user-agent'],
    });
    res.json({ status: 'success', message: 'Compliance control updated', data: updated });
  } catch (err) {
    sendError(res, err, 'Failed to update compliance control');
  }
}

async function deleteControl(req, res) {
  try {
    const result = await complianceService.deleteControl(req.params.id, req.user.tenantId, req.user.userId);
    res.json({ status: 'success', message: 'Compliance control deleted', data: result });
  } catch (err) {
    sendError(res, err, 'Failed to delete compliance control');
  }
}

async function evaluateControls(req, res) {
  try {
    const controlId = req.params.id ? Number(req.params.id) : null;
    const results = await complianceService.evaluateTenantControls(req.user.tenantId, req.user.userId, controlId, {
      ip: req.ip,
      userAgent: req.headers['user-agent'],
    });
    res.json({ status: 'success', message: 'Controls evaluated against live database records', count: results.length, data: results });
  } catch (err) {
    sendError(res, err, 'Failed to evaluate compliance controls');
  }
}

async function seedDpdpControls(req, res) {
  try {
    const result = await complianceService.seedStarterDpdpControls(req.user.tenantId, req.user.userId);
    res.status(201).json({ status: 'success', message: 'DPDP controls initialized and evaluated', data: result });
  } catch (err) {
    sendError(res, err, 'Failed to seed DPDP controls');
  }
}

async function listEvidence(req, res) {
  try {
    const data = await complianceService.listEvidence(req.user.tenantId, req.query);
    res.json({ status: 'success', count: data.length, data });
  } catch (err) {
    sendError(res, err, 'Failed to list compliance evidence');
  }
}

async function uploadEvidence(req, res) {
  try {
    const created = await complianceService.uploadEvidence({
      file: req.file || null,
      body: req.body || {},
      tenantId: req.user.tenantId,
      actingUserId: req.user.userId,
      reqContext: { ip: req.ip, userAgent: req.headers['user-agent'] },
    });
    res.status(201).json({ status: 'success', message: 'Compliance evidence saved', data: created });
  } catch (err) {
    sendError(res, err, 'Failed to upload compliance evidence');
  }
}

async function updateEvidence(req, res) {
  try {
    const updated = await complianceService.updateEvidenceLifecycle(req.params.id, req.body || {}, req.user.tenantId, req.user.userId, {
      ip: req.ip,
      userAgent: req.headers['user-agent'],
    });
    res.json({ status: 'success', message: 'Compliance evidence updated', data: updated });
  } catch (err) {
    sendError(res, err, 'Failed to update compliance evidence');
  }
}

async function downloadEvidence(req, res) {
  try {
    const { evidence, fullPath } = await complianceService.getEvidenceForDownload(
      req.params.id,
      req.user.tenantId,
      req.user.userId,
      { ip: req.ip, userAgent: req.headers['user-agent'] }
    );
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.download(fullPath, evidence.file_name || 'evidence-file');
  } catch (err) {
    sendError(res, err, 'Failed to download compliance evidence');
  }
}

async function deleteEvidence(req, res) {
  try {
    const result = await complianceService.deleteEvidence(req.params.id, req.user.tenantId, req.user.userId);
    res.json({ status: 'success', message: 'Compliance evidence deleted', data: result });
  } catch (err) {
    sendError(res, err, 'Failed to delete compliance evidence');
  }
}

async function getControlMappings(req, res) {
  try {
    const rows = await complianceService.getControlMappings(req.params.id, req.user.tenantId);
    res.json({ status: 'success', count: rows.length, data: rows });
  } catch (err) {
    sendError(res, err, 'Failed to fetch control evidence mappings');
  }
}

async function mapEvidence(req, res) {
  try {
    const evidenceId = Number(req.body?.evidence_id);
    if (!evidenceId) {
      return res.status(400).json({ status: 'error', message: 'evidence_id is required' });
    }
    const result = await complianceService.mapEvidenceToControl(req.params.id, evidenceId, req.body?.notes, req.user.tenantId, req.user.userId);
    res.status(201).json({ status: 'success', message: 'Evidence mapped to control', data: result });
  } catch (err) {
    sendError(res, err, 'Failed to map evidence to control');
  }
}

async function unmapEvidence(req, res) {
  try {
    const result = await complianceService.unmapEvidenceFromControl(req.params.id, req.params.evidenceId, req.user.tenantId, req.user.userId);
    res.json({ status: 'success', message: 'Evidence unmapped from control', data: result });
  } catch (err) {
    sendError(res, err, 'Failed to unmap evidence from control');
  }
}

async function listTasks(req, res) {
  try {
    const data = await complianceService.listTasks(req.user.tenantId, req.query);
    res.json({ status: 'success', count: data.length, data });
  } catch (err) {
    sendError(res, err, 'Failed to list compliance tasks');
  }
}

async function createTask(req, res) {
  try {
    const created = await complianceService.createTask(req.body, req.user.tenantId, req.user.userId);
    res.status(201).json({ status: 'success', message: 'Compliance task created', data: created });
  } catch (err) {
    sendError(res, err, 'Failed to create compliance task');
  }
}

async function updateTask(req, res) {
  try {
    const updated = await complianceService.updateTask(req.params.id, req.body, req.user.tenantId, req.user.userId);
    res.json({ status: 'success', message: 'Compliance task updated', data: updated });
  } catch (err) {
    sendError(res, err, 'Failed to update compliance task');
  }
}

async function deleteTask(req, res) {
  try {
    const result = await complianceService.deleteTask(req.params.id, req.user.tenantId, req.user.userId);
    res.json({ status: 'success', message: 'Compliance task deleted', data: result });
  } catch (err) {
    sendError(res, err, 'Failed to delete compliance task');
  }
}

async function getHistory(req, res) {
  try {
    const rows = await complianceService.getComplianceHistory(req.user.tenantId, req.query);
    res.json({ status: 'success', count: rows.length, data: rows });
  } catch (err) {
    sendError(res, err, 'Failed to load compliance history');
  }
}

async function exportReport(req, res) {
  try {
    const format = req.query.format === 'csv' ? 'csv' : 'json';
    const report = await complianceService.generateComplianceReport(req.user.tenantId, format);
    if (format === 'csv') {
      res.setHeader('Content-Type', report.contentType);
      res.setHeader('Content-Disposition', `attachment; filename="${report.filename}"`);
      return res.status(200).send(report.body);
    }
    res.json({ status: 'success', data: report.body });
  } catch (err) {
    sendError(res, err, 'Failed to export compliance report');
  }
}

async function listNotifications(req, res) {
  try {
    const rows = await notificationService.getUserNotifications(req.user.tenantId, req.user.userId, req.query.limit || 20);
    const unreadCount = rows.filter((n) => !n.is_read).length;
    res.json({ status: 'success', unread_count: unreadCount, data: rows });
  } catch (err) {
    sendError(res, err, 'Failed to fetch notifications');
  }
}

async function markNotificationRead(req, res) {
  try {
    const result = await notificationService.markNotificationRead(req.user.tenantId, req.user.userId, req.params.id);
    res.json({ status: 'success', data: result });
  } catch (err) {
    sendError(res, err, 'Failed to mark notification read');
  }
}

async function markAllNotificationsRead(req, res) {
  try {
    const result = await notificationService.markAllNotificationsRead(req.user.tenantId, req.user.userId);
    res.json({ status: 'success', data: result });
  } catch (err) {
    sendError(res, err, 'Failed to mark notifications read');
  }
}

module.exports = {
  getOverview,
  listControls,
  createControl,
  updateControl,
  deleteControl,
  evaluateControls,
  seedDpdpControls,
  listEvidence,
  uploadEvidence,
  updateEvidence,
  downloadEvidence,
  deleteEvidence,
  getControlMappings,
  mapEvidence,
  unmapEvidence,
  listTasks,
  createTask,
  updateTask,
  deleteTask,
  getHistory,
  exportReport,
  listNotifications,
  markNotificationRead,
  markAllNotificationsRead,
};
