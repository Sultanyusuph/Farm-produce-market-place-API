const router = require('express').Router();
const ctrl = require('../controllers/paymentController');
const validate = require('../middleware/validate');
const { authenticate } = require('../middleware/auth');
const { z, objectId } = require('../validators/common');

const reference = z.string().trim().min(6).max(100).regex(/^[\w-]+$/);

// The webhook route is mounted separately in app.js because it needs the raw request body.
router.get('/callback', validate({ query: z.object({ reference }) }), ctrl.callback);
router.post('/initialize', authenticate, validate({ body: z.object({ orderId: objectId }) }), ctrl.initialize);
router.get('/verify/:reference', authenticate, validate({ params: z.object({ reference }) }), ctrl.verify);

module.exports = router;
