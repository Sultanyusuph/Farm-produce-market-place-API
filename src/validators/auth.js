const { z, location } = require('./common');

const register = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.email().transform((e) => e.toLowerCase()),
  password: z.string().min(8).max(128),
  role: z.enum(['farmer', 'buyer']).default('buyer'),
  phone: z.string().trim().min(7).max(20).optional(),
  farmName: z.string().trim().max(120).optional(),
  location: location.optional(),
});

const login = z.object({
  email: z.email().transform((e) => e.toLowerCase()),
  password: z.string().min(1),
});

const updateProfile = z
  .object({
    name: z.string().trim().min(2).max(100),
    phone: z.string().trim().min(7).max(20),
    farmName: z.string().trim().max(120),
    location,
  })
  .partial()
  .refine((o) => Object.keys(o).length > 0, 'Provide at least one field to update');

module.exports = { register, login, updateProfile };
