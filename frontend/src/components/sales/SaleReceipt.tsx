import { createPortal } from 'react-dom';
import { formatCurrency, formatDate, formatQuantity, roundMoney } from '../../lib/formatters.ts';
import type { SaleDetail, ShopSettings } from '../../types/index.ts';

const num = (value: number | string | null | undefined) => Number(value ?? 0) || 0;

function Row({ label, value, strong }: { label: string; value: number; strong?: boolean }) {
  return (
    <div className={`receipt-row${strong ? ' receipt-strong' : ''}`}>
      <span>{label}</span>
      <span>{formatCurrency(value)}</span>
    </div>
  );
}

/** The paper receipt. Invisible on screen; print rules are in index.css. */
export function SaleReceipt({ sale, shop }: { sale: SaleDetail; shop: ShopSettings }) {
  const discount = num(sale.discount);
  const returned = num(sale.returned_total);
  const paid = num(sale.paid_amount);
  const unpaidAtCounter = Math.max(0, roundMoney(num(sale.total) - returned - paid));
  const remaining = num(sale.khata_due ?? unpaidAtCounter);
  const paidLater = Math.max(0, roundMoney(unpaidAtCounter - remaining));

  return createPortal(
    <section className="print-sheet print-receipt" aria-hidden="true">
      <header>
        <h1>{shop.name}</h1>
        {shop.address && <p>{shop.address}</p>}
        {shop.phone && <p>{shop.phone}</p>}
      </header>

      <div className="receipt-block">
        <p>Bill: {sale.invoice_number ?? '—'}</p>
        <p>{formatDate(sale.created_at, true)}</p>
        <p>Customer: {sale.customer_name ?? 'Walk-in'}</p>
      </div>

      <div className="receipt-block">
        {sale.items.map((item) => (
          <div key={item.id} className="receipt-item">
            <p>{item.product_name ?? 'Item'}</p>
            <div className="receipt-row">
              <span>
                {formatQuantity(num(item.quantity), item.unit)} x {formatCurrency(num(item.unit_price))}
              </span>
              <span>{formatCurrency(num(item.total))}</span>
            </div>
            {num(item.discount) > 0 && <p>Discount given: {formatCurrency(num(item.discount))}</p>}
          </div>
        ))}
      </div>

      <div className="receipt-block">
        {discount > 0 && (
          <>
            <Row label="Subtotal" value={num(sale.subtotal)} />
            <Row label="Bill discount" value={-discount} />
          </>
        )}
        <Row label="Total" value={num(sale.total)} strong />
        {returned > 0 && <Row label="Returned" value={-returned} />}
        <Row label="Paid" value={paid} />
        {paidLater > 0 && <Row label="Paid later (khata)" value={paidLater} />}
        {remaining > 0 && <Row label="Remaining (khata)" value={remaining} strong />}
      </div>

      <footer className="receipt-block">
        <p>Shukriya! Thank you for shopping with us.</p>
      </footer>
    </section>,
    document.body,
  );
}
