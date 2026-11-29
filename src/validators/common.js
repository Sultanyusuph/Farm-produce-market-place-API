const { z } = require('zod');

const objectId = z.string().regex(/^[a-f\d]{24}$/i, 'Must be a valid id');
const idParam = z.object({ id: objectId });
const pageQuery = {
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
};
const location = z.object({
  state: z.string().trim().min(1).max(60).optional(),
  lga: z.string().trim().min(1).max(60).optional(),
  address: z.string().trim().max(200).optional(),
});

module.exports = { z, objectId, idParam, pageQuery, location };
