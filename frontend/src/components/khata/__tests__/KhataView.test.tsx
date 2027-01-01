import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { KhataView } from '../KhataView.tsx';
import type { KhataEntry } from '../../../types/index.ts';

vi.mock('../../../lib/api/payments.ts', () => ({ voidPayment: vi.fn() }));

const entry = (
  id: string,
  entry_type: KhataEntry['entry_type'],
  debit: number,
  credit: number,
  balance_after: number,
): KhataEntry => ({
  id, entry_type, debit, credit, balance_after,
  party_id: 'p1', party_name: '', entry_date: '2027-01-01T08:00:00Z',
});

const show = (kind: 'customer' | 'supplier', balance: number, entries: KhataEntry[]) =>
  render(
    <MemoryRouter>
      <KhataView
        kind={kind}
        partyId="p1"
        loadParty={async () => ({ name: 'Ali', current_balance: balance })}
        loadEntries={async () => entries}
        recordPayment={vi.fn()}
      />
    </MemoryRouter>,
  );

const rows = () => screen.getAllByRole('row').slice(1).map((row) => row.textContent);

describe('KhataView', () => {
  it('shows bills as plus, payments as minus, and what was left after each', async () => {
    show('customer', 1800, [
      entry('a', 'sale', 1200, 0, 1200),
      entry('b', 'payment', 0, 600, 600),
      entry('c', 'sale', 1200, 0, 1800),
    ]);
    await screen.findByText('Ali owes you');
    const [newest, payment] = rows();
    expect(newest).toMatch(/Bought on bill.*\+ Rs. 1,200.*Rs. 1,800 left/);
    expect(payment).toMatch(/Paid you.*− Rs. 600.*Rs. 600 left/);
    expect(screen.getByText('Total bills: Rs. 2,400')).toBeTruthy();
    expect(screen.getByText('Paid you: Rs. 600')).toBeTruthy();
  });

  it('reads the right way round for a supplier, and names an advance', async () => {
    show('supplier', -200, [
      entry('a', 'purchase', 0, 1000, 1000),
      entry('b', 'return', 200, 0, 800),
      entry('c', 'payment', 1000, 0, -200),
    ]);
    await screen.findByText('Total bills: Rs. 1,000');
    const [payment, back, bill] = rows();
    expect(payment).toMatch(/You paid.*− Rs. 1,000.*Rs. 200 advance/);
    expect(back).toMatch(/You returned goods.*− Rs. 200/);
    expect(bill).toMatch(/You bought.*\+ Rs. 1,000/);
    expect(screen.getByText('Returned: Rs. 200')).toBeTruthy();
  });

  it('says a cash refund did not change the khata', async () => {
    show('customer', 1200, [
      entry('a', 'sale', 1200, 0, 1200),
      entry('b', 'return', 0, 0, 1200),
    ]);
    await screen.findByText('Ali owes you');
    expect(rows()[0]).toMatch(/Returned goods.*No change.*Rs. 1,200 left/);
  });

  it('hides the totals when they do not explain the balance', async () => {
    show('customer', 999, [entry('a', 'sale', 1200, 0, 1200)]);
    await screen.findByText('Ali owes you');
    expect(screen.queryByText(/Total bills/)).toBeNull();
  });
});
