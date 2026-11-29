// Prices are stored in Naira; Paystack expects the smallest unit (kobo).
const toKobo = (naira) => Math.round(Number(naira) * 100);
const round2 = (n) => Math.round(Number(n) * 100) / 100;

module.exports = { toKobo, round2 };
