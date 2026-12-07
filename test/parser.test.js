// Run with: npm test
const test = require('node:test');
const assert = require('node:assert');
const { parseDebitMessage } = require('../src/parser');

const debits = [
  ['Rs.450.00 debited from A/c XX1234 on 07-12-26 to VPA swiggy@icici (UPI Ref No 334512345678). Not you? Call 18002586161',
    450, 'swiggy', '334512345678'],
  ['Your A/c XX1234 is debited with INR 1,299.00 on 07Dec26. Info: AMAZON PAY. Avl Bal: INR 23,456.78',
    1299, 'AMAZON PAY', null],
  ['Sent Rs.120.00 From HDFC Bank A/C x1234 To UBER INDIA On 07/12/26 Ref 334455667788 Not You? Call 18002586161',
    120, 'UBER INDIA', '334455667788'],
  ['Spent Rs 649 on your SBI Credit Card ending 1234 at NETFLIX on 07/12/26. Trxn. not done by you? Report at https://sbicard.com',
    649, 'NETFLIX', null],
  ['Chase: A $42.17 debit card transaction to STARBUCKS #123 on 12/07/2026 exceeded your $25.00 alert limit.',
    42.17, 'STARBUCKS #123', null],
  ['You made a $15.99 transaction with SPOTIFY USA', 15.99, 'SPOTIFY USA', null],
  ["You've spent £23.50 at TESCO STORES", 23.5, 'TESCO STORES', null],
  ['Rs 3000 withdrawn from ATM at MG ROAD BLR on 07-12-26. Avl bal Rs 10,000', 3000, 'MG ROAD BLR', null],
  ['INR 2,500.00 debited from your account XX5678 for Electricity Bill Payment. Avl Bal INR 12,000.00',
    2500, 'Electricity Bill Payment', null],
  ['Dear Customer, Rs 500.00 has been debited from account **1234 to account **9876 on 07-12-26. UPI Ref 112233445566',
    500, null, '112233445566'],
];

for (const [text, amount, merchant, ref] of debits) {
  test(`debit: ${text.slice(0, 50)}`, () => {
    const r = parseDebitMessage(text);
    assert.equal(r.ok, true, r.reason);
    assert.equal(r.amount, amount);
    assert.equal(r.merchant, merchant);
    assert.equal(r.ref, ref);
  });
}

const skipped = [
  'INR 2,000.00 credited to your A/c XX1234 on 07-12-26 by NEFT from ACME CORP. Avl Bal INR 25,456.78',
  'Your OTP for transaction of Rs 500 at AMAZON is 123456. Do not share it with anyone.',
  'Your autopay of Rs 199 for Netflix will be debited on 10-12-26.',
  'Refund of Rs 299.00 has been credited to your card for MYNTRA.',
  'Your transaction of $50.00 at BEST BUY was declined.',
  'Hi! Your appointment is confirmed for tomorrow.',
];

for (const text of skipped) {
  test(`skipped: ${text.slice(0, 50)}`, () => {
    const r = parseDebitMessage(text);
    assert.equal(r.ok, false);
    assert.ok(r.reason);
  });
}
