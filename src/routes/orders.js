const router = require('express').Router();
const ctrl = require('../controllers/orderController');
const validate = require('../middleware/validate');
const { authenticate, authorize } = require('../middleware/auth');
const { idParam } = require('../validators/common');
const v = require('../validators/order');

router.use(authenticate);
router.post('/', authorize('buyer', 'farmer'), validate({ body: v.create }), ctrl.create);
router.get('/', validate({ query: v.list }), ctrl.list);
router.get('/:id', validate({ params: idParam }), ctrl.getOne);
router.patch('/:id/status', validate({ params: idParam, body: v.updateStatus }), ctrl.updateStatus);

module.exports = router;
