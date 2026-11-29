const HttpError = require('../utils/httpError');

// Map PostgreSQL error codes to HTTP responses.
function fromPg(err) {
  switch (err.code) {
    case '23P01': // exclusion_violation -> overlapping booking
      if (err.constraint === 'no_double_booking') {
        return new HttpError(409, 'This equipment is already booked for part of that time slot');
      }
      return new HttpError(409, 'Conflicting record');
    case '23505': // unique_violation
      return new HttpError(409, 'A record with that value already exists');
    case '23503': // foreign_key_violation
      return new HttpError(400, 'Referenced record does not exist');
    case '23514': // check_violation
      return new HttpError(400, 'Invalid value');
    case '22P02': // invalid_text_representation (e.g. bad enum)
      return new HttpError(400, 'Invalid input value');
    default:
      return null;
  }
}

function notFound(req, _res, next) {
  next(new HttpError(404, `Route ${req.method} ${req.originalUrl} not found`));
}

// eslint-disable-next-line no-unused-vars
function errorHandler(err, _req, res, _next) {
  if (err.type === 'entity.parse.failed') err = new HttpError(400, 'Malformed JSON body');
  const mapped = err instanceof HttpError ? err : fromPg(err);
  if (!mapped) {
    console.error(err);
    return res.status(500).json({ error: 'Internal server error' });
  }
  const body = { error: mapped.message };
  if (mapped.details) body.details = mapped.details;
  return res.status(mapped.status).json(body);
}

module.exports = { notFound, errorHandler };
