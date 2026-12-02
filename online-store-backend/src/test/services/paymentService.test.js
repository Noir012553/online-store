const { expect } = require('chai');
const paymentService = require('../../services/paymentService');

describe('PaymentService PayPal capture reconciliation', () => {
  const payment = { providerAmount: 12.34, providerCurrency: 'USD' };
  const response = {
    status: 'COMPLETED',
    purchase_units: [{
      reference_id: 'order-1',
      custom_id: 'order-1',
      payments: {
        captures: [{
          id: 'capture-1',
          status: 'COMPLETED',
          amount: { value: '12.34', currency_code: 'USD' },
        }],
      },
    }],
  };

  it('accepts a completed capture with matching order, amount, and currency', () => {
    const details = paymentService.getPayPalCaptureDetails(response, payment, 'order-1');

    expect(details.valid).to.equal(true);
    expect(details.purchaseUnitMatched).to.equal(true);
    expect(details.completedCaptureFound).to.equal(true);
    expect(details.amountMatches).to.equal(true);
    expect(details.currencyMatches).to.equal(true);
  });

  it('reports mismatched amount and currency without accepting the capture', () => {
    const mismatchedResponse = structuredClone(response);
    mismatchedResponse.purchase_units[0].payments.captures[0].amount = {
      value: '12.35',
      currency_code: 'EUR',
    };

    const details = paymentService.getPayPalCaptureDetails(mismatchedResponse, payment, 'order-1');

    expect(details.valid).to.equal(false);
    expect(details.amountMatches).to.equal(false);
    expect(details.currencyMatches).to.equal(false);
  });
});
