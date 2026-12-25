import { buildReceiptHtml } from './receipt.html';

const base = {
  restaurantName: 'Bar',
  currency: 'EUR',
  branch: {
    name: 'Centro',
    address: null,
    phone: null,
    gstNumber: null,
    taxRegime: 'ES_IVA' as const,
    taxMode: 'INCLUSIVE' as const,
    taxLabel: null,
    taxId: 'B12345678',
  },
  order: {
    orderNumber: '1',
    type: 'TAKEAWAY',
    createdAt: new Date('2026-10-18T10:00:00Z'),
    table: null,
    customer: null,
    subtotal: 11,
    discountAmount: 0,
    taxAmount: 1,
    tipAmount: 0,
    loyaltyPointsRedeemed: 0,
    loyaltyDiscountAmount: 0,
    totalAmount: 11,
    items: [
      {
        nameSnapshot: 'Paella',
        quantity: 1,
        unitPriceSnapshot: 11,
        lineTotal: 11,
        taxRateSnapshot: 10,
        modifiers: [],
      },
    ],
    payments: [{ method: 'CARD', amount: 11 }],
  },
};
const verifactu = {
  url: 'https://prewww2.aeat.es/wlpl/TIKE-CONT/ValidarQR?nif=B12345678&numserie=T1-000001&fecha=18-10-2026&importe=11.00',
  heading: 'QR tributario:',
  legend: 'Factura verificable en la sede electrónica de la AEAT',
  short: 'VERI*FACTU',
  invoiceNumber: 'T1-000001',
};

describe('receipt HTML with VERI*FACTU', () => {
  it('prints reais and the restaurant local time on an HTML bill', () => {
    const restaurant = {
      ...base,
      currency: 'BRL',
      locale: 'pt-BR',
      timeZone: 'America/Sao_Paulo',
    };
    const html = buildReceiptHtml(restaurant);
    expect(html).toMatch(/R\$\s11,00/);
    expect(html).toContain(
      base.order.createdAt.toLocaleString(restaurant.locale, {
        timeZone: restaurant.timeZone,
      }),
    );
  });

  it('draws an inline 35 mm QR with the legends on a paid receipt', () => {
    const html = buildReceiptHtml({
      ...base,
      order: { ...base.order, verifactu },
    });
    expect(html).toContain('Factura simplificada T1-000001');
    expect(html).toContain('QR tributario:');
    expect(html).toContain('<svg');
    expect(html).toContain('width="35mm"');
    expect(html).toContain('VERI*FACTU');
  });
  it('omits it without an invoice and on a provisional bill', () => {
    expect(buildReceiptHtml(base)).not.toContain('QR tributario');
    expect(
      buildReceiptHtml({
        ...base,
        order: { ...base.order, verifactu, isProvisional: true },
      }),
    ).not.toContain('QR tributario');
  });
});

describe('receipt HTML with the KassenSichV TSE block', () => {
  const tse = {
    qrCodeData:
      'V0;TSE-E2E-SERIAL-001;1189;1071;_Z_1;2026-12-21T18:30:00.000Z;2026-12-21T18:30:05.000Z;5,60;3,80;v3;TSS;DE-BER-000;AAF;',
    receiptIdentification: '#2026-12-21-183005',
    tseSerial: 'TSE-E2E-SERIAL-001',
    transactionNumber: '1189',
    signatureCounter: '1071',
  };

  it('prints the QR and the auditor rows on a paid receipt', () => {
    const html = buildReceiptHtml({
      ...base,
      order: { ...base.order, tse },
    });
    expect(html).toContain('KassenSichV');
    expect(html).toContain('TSE-E2E-SERIAL-001');
    expect(html).toContain('1189');
    expect(html).toContain('1071');
    expect(html).toContain('#2026-12-21-183005');
    expect(html).toContain('<svg');
    expect(html).toContain('width="35mm"');
  });

  it('omits it on a provisional bill and without TSE data', () => {
    expect(buildReceiptHtml(base)).not.toContain('KassenSichV');
    expect(
      buildReceiptHtml({
        ...base,
        order: { ...base.order, tse, isProvisional: true },
      }),
    ).not.toContain('KassenSichV');
  });
});
