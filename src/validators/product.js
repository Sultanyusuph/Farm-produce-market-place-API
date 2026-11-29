const { z, objectId, pageQuery } = require('./common');
const { CATEGORIES, UNITS } = require('../models/constants');

const booleanish = z
  .union([z.boolean(), z.enum(['true', 'false', '1', '0'])])
  .transform((v) => v === true || v === 'true' || v === '1');

const base = {
  name: z.string().trim().min(2).max(100),
  description: z.string().trim().max(2000),
  category: z.enum(CATEGORIES),
  unit: z.enum(UNITS),
  pricePerUnit: z.number().positive().max(100_000_000),
  quantityAvailable: z.number().min(0),
  minOrderQuantity: z.number().positive(),
  location: z.object({
    state: z.string().trim().min(1).max(60).optional(),
    lga: z.string().trim().min(1).max(60).optional(),
  }),
  harvestDate: z.coerce.date(),
  isOrganic: z.boolean(),
  images: z.array(z.url()).max(10),
  isActive: z.boolean(),
};

const create = z.object({
  name: base.name,
  category: base.category,
  unit: base.unit,
  pricePerUnit: base.pricePerUnit,
  quantityAvailable: base.quantityAvailable,
  description: base.description.optional(),
  minOrderQuantity: base.minOrderQuantity.optional(),
  location: base.location.optional(),
  harvestDate: base.harvestDate.optional(),
  isOrganic: base.isOrganic.optional(),
  images: base.images.optional(),
});

const update = z
  .object(base)
  .partial()
  .refine((o) => Object.keys(o).length > 0, 'Provide at least one field to update');

const SORTS = {
  newest: { createdAt: -1 },
  oldest: { createdAt: 1 },
  price_asc: { pricePerUnit: 1 },
  price_desc: { pricePerUnit: -1 },
  quantity_desc: { quantityAvailable: -1 },
  relevance: null,
};

const list = z
  .object({
    ...pageQuery,
    q: z.string().trim().min(1).max(100).optional(),
    category: z.enum(CATEGORIES).optional(),
    unit: z.enum(UNITS).optional(),
    state: z.string().trim().min(1).max(60).optional(),
    lga: z.string().trim().min(1).max(60).optional(),
    farmer: objectId.optional(),
    minPrice: z.coerce.number().min(0).optional(),
    maxPrice: z.coerce.number().min(0).optional(),
    inStock: booleanish.optional(),
    organic: booleanish.optional(),
    harvestedAfter: z.coerce.date().optional(),
    sort: z.enum(Object.keys(SORTS)).optional(),
  })
  .refine((q) => q.minPrice === undefined || q.maxPrice === undefined || q.minPrice <= q.maxPrice, {
    message: 'minPrice cannot be greater than maxPrice',
    path: ['minPrice'],
  });

module.exports = { create, update, list, SORTS };
