// Reads a bank debit alert (SMS or email text) and pulls out the amount,
// merchant and reference number. Works with common Indian, US, UK and EU
// alert formats; anything it can't read confidently is skipped, not guessed.

const CURRENCY = String.raw`(?:rs\.?|inr|₹|usd|us\$|\$|£|gbp|€|eur|aed|sgd|cad|aud)`;
const NUMBER = String.raw`([0-9][0-9,]*(?:\.[0-9]{1,2})?)`;
const AMOUNT_RE = new RegExp(
  String.raw`${CURRENCY}\s*${NUMBER}|${NUMBER}\s*(?:rs|inr|usd|gbp|eur)\b`, 'gi');

const DEBIT_RE = /\b(debited|debit|spent|withdrawn|withdrawal|paid|payment of|purchase|sent|charged|deducted|transaction|txn)\b/i;
const CREDIT_RE = /\b(credited|received|refund(?:ed)?|deposited|cashback|reversed|reversal)\b/i;
const SKIP_RULES = [
  [/\botp\b|one[- ]time password|verification code|security code/i, 'Looks like an OTP / code message'],
  [/will be (?:debited|charged|deducted)|is due\b|due (?:on|by|date)|payment reminder|requested money|collect request|has requested/i,
    'Reminder or request, not an actual debit'],
  [/\b(?:declined|failed|unsuccessful|not processed)\b/i, 'Failed or declined transaction'],
];

const MERCHANT_RE = new RegExp(
  String.raw`\b(?:at|to|towards|with|for|info:?|merchant:?|payee:?)\s+(?:vpa\s+)?` +
  String.raw`([A-Za-z0-9@&._*'\-#/ ]+?)` +
  String.raw`(?=\s+(?:on|via|ref|upi|using|from|at|avl|avail|available|is|was|has|dated|txn|exceeded|thru|through|by)\b|[.,;:()\n]|\s*$)`,
  'gi');

const REF_RE = /(?:\bref(?:erence)?\.?\s*(?:no\.?|number|#)?|\butr\b|\btxn\s*id|transaction\s*id|\brrn\b)[\s:#.-]*([A-Za-z0-9]{6,})/i;

const toNumber = (s) => Number(String(s).replace(/,/g, ''));

function findAmount(text) {
  for (const m of text.matchAll(AMOUNT_RE)) {
    const before = text.slice(Math.max(0, m.index - 25), m.index).toLowerCase();
    // Skip "Avl Bal: Rs 23,456", "limit of $5,000" and similar
    if (/(bal|balance|limit|avl|available|outstanding|min(?:imum)? due)[\s.:-]*$/.test(before) ||
        /(bal|balance|limit)\b/.test(before.slice(-14))) continue;
    const value = toNumber(m[1] ?? m[2]);
    if (value > 0) return value;
  }
  return null;
}

function cleanMerchant(raw) {
  let m = raw.trim().replace(/^vpa\s+/i, '');
  if (m.includes('@')) m = m.split('@')[0];          // swiggy@icici -> swiggy
  m = m.replace(/[*_]+/g, ' ').replace(/\s+/g, ' ').replace(/[-#/\s]+$/, '').trim();
  return m.slice(0, 40);
}

function findMerchant(text) {
  for (const m of text.matchAll(MERCHANT_RE)) {
    const candidate = cleanMerchant(m[1]);
    const lower = candidate.toLowerCase();
    if (candidate.length < 2) continue;
    if (/^[\d,.\s]+$/.test(candidate)) continue;                       // just a number
    if (new RegExp(`^${CURRENCY}\\s*\\d`, 'i').test(lower)) continue;  // "INR 1,299"
    if (/\b(a\/c|acct|account|card|your|xx\d|ending)\b/.test(lower)) continue;
    if (/^(you|your|the|a|an|transaction|txn|payment)$/.test(lower)) continue;
    return candidate;
  }
  if (/\batm\b/i.test(text)) return 'ATM withdrawal';
  return null;
}

/**
 * @returns {{ ok: true, amount: number, merchant: string|null, ref: string|null }
 *          | { ok: false, reason: string }}
 */
function parseDebitMessage(input) {
  const text = String(input || '').replace(/\s+/g, ' ').trim();
  if (!text) return { ok: false, reason: 'Empty message' };

  for (const [re, reason] of SKIP_RULES) if (re.test(text)) return { ok: false, reason };

  const debit = DEBIT_RE.exec(text);
  const credit = CREDIT_RE.exec(text);
  if (!debit) {
    return { ok: false, reason: credit ? 'Money coming in (credit), not a debit' : 'No debit found in message' };
  }
  // "Rs 500 debited from your a/c and credited to X" is a debit; "credited ... debit card" is not
  if (credit && credit.index < debit.index) return { ok: false, reason: 'Money coming in (credit), not a debit' };

  const amount = findAmount(text);
  if (!amount) return { ok: false, reason: 'Could not find the amount' };

  const ref = REF_RE.exec(text)?.[1] ?? null;
  return { ok: true, amount, merchant: findMerchant(text), ref };
}

module.exports = { parseDebitMessage };
