/**
 * Centralized Express error handler preventing stack trace or file path leakage.
 */
function safeErrorHandler(err, _req, res, _next) {
  if (err && err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Invalid JSON request payload' });
  }
  if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    return res.status(400).json({ error: 'Invalid JSON request payload' });
  }

  const status = err && Number.isInteger(err.status) ? err.status : 500;
  const safeMessage =
    status >= 400 && status < 500 && err.message
      ? err.message
      : 'Internal server error';

  if (status >= 500) {
    console.error('Unhandled server error:', err && err.message ? err.message : err);
  }

  return res.status(status).json({ error: safeMessage });
}

module.exports = {
  safeErrorHandler
};
