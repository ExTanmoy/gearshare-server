export function sendSuccess(res, data = {}, statusCode = 200) {
  return res.status(statusCode).json({
    success: true,
    ...data,
  });
}

export function sendError(res, message, statusCode = 500, details = undefined) {
  const payload = {
    success: false,
    message,
  };
  if (details !== undefined) payload.details = details;
  return res.status(statusCode).json(payload);
}
