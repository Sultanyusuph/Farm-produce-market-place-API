const { z } = require('./common');
const { CATEGORIES, UNITS } = require('../models/constants');

const range = {
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
};

const productHistory = z.object({
  ...range,
  limit: z.coerce.number().int().min(1).max(1000).default(200),
});

const trends = z
  .object({
    ...range,
    produce: z.string().trim().min(1).max(100).optional(),
    category: z.enum(CATEGORIES).optional(),
    unit: z.enum(UNITS).optional(),
    state: z.string().trim().min(1).max(60).optional(),
    interval: z.enum(['day', 'week', 'month']).default('week'),
  })
  .refine((q) => q.produce || q.category, { message: 'Provide produce or category', path: ['produce'] });

const market = z.object({
  category: z.enum(CATEGORIES).optional(),
  state: z.string().trim().min(1).max(60).optional(),
  produce: z.string().trim().min(1).max(100).optional(),
});

module.exports = { productHistory, trends, market };
