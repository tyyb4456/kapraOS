import { useState } from 'react';
import { Minus, Plus } from 'lucide-react';

type Payment = 'cash' | 'part' | 'udhaar';

const LAWN = { name: 'Lawn, Sky Blue', rate: 1200, cost: 850, stock: 6.5 };
const KURTA = { name: 'Embroidered kurta, Maroon', rate: 4850, cost: 3600, stock: 9 };
const PART_CASH = 3000;
/** The shop before this bill. With the opening quantities the day closes on the figures shown lower down the page. */
const BEFORE = { khata: 4200, sale: 78550, profit: 17625 };

const payments: { id: Payment; label: string }[] = [
  { id: 'cash', label: 'Cash' },
  { id: 'part', label: 'Kuch cash' },
  { id: 'udhaar', label: 'Udhaar' },
];

const rs = (value: number) => `Rs ${Math.round(value).toLocaleString('en-PK')}`;

function Stepper({
  label,
  value,
  unit,
  step,
  min,
  max,
  onChange,
}: {
  label: string;
  value: number;
  unit: string;
  step: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
}) {
  return (
    <div className="ld-stepper" role="group" aria-label={label}>
      <button type="button" aria-label="Kam karo" disabled={value <= min} onClick={() => onChange(value - step)}>
        <Minus />
      </button>
      <output>
        {value} {unit}
      </output>
      <button type="button" aria-label="Barhao" disabled={value >= max} onClick={() => onChange(value + step)}>
        <Plus />
      </button>
    </div>
  );
}

/** A working sample bill. Every change shows what KapraOS writes to stock, khata and the day's figures. */
export function BillDemo() {
  const [lawn, setLawn] = useState(2.5);
  const [kurta, setKurta] = useState(1);
  const [payment, setPayment] = useState<Payment>('udhaar');

  const total = lawn * LAWN.rate + kurta * KURTA.rate;
  const profit = lawn * (LAWN.rate - LAWN.cost) + kurta * (KURTA.rate - KURTA.cost);
  const cash = payment === 'cash' ? total : payment === 'part' ? PART_CASH : 0;

  const books = [
    {
      title: 'Stock',
      rows: [
        { label: LAWN.name, before: `${LAWN.stock} m`, after: `${LAWN.stock - lawn} m` },
        { label: KURTA.name, before: `${KURTA.stock} pc`, after: `${KURTA.stock - kurta} pc` },
      ],
    },
    {
      title: 'Khata',
      rows: [{ label: 'Ayesha Bibi ka baqaya', before: rs(BEFORE.khata), after: rs(BEFORE.khata + total - cash) }],
    },
    {
      title: 'Aaj ka hisaab',
      rows: [
        { label: 'Sale', before: rs(BEFORE.sale), after: rs(BEFORE.sale + total) },
        { label: 'Net profit', before: rs(BEFORE.profit), after: rs(BEFORE.profit + profit) },
      ],
    },
  ];

  return (
    <div className="ld-demo">
      <section className="ld-bill" aria-label="Namoona bill">
        <header>
          <h2>Bill #1042</h2>
          <p>Ayesha Bibi</p>
        </header>

        <ul>
          <li>
            <div>
              <strong>{LAWN.name}</strong>
              <span>{rs(LAWN.rate)} per meter</span>
            </div>
            <Stepper label={LAWN.name} value={lawn} unit="m" step={0.5} min={0.5} max={LAWN.stock} onChange={setLawn} />
            <b>{rs(lawn * LAWN.rate)}</b>
          </li>
          <li>
            <div>
              <strong>{KURTA.name}</strong>
              <span>{rs(KURTA.rate)} per piece</span>
            </div>
            <Stepper label={KURTA.name} value={kurta} unit="pc" step={1} min={1} max={KURTA.stock} onChange={setKurta} />
            <b>{rs(kurta * KURTA.rate)}</b>
          </li>
        </ul>

        <fieldset className="ld-pay">
          <legend>Payment</legend>
          {payments.map(({ id, label }) => (
            <label key={id}>
              <input type="radio" name="payment" checked={payment === id} onChange={() => setPayment(id)} />
              <span>{label}</span>
            </label>
          ))}
        </fieldset>

        <dl>
          <div>
            <dt>Cash mila</dt>
            <dd>{rs(cash)}</dd>
          </div>
          <div>
            <dt>Udhaar</dt>
            <dd>{rs(total - cash)}</dd>
          </div>
          <div className="ld-total">
            <dt>Total</dt>
            <dd>{rs(total)}</dd>
          </div>
        </dl>
      </section>

      <div className="ld-books">
        <table aria-live="polite" aria-label="Is bill se kya badla">
          <thead>
            <tr>
              <th scope="col">Is bill se kya badla</th>
              <th scope="col">Pehle</th>
              <th scope="col">Ab</th>
            </tr>
          </thead>
          {books.map((book) => (
            <tbody key={book.title}>
              <tr>
                <th scope="rowgroup" colSpan={3}>
                  {book.title}
                </th>
              </tr>
              {book.rows.map((row) => (
                <tr key={row.label}>
                  <th scope="row">{row.label}</th>
                  <td>{row.before}</td>
                  <td>
                    {/* The key restarts the highlight, so the eye lands on what just changed. */}
                    <mark key={row.after}>{row.after}</mark>
                  </td>
                </tr>
              ))}
            </tbody>
          ))}
        </table>
        <p>Namoona hai. Meter ya payment badal kar dekho.</p>
      </div>
    </div>
  );
}
