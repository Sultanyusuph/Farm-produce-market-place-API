const crypto = require('crypto');
const config = require('../config');
const AppError = require('../utils/AppError');

// Thin wrapper over the Paystack Transactions API. Use test keys (sk_test_...) in development.
// Docs: https://paystack.com/docs/api/transaction/

async function request(method, path, body) {
  if (!config.paystack.secretKey) {
    throw new AppError('Payments are not configured: set PAYSTACK_SECRET_KEY', 503);
  }

  let res;
  try {
    res = await fetch(`${config.paystack.baseUrl}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${config.paystack.secretKey}`,
        'Content-Type': 'application/json',
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15000),
    });
  } catch (err) {
    throw new AppError(`Could not reach Paystack: ${err.message}`, 502);
  }

  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.status === false) {
    throw new AppError(`Paystack error: ${json.message || res.statusText}`, 502);
  }
  return json.data;
}

/**
 * @param {{ email: string, amount: number, reference: string, callbackUrl?: string, metadata?: object }} p
 *   amount is in kobo.
 */
function initializeTransaction({ email, amount, reference, callbackUrl, metadata }) {
  const body = { email, amount, reference, currency: 'NGN', metadata };
  if (callbackUrl) body.callback_url = callbackUrl;
  return request('POST', '/transaction/initialize', body);
}

function verifyTransaction(reference) {
  return request('GET', `/transaction/verify/${encodeURIComponent(reference)}`);
}

// Paystack signs webhook bodies with HMAC-SHA512 using your secret key (x-paystack-signature header).
function isValidWebhookSignature(rawBody, signature) {
  if (!config.paystack.secretKey || !signature || !rawBody) return false;
  const expected = crypto.createHmac('sha512', config.paystack.secretKey).update(rawBody).digest('hex');
  const a = Buffer.from(expected);
  const b = Buffer.from(String(signature));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function generateReference(orderId) {
  return `FPM-${orderId}-${crypto.randomBytes(4).toString('hex')}`;
}

module.exports = { initializeTransaction, verifyTransaction, isValidWebhookSignature, generateReference };
