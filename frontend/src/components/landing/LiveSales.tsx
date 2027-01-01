/** Sale so far at each hour, 11 am to 9 pm. Ends on the same total as the rest of the page. */
const hourly = [4850, 9200, 17400, 21100, 26800, 38500, 44900, 58200, 69700, 78550, 86400];
const WIDTH = 320;
const HEIGHT = 84;
const points = hourly.map((value, i) => [
  (i / (hourly.length - 1)) * (WIDTH - 8) + 4,
  HEIGHT - (value / 86400) * (HEIGHT - 8) - 2,
]);
const line = points.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
const [endX, endY] = points[points.length - 1];

/** The card over the hero photo: a sample day, as the dashboard would show it. */
export function LiveSales() {
  return (
    <figure className="ld-live">
      <figcaption>
        <span>Aaj ki sale</span>
        <span>Namoona</span>
      </figcaption>
      <strong>Rs 86,400</strong>
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-label="Sale subah 11 baje se raat 9 baje tak barhti hui">
        <defs>
          <linearGradient id="ld-live-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#2f6bff" stopOpacity="0.55" />
            <stop offset="1" stopColor="#2f6bff" stopOpacity="0" />
          </linearGradient>
        </defs>
        <polygon points={`4,${HEIGHT} ${line} ${endX},${HEIGHT}`} fill="url(#ld-live-fill)" />
        <polyline points={line} fill="none" stroke="#5c8bff" strokeWidth="2" strokeLinejoin="round" />
        <circle cx={endX} cy={endY} r="4" fill="#5c8bff" />
      </svg>
      <div className="ld-live-hours" aria-hidden="true">
        <span>11 am</span>
        <span>2 pm</span>
        <span>6 pm</span>
        <span>9 pm</span>
      </div>
      <dl>
        <div>
          <dt>Net profit</dt>
          <dd>Rs 19,750</dd>
        </div>
        <div>
          <dt>Bills</dt>
          <dd>23</dd>
        </div>
      </dl>
    </figure>
  );
}
