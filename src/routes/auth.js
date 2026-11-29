const router = require('express').Router();
const ctrl = require('../controllers/authController');
const validate = require('../middleware/validate');
const { authenticate } = require('../middleware/auth');
const v = require('../validators/auth');

router.post('/register', validate({ body: v.register }), ctrl.register);
router.post('/login', validate({ body: v.login }), ctrl.login);
router.get('/me', authenticate, ctrl.me);
router.patch('/me', authenticate, validate({ body: v.updateProfile }), ctrl.updateMe);

module.exports = router;
