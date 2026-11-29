const AppError = require('../utils/AppError');

// Validates req.body / req.query / req.params against zod schemas.
// Parsed (coerced, defaulted) values are placed on req.valid because Express 5's req.query is read-only.
const validate = (schemas) => (req, _res, next) => {
  req.valid = req.valid || {};
  for (const part of ['params', 'query', 'body']) {
    if (!schemas[part]) continue;
    const result = schemas[part].safeParse(req[part] ?? {});
    if (!result.success) {
      const details = result.error.issues.map((i) => ({
        field: [part, ...i.path].join('.'),
        message: i.message,
      }));
      throw new AppError('Validation failed', 400, details);
    }
    req.valid[part] = result.data;
  }
  next();
};

module.exports = validate;
