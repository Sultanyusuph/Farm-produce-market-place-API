const router = require('express').Router();
const ctrl = require('../controllers/productController');
const validate = require('../middleware/validate');
const { authenticate, authorize, optionalAuth } = require('../middleware/auth');
const { idParam } = require('../validators/common');
const v = require('../validators/product');
const pv = require('../validators/price');

router.get('/', validate({ query: v.list }), ctrl.list);
router.get('/mine', authenticate, authorize('farmer', 'admin'), ctrl.mine);
router.get('/:id', optionalAuth, validate({ params: idParam }), ctrl.getOne);
router.get('/:id/price-history', validate({ params: idParam, query: pv.productHistory }), ctrl.priceHistory);

router.post('/', authenticate, authorize('farmer'), validate({ body: v.create }), ctrl.create);
router.patch('/:id', authenticate, authorize('farmer', 'admin'), validate({ params: idParam, body: v.update }), ctrl.update);
router.delete('/:id', authenticate, authorize('farmer', 'admin'), validate({ params: idParam }), ctrl.remove);

module.exports = router;
