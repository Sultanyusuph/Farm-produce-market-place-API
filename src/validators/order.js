const { z, objectId, pageQuery } = require('./common');
const { ORDER_STATUSES } = require('../models/constants');

const create = z.object({
  items: z
    .array(z.object({ product: objectId, quantity: z.number().positive() }))
    .min(1)
    .max(50)
    .refine((items) => new Set(items.map((i) => i.product)).size === items.length, 'Each product may appear only once'),
  deliveryAddress: z
    .object({
      address: z.string().trim().min(3).max(200),
      state: z.string().trim().max(60).optional(),
      lga: z.string().trim().max(60).optional(),
      phone: z.string().trim().min(7).max(20).optional(),
    })
    .optional(),
  notes: z.string().trim().max(500).optional(),
});

const list = z.object({
  ...pageQuery,
  status: z.enum(ORDER_STATUSES).optional(),
});

const updateStatus = z.object({
  status: z.enum(['processing', 'shipped', 'delivered', 'cancelled']),
  note: z.string().trim().max(300).optional(),
});

module.exports = { create, list, updateStatus };
