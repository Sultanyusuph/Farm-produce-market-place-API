const User = require('../models/User');
const AppError = require('../utils/AppError');
const { signToken } = require('../middleware/auth');

async function register(req, res) {
  const data = req.valid.body;
  if (await User.exists({ email: data.email })) throw new AppError('An account with this email already exists', 409);
  const user = await User.create(data);
  res.status(201).json({ success: true, data: { user, token: signToken(user) } });
}

async function login(req, res) {
  const { email, password } = req.valid.body;
  const user = await User.findOne({ email }).select('+password');
  if (!user || !(await user.comparePassword(password))) throw new AppError('Invalid email or password', 401);
  res.json({ success: true, data: { user, token: signToken(user) } });
}

function me(req, res) {
  res.json({ success: true, data: req.user });
}

async function updateMe(req, res) {
  Object.assign(req.user, req.valid.body);
  await req.user.save();
  res.json({ success: true, data: req.user });
}

module.exports = { register, login, me, updateMe };
