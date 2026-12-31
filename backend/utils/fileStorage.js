const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const multer = require('multer');

const STORAGE_ROOT = path.resolve(__dirname, '..', 'storage');
const DEFAULT_MAX_FILE_BYTES = 10 * 1024 * 1024; // 10 MB

const POLICY_DOC_RULES = {
  '.pdf': { mimes: ['application/pdf'], magic: 'pdf' },
  '.doc': { mimes: ['application/msword'], magic: 'ole' },
  '.docx': {
    mimes: [
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/zip',
      'application/octet-stream',
    ],
    magic: 'zip',
  },
  '.txt': { mimes: ['text/plain'], magic: 'text' },
  '.md': { mimes: ['text/markdown', 'text/plain'], magic: 'text' },
  '.csv': { mimes: ['text/csv', 'application/csv', 'text/plain', 'application/vnd.ms-excel'], magic: 'text' },
  '.xlsx': {
    mimes: [
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'application/zip',
      'application/octet-stream',
    ],
    magic: 'zip',
  },
};

const EVIDENCE_DOC_RULES = {
  ...POLICY_DOC_RULES,
  '.png': { mimes: ['image/png'], magic: 'png' },
  '.jpg': { mimes: ['image/jpeg'], magic: 'jpeg' },
  '.jpeg': { mimes: ['image/jpeg'], magic: 'jpeg' },
  '.json': { mimes: ['application/json', 'text/plain'], magic: 'text' },
};

const TPRM_EVIDENCE_RULES = EVIDENCE_DOC_RULES;

function sanitizeFilename(originalName) {
  const base = path.basename(String(originalName || 'document'));
  const cleaned = base.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/_{2,}/g, '_');
  return cleaned.slice(0, 150) || 'document';
}

function validateMagicSignature(buffer, ruleType) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) return false;
  if (ruleType === 'pdf') {
    return buffer.subarray(0, 5).toString('ascii') === '%PDF-';
  }
  if (ruleType === 'zip') {
    return buffer.length >= 4 && buffer[0] === 0x50 && buffer[1] === 0x4b;
  }
  if (ruleType === 'ole') {
    return (
      buffer.length >= 4 &&
      buffer[0] === 0xd0 &&
      buffer[1] === 0xcf &&
      buffer[2] === 0x11 &&
      buffer[3] === 0xe0
    );
  }
  if (ruleType === 'png') {
    return (
      buffer.length >= 4 &&
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47
    );
  }
  if (ruleType === 'jpeg') {
    return buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (ruleType === 'text') {
    // Reject obvious binary NUL bytes
    return !buffer.subarray(0, 1024).includes(0x00);
  }
  return true;
}

function validateUploadedFile(file, rules = POLICY_DOC_RULES, maxBytes = DEFAULT_MAX_FILE_BYTES) {
  if (!file) {
    const err = new Error('No file uploaded');
    err.status = 400;
    throw err;
  }
  if (!file.buffer || file.size === 0 || file.buffer.length === 0) {
    const err = new Error('Uploaded file is empty');
    err.status = 400;
    throw err;
  }
  if (file.size > maxBytes || file.buffer.length > maxBytes) {
    const err = new Error(`File exceeds maximum allowed size of ${Math.round(maxBytes / (1024 * 1024))} MB`);
    err.status = 413;
    throw err;
  }

  const ext = path.extname(String(file.originalname || '')).toLowerCase();
  const rule = rules[ext];
  if (!rule) {
    const err = new Error(
      `Unsupported file type "${ext || 'unknown'}". Allowed types: ${Object.keys(rules).join(', ')}`
    );
    err.status = 400;
    throw err;
  }

  const mime = String(file.mimetype || '').toLowerCase();
  if (mime && mime !== 'application/octet-stream' && !rule.mimes.includes(mime)) {
    const err = new Error(`Invalid MIME type "${mime}" for extension "${ext}"`);
    err.status = 400;
    throw err;
  }

  if (!validateMagicSignature(file.buffer, rule.magic)) {
    const err = new Error(`File content signature does not match declared ${ext} format`);
    err.status = 400;
    throw err;
  }

  return { ext, mime: mime || rule.mimes[0] };
}

function persistUploadedFile({ file, category = 'general', tenantId, rules = POLICY_DOC_RULES, maxBytes = DEFAULT_MAX_FILE_BYTES }) {
  const { ext, mime } = validateUploadedFile(file, rules, maxBytes);
  const safeTenant = String(Number(tenantId));
  if (!/^\d+$/.test(safeTenant)) {
    const err = new Error('Invalid tenant context for file storage');
    err.status = 400;
    throw err;
  }

  const safeCategory = String(category || 'general').replace(/[^a-zA-Z0-9_-]/g, '');
  const sanitizedOriginal = sanitizeFilename(file.originalname);
  const storedFileName = `${crypto.randomUUID()}-${sanitizedOriginal}`;
  const relativeDir = path.join(safeCategory, `tenant_${safeTenant}`);
  const targetDir = path.resolve(STORAGE_ROOT, relativeDir);
  if (!targetDir.startsWith(STORAGE_ROOT + path.sep)) {
    const err = new Error('Invalid storage directory');
    err.status = 400;
    throw err;
  }

  fs.mkdirSync(targetDir, { recursive: true });
  const targetPath = path.resolve(targetDir, storedFileName);
  if (!targetPath.startsWith(targetDir + path.sep)) {
    const err = new Error('Invalid target storage path');
    err.status = 400;
    throw err;
  }

  fs.writeFileSync(targetPath, file.buffer);
  const checksumSha256 = crypto.createHash('sha256').update(file.buffer).digest('hex');

  return {
    originalFileName: path.basename(String(file.originalname)).slice(0, 255),
    storedFileName,
    storagePath: path.join(relativeDir, storedFileName).replace(/\\/g, '/'),
    mimeType: mime,
    fileExtension: ext,
    fileSizeBytes: file.buffer.length,
    checksumSha256,
  };
}

function resolveSafeStoragePath(relativePath) {
  if (!relativePath || typeof relativePath !== 'string') return null;
  const resolved = path.resolve(STORAGE_ROOT, relativePath);
  if (!resolved.startsWith(STORAGE_ROOT + path.sep)) {
    return null;
  }
  if (!fs.existsSync(resolved)) {
    return null;
  }
  return resolved;
}

function removeStoredFile(relativePath) {
  const fullPath = resolveSafeStoragePath(relativePath);
  if (fullPath) {
    try {
      fs.unlinkSync(fullPath);
    } catch {
      // ignore missing cleanup error
    }
  }
}

function createUploadMiddleware(fieldName = 'file', maxBytes = DEFAULT_MAX_FILE_BYTES) {
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: maxBytes, files: 1 },
  }).single(fieldName);

  return (req, res, next) => {
    upload(req, res, (err) => {
      if (!err) return next();
      if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(413).json({
          error: `File exceeds maximum allowed size of ${Math.round(maxBytes / (1024 * 1024))} MB`,
        });
      }
      return res.status(400).json({ error: err.message || 'File upload failed' });
    });
  };
}

module.exports = {
  STORAGE_ROOT,
  DEFAULT_MAX_FILE_BYTES,
  POLICY_DOC_RULES,
  EVIDENCE_DOC_RULES,
  TPRM_EVIDENCE_RULES,
  sanitizeFilename,
  validateUploadedFile,
  persistUploadedFile,
  resolveSafeStoragePath,
  removeStoredFile,
  createUploadMiddleware,
};
