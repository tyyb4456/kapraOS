import { useState } from 'react';
import { flushSync } from 'react-dom';
import { getSale } from '../../lib/api/sales.ts';
import { getShopSettings } from '../../lib/api/shops.ts';
import type { SaleDetail, ShopSettings } from '../../types/index.ts';
import { SaleReceipt } from './SaleReceipt.tsx';

/** Print a sale's receipt. Render `receipt` anywhere in the page. */
export function usePrintReceipt() {
  const [data, setData] = useState<{ sale: SaleDetail; shop: ShopSettings } | null>(null);
  const [printingId, setPrintingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const printReceipt = async (saleId: string) => {
    setPrintingId(saleId);
    setError(null);
    try {
      const [sale, shop] = await Promise.all([getSale(saleId), getShopSettings()]);
      // The receipt must be in the page before the print window copies it, and
      // gone afterwards so that a normal Ctrl+P prints the page again.
      flushSync(() => setData({ sale, shop }));
      window.addEventListener('afterprint', () => setData(null), { once: true });
      window.print();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not print the receipt');
    } finally {
      setPrintingId(null);
    }
  };

  return { printReceipt, printingId, error, receipt: data && <SaleReceipt {...data} /> };
}
