const router = require('express').Router();
const ctrl = require('../controllers/priceController');
const validate = require('../middleware/validate');
const v = require('../validators/price');

router.get('/trends', validate({ query: v.trends }), ctrl.trends);
router.get('/market', validate({ query: v.market }), ctrl.market);

module.exports = router;
