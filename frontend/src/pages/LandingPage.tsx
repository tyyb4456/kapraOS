import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Menu, Store, X } from 'lucide-react';
import '@fontsource-variable/instrument-sans/wght.css';
import '@fontsource/instrument-serif/latin-400-italic.css';
import '../components/landing/landing-page.css';
import { useAuth } from '../context/AuthContext.tsx';
import { ThemeToggle } from '../components/ui/ThemeToggle.tsx';
import { BillDemo } from '../components/landing/BillDemo.tsx';
import { LiveSales } from '../components/landing/LiveSales.tsx';

const navItems = [
  { label: 'Stock', href: '#stock' },
  { label: 'Khata', href: '#khata' },
  { label: 'Hisaab', href: '#hisaab' },
  { label: 'AI Munshi', href: '#ai' },
];

const facts = [
  { title: 'Stock', desc: 'Har color ka alag, meter ya piece mein' },
  { title: 'Khata', desc: 'Udhaar bill ke saath hi likha jata hai' },
  { title: 'Profit', desc: 'Laagat aur kharcha nikaal kar' },
];

const stock = [
  { item: 'Lawn', color: 'Sky Blue', left: '4 m', alert: '10 m', state: 'Kam hai', low: true },
  { item: 'Lawn', color: 'Maroon', left: '12 m', alert: '10 m', state: 'Theek' },
  { item: 'Khaddar', color: 'Charcoal', left: '46.5 m', alert: '15 m', state: 'Theek' },
  { item: 'Cotton latha', color: 'Off-white', left: '0 m', alert: '20 m', state: 'Khatam', low: true },
  { item: 'Embroidered kurta', color: 'Maroon', left: '8 pc', alert: '3 pc', state: 'Theek' },
];

const ledger = [
  { date: '12 Feb', label: 'Lawn 3pc, udhaar', amount: '6,200', balance: '6,200' },
  { date: '18 Feb', label: 'Payment mili', amount: '-2,000', balance: '4,200', paid: true },
  { date: '24 Feb', label: 'Bill #1042, udhaar', amount: '7,850', balance: '12,050' },
];

const dayClose = [
  { label: 'Sale, 23 bills', amount: '86,400' },
  { label: 'Maal ki laagat', amount: '-62,450' },
  { label: 'Kharcha, chai aur bijli', amount: '-4,200' },
];

const more = [
  { title: 'Purchase aur supplier khata', desc: 'Maal aate hi stock barhta hai, aur supplier ka baqaya saath likha jata hai.' },
  { title: 'Wapsi', desc: 'Sale ya purchase wapas ho to stock, khata aur profit teeno theek ho jate hain.' },
  { title: 'Receipt', desc: 'Har bill ki receipt thermal printer par, customer ke naam ke saath.' },
  { title: 'Udhaar ki hadd', desc: 'Customer ki limit rakho. Bill us se upar jaye to pehle hi bata deta hai.' },
  { title: 'Staff ka alag login', desc: 'Salesman bill bana sakta hai. Profit aur reports sirf malik dekhta hai.' },
  { title: 'PDF reports', desc: 'Kisi bhi tareekh ka hisaab nikalo, print karo ya accountant ko bhej do.' },
];

const questions = [
  { ask: 'Aaj kitni sale hui?', answer: 'Aaj 23 bills bane, total Rs\u00a086,400. Net profit Rs\u00a019,750 raha.' },
  { ask: 'Lawn mein kya khatam ho raha hai?', answer: 'Lawn Sky Blue sirf 4 m bacha hai, alert 10 m par tha. Maroon 12 m par hai.' },
  { ask: 'Ayesha Bibi ka udhaar kitna hai?', answer: 'Ayesha Bibi ka baqaya Rs\u00a012,050 hai. Aakhri udhaar 24 Feb ko, Rs\u00a07,850 ka.' },
];

function Brand() {
  return (
    <Link to="/" className="ld-brand">
      <span aria-hidden="true">
        <Store />
      </span>
      KapraOS
    </Link>
  );
}

function AuthLinks() {
  const { isAuthenticated, user } = useAuth();
  if (isAuthenticated) {
    const name = user?.fullName?.split(' ')[0];
    return (
      <>
        {name && <span className="ld-salaam">Salaam, {name}</span>}
        <Link to="/dashboard" className="ld-btn ld-btn-line">
          Open Dashboard
        </Link>
      </>
    );
  }
  return (
    <>
      <Link to="/login" className="ld-link">
        Sign in
      </Link>
      <Link to="/signup" className="ld-btn ld-btn-line">
        Free account banao
      </Link>
    </>
  );
}

function Header() {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  return (
    <header className="ld-header">
      <div className="ld-wrap ld-header-row">
        <Brand />
        <nav aria-label="Primary" className="ld-nav">
          {navItems.map(({ label, href }) => (
            <a key={href} href={href}>
              {label}
            </a>
          ))}
        </nav>
        <div className="ld-header-end">
          <ThemeToggle className="ld-theme" />
          <div className="ld-auth">
            <AuthLinks />
          </div>
          <button
            type="button"
            className="ld-menu-btn"
            onClick={() => setOpen((value) => !value)}
            aria-label={open ? 'Close menu' : 'Open menu'}
            aria-expanded={open}
            aria-controls="mobile-menu"
          >
            {open ? <X /> : <Menu />}
          </button>
        </div>
      </div>
      {open && (
        <div id="mobile-menu" className="ld-wrap ld-menu">
          <nav aria-label="Mobile">
            {navItems.map(({ label, href }) => (
              <a key={href} href={href} onClick={() => setOpen(false)}>
                {label}
              </a>
            ))}
          </nav>
          <div className="ld-menu-auth">
            <AuthLinks />
          </div>
        </div>
      )}
    </header>
  );
}

function Munshi() {
  const { isAuthenticated } = useAuth();
  const [picked, setPicked] = useState(0);
  return (
    <section id="ai" className="ld-band ld-charcoal">
      <div className="ld-wrap ld-ai">
        <div>
          <h2>Jo jaanna ho, AI Munshi se pooch lo.</h2>
          <p className="ld-lead">Sawal apni zubaan mein likho ya bolo. Jawab aapke apne stock, sale aur khate se aata hai.</p>
          <Link to={isAuthenticated ? '/ai-chat' : '/signup'} className="ld-link">
            AI Munshi se poocho
          </Link>
        </div>
        <div className="ld-ask">
          <div role="group" aria-label="Namoona sawal">
            {questions.map(({ ask }, i) => (
              <button key={ask} type="button" aria-pressed={i === picked} onClick={() => setPicked(i)}>
                {ask}
              </button>
            ))}
          </div>
          <p aria-live="polite">{questions[picked].answer}</p>
        </div>
      </div>
    </section>
  );
}

export function LandingPage() {
  const { isAuthenticated } = useAuth();
  const start = isAuthenticated ? '/dashboard' : '/signup';
  const startLabel = isAuthenticated ? 'Open Dashboard' : 'Free account banao';

  return (
    <div className="ld">
      {!isAuthenticated && (
        <Link to="/signup" className="ld-notice">
          Account free hai, credit card nahi chahiye
        </Link>
      )}
      <Header />
      <main>
        <section className="ld-hero">
          <img src="/pexels-arina-dmitrieva-66352626-14440412.webp" alt="" width={1200} height={1812} />
          <div className="ld-wrap">
            <div className="ld-hero-copy">
              <h1>
                Ek bill banao. <br />
                Stock, khata aur profit <em>khud update.</em>
              </h1>
              <p>
                KapraOS kapre ki dukaan ka POS hai. Meter ho ya piece, cash ho ya udhaar, hisaab ek hi baar likhna parta
                hai.
              </p>
              <div className="ld-actions">
                <Link to={start} className="ld-btn ld-btn-blue">
                  {startLabel}
                </Link>
                <a href="#demo" className="ld-btn ld-btn-line">
                  Bill bana kar dekho
                </a>
              </div>
            </div>
            <dl className="ld-facts">
              {facts.map(({ title, desc }) => (
                <div key={title}>
                  <dt>{title}</dt>
                  <dd>{desc}</dd>
                </div>
              ))}
            </dl>
            <LiveSales />
          </div>
        </section>

        <section id="demo" className="ld-wrap ld-section">
          <h2>
            Meter badlo, <em>hisaab</em> dekho.
          </h2>
          <BillDemo />
        </section>

        <section id="stock" className="ld-wrap ld-section ld-stock ld-joined">
          <div>
            <h2>Har color ka stock alag gina jata hai.</h2>
            <p className="ld-lead">
              Customer ke saamne godown nahi jaana parta. Har color ka apna stock aur apna alert hai, aur jo kam ho raha
              ho wo pehle dikhta hai.
            </p>
          </div>
          <div className="ld-scroll">
            <table className="ld-table">
              <caption className="sr-only">Namoona stock</caption>
              <thead>
                <tr>
                  <th scope="col">Maal</th>
                  <th scope="col">Color</th>
                  <th scope="col">Bacha</th>
                  <th scope="col">Alert</th>
                  <th scope="col">Haalat</th>
                </tr>
              </thead>
              <tbody>
                {stock.map((row) => (
                  <tr key={row.item + row.color} data-low={row.low}>
                    <th scope="row">{row.item}</th>
                    <td>{row.color}</td>
                    <td>{row.left}</td>
                    <td>{row.alert}</td>
                    <td>{row.state}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <div className="ld-band">
          <div className="ld-wrap ld-pair">
            <section id="khata">
              <h2>Udhaar yaad nahi rakhna parta.</h2>
              <p className="ld-lead">Udhaar bill bante hi customer ke khate mein chadh jata hai. Payment aaye to baqaya kam.</p>
              <table className="ld-sheet">
                <caption>
                  Ayesha Bibi <span>Baqaya Rs 12,050</span>
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Tareekh</th>
                    <th scope="col">Tafseel</th>
                    <th scope="col">Raqam</th>
                    <th scope="col">Baqaya</th>
                  </tr>
                </thead>
                <tbody>
                  {ledger.map((row) => (
                    <tr key={row.date} data-paid={row.paid}>
                      <td>{row.date}</td>
                      <td>{row.label}</td>
                      <td>{row.amount}</td>
                      <td>{row.balance}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>

            <section id="hisaab">
              <h2>Shaam ko profit tayyar milta hai.</h2>
              <p className="ld-lead">Sirf sale nahi. Maal ki laagat aur kharcha nikaal kar jo bacha, wo dikhta hai.</p>
              <table className="ld-sheet">
                <caption>
                  Aaj ka hisaab <span>24 Feb</span>
                </caption>
                <tbody>
                  {dayClose.map((row) => (
                    <tr key={row.label}>
                      <th scope="row">{row.label}</th>
                      <td>{row.amount}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <th scope="row">Net profit</th>
                    <td>Rs 19,750</td>
                  </tr>
                </tfoot>
              </table>
            </section>
          </div>
        </div>

        <section className="ld-wrap ld-section ld-more">
          <h2>Dukaan ke baqi kaam bhi yahin.</h2>
          <dl>
            {more.map(({ title, desc }) => (
              <div key={title}>
                <dt>{title}</dt>
                <dd>{desc}</dd>
              </div>
            ))}
          </dl>
        </section>

        <Munshi />

        <section className="ld-close">
          <div className="ld-wrap">
            <h2>{isAuthenticated ? 'Dashboard tayyar hai.' : 'Aaj ka pehla bill KapraOS par banao.'}</h2>
            <p>Mobile, tablet aur computer, teeno par chalta hai.</p>
            <Link to={start} className="ld-btn ld-btn-blue">
              {startLabel}
            </Link>
          </div>
        </section>
      </main>

      <footer className="ld-charcoal">
        <div className="ld-wrap ld-footer">
        <Brand />
        <nav aria-label="Footer">
          {navItems.map(({ label, href }) => (
            <a key={href} href={href}>
              {label}
            </a>
          ))}
        </nav>
        <p>© {new Date().getFullYear()} KapraOS</p>
        </div>
      </footer>
    </div>
  );
}

export default LandingPage;
