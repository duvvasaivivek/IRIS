import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './style.css';

const percentage = value => value == null ? '—' : new Intl.NumberFormat('en', { style: 'percent', maximumFractionDigits: 1 }).format(value);
const dateLabel = value => value ? new Intl.DateTimeFormat('en-GB', {
  day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC',
}).format(new Date(value)) : '—';
const runTime = value => new Intl.DateTimeFormat('en-GB', {
  day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit', timeZone: 'UTC',
}).format(new Date(value)) + ' UTC';
const runProgress = {
  evidence: 'Checking source passages.',
  positions: 'The three agents are forming their positions.',
  rebuttals: 'The agents are reviewing each other’s arguments.',
  judging: 'The judge is weighing the debate.',
  saving: 'Saving the forecast snapshot.',
};

const paths = {
  research: 'M3 17l5-5 4 3 7-8 M15 7h4v4', evidence: 'M5 3h10l4 4v14H5z M14 3v5h5 M8 12h8 M8 16h6',
  portfolio: 'M12 3a9 9 0 109 9h-9z M15 2v7h7a8 8 0 00-7-7z',
  shock: 'M13 2L5 13h6l-1 9 9-12h-6z', arrow: 'M4 12h15m-6-6l6 6-6 6',
  play: 'M8 5l11 7-11 7z', download: 'M12 3v12m-5-5l5 5 5-5M5 17v4h14v-4', chevron: 'M6 9l6 6 6-6',
  external: 'M7 17L17 7M7 7h10v10', clock: 'M12 7v5l3 2 M21 12a9 9 0 11-18 0 9 9 0 0118 0',
  close: 'M5 5l14 14M19 5L5 19', menu: 'M4 6h16M4 12h16M4 18h16', check: 'M4 12l5 5L20 6',
};
function Icon({ name, size = 18 }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor"
    strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round"><path d={paths[name]} /></svg>;
}
function IrisMark() {
  return <svg viewBox="0 0 44 44" width="40" height="40" aria-hidden="true">
    <circle cx="22" cy="22" r="20" fill="none" stroke="currentColor" strokeWidth="1.2" />
    <ellipse cx="22" cy="22" rx="19" ry="8" fill="none" stroke="currentColor" strokeWidth="1.2" transform="rotate(-45 22 22)" />
    <ellipse cx="22" cy="22" rx="19" ry="8" fill="none" stroke="currentColor" strokeWidth="1.2" transform="rotate(45 22 22)" />
    <circle cx="22" cy="22" r="4" fill="currentColor" />
  </svg>;
}

async function api(path, data, headers = {}) {
  const response = await fetch('/api' + path, data === undefined ? undefined : {
    method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(data),
  });
  const value = await response.json();
  if (!response.ok) throw new Error(value.error || 'Request failed.');
  return value;
}

const pages = [
  { label: 'Research desk', key: 'research', icon: 'research' },
  { label: 'Evidence', key: 'evidence', icon: 'evidence' },
  { label: 'Paper portfolio', key: 'portfolio', icon: 'portfolio' },
  { label: 'Market Shock', key: 'shock', icon: 'shock' },
];

function Sidebar({ tab, setTab, state, open, setOpen }) {
  return <aside id="workspace-navigation" className={'sidebar' + (open ? ' sidebar-open' : '')}>
    <div className="brand"><IrisMark /><div><strong>IRIS<span>.</span></strong><small>RESEARCH TERMINAL</small></div></div>
    <div className="navigation">
      <div className="rail-label">WORKSPACE</div>
      <nav aria-label="Workspace">{pages.map(page =>
        <button key={page.key} className={tab === page.key ? 'nav-active' : ''} aria-current={tab === page.key ? 'page' : undefined}
          onClick={() => { setTab(page.key); setOpen(false); }}>
          <Icon name={page.icon} /><span>{page.label}</span>{tab === page.key && <span className="nav-dot" />}
        </button>)}</nav>
    </div>
    <div className="rail-bottom">
      <div className="market-status"><span className="indicator" /><div><strong>Market frozen</strong>
        <div>{dateLabel(state?.manifest.cutoff)}</div></div></div>
      <div className="rail-footer">PAPER RESEARCH ONLY</div>
    </div>
  </aside>;
}

function PriceChart({ prices, company, benchmark }) {
  const [focus, setFocus] = useState(null);
  const grouped = new Map();
  for (const row of prices) {
    if (row.company !== company && row.company !== benchmark) continue;
    if (!grouped.has(row.observedAt)) grouped.set(row.observedAt, {});
    grouped.get(row.observedAt)[row.company] = row.close;
  }
  const aligned = [...grouped.entries()].filter(([, values]) => values[company] && values[benchmark]);
  if (aligned.length < 2) return <div className="empty">Two shared observations are needed for a comparison.</div>;
  const first = aligned[0][1];
  const normalized = aligned.map(([date, values]) => ({
    date, company: 100 * values[company] / first[company], index: 100 * values[benchmark] / first[benchmark],
  }));
  const low = Math.floor(Math.min(...normalized.flatMap(point => [point.company, point.index])) / 5) * 5;
  const high = Math.max(low + 5, Math.ceil(Math.max(...normalized.flatMap(point => [point.company, point.index])) / 5) * 5);
  const x = index => 45 + 655 * index / (normalized.length - 1);
  const y = value => 17 + 158 * (high - value) / (high - low);
  const points = key => normalized.map((point, index) => x(index) + ',' + y(point[key])).join(' ');
  const series = points('company');
  const ticks = Array.from({ length: 5 }, (_, i) => high - i * (high - low) / 4);
  const active = Math.min(focus ?? normalized.length - 1, normalized.length - 1);
  const point = normalized[active];
  const dates = [...new Set([0, Math.floor((normalized.length - 1) / 2), normalized.length - 1])];
  return <div className="chart">
    <div className="chart-meta"><div className="legend"><span><i />{company}</span><span><i />{benchmark}</span></div>
      <span>{dateLabel(point.date)} · {point.company.toFixed(1)} / {point.index.toFixed(1)}</span></div>
    <svg viewBox="0 0 721 209" role="img" aria-label="Company and benchmark prices, rebased to 100"
      onPointerMove={event => {
        const bounds = event.currentTarget.getBoundingClientRect();
        const ratio = ((event.clientX - bounds.left) / bounds.width * 721 - 45) / 655;
        setFocus(Math.max(0, Math.min(normalized.length - 1, Math.round(ratio * (normalized.length - 1)))));
      }} onPointerLeave={() => setFocus(null)}>
      <defs><linearGradient id="price-fill" x1="0" x2="0" y1="0" y2="1" gradientUnits="objectBoundingBox">
        <stop stopColor="#d9fa70" stopOpacity=".185" /><stop offset="1" stopColor="#d9fa70" stopOpacity="0" />
      </linearGradient></defs>
      {ticks.map(tick => <g key={tick}><line x1="45" x2="700" y1={y(tick)} y2={y(tick)} className="gridline" />
        <text x="0" y={y(tick) + 4}>{Number(tick.toFixed(1))}</text></g>)}
      <polygon points={'45,175 ' + series + ' 700,175'} fill="url(#price-fill)" />
      <polyline points={points('index')} className="index-line" />
      <polyline points={series} className="stock-line" />
      {focus !== null && <line x1={x(active)} x2={x(active)} y1="17" y2="175" className="cursor-line" />}
      <circle cx={x(active)} cy={y(point.company)} r="4" className="stock-point" />
      {dates.map((index, i) => <text key={index} x={x(index)} y="201"
        textAnchor={i === 0 ? 'start' : i === dates.length - 1 ? 'end' : 'middle'}>{dateLabel(normalized[index].date).slice(0, 6)}</text>)}
    </svg>
    <label className="chart-scrubber">Choose a date
      <input type="range" min={0} max={normalized.length - 1} value={active}
        onChange={event => setFocus(event.target.valueAsNumber)}
        aria-valuetext={`${dateLabel(point.date)}, ${company} ${point.company.toFixed(1)}, ${benchmark} ${point.index.toFixed(1)}`} />
    </label>
  </div>;
}

function Panel({ title, icon, extra, children, className = '' }) {
  return <section className={'panel ' + className}>
    <div className="panel-heading"><h2>{icon && <Icon name={icon} />}{title}</h2>{extra}</div>
    {children}
  </section>;
}

function Forecast({ run, horizon }) {
  return <Panel title="Forecast" icon="research" className="forecast-card">
    {run?.probability != null ? <>
      <div className="verdict">{run.direction}</div>
      <div className="forecast-value">{percentage(run.probability).slice(0, -1)}<span>%</span></div>
      <div className="probability-track"><div style={{ width: 100 * run.probability + '%' }} /></div>
      <div className="track-labels"><span>0%</span><span>50%</span><span>100%</span></div>
      <p>{run.thesis}</p>
    </> : <div className="empty">{run?.thesis || 'Run the desk to generate a forecast.'}</div>}
    <div className="forecast-foot"><Icon name="clock" size={14} />{horizon}-day horizon <span>{run?.cohort === 'shock' ? 'SHOCK RUN' : 'BASELINE'}</span></div>
  </Panel>;
}

function ClaimList({ claims = [], onSource }) {
  return claims.length ? <ul className="claims">{claims.map((claim, index) =>
    <li key={claim.passageId + index}><span>{claim.text}</span>
      <button className="source-tag" onClick={() => onSource(claim.passageId)} aria-label={'Open citation ' + (index + 1)}>
        [{String(index + 1).padStart(2, '0')}]</button></li>)}</ul> :
    <p className="empty">No supported claims for this view.</p>;
}

function Research({ state, company, run, onSource, setTab, viewRun }) {
  const [debate, setDebate] = useState('positions');
  const benchmark = state.manifest.event.benchmark;
  const archived = state.history.filter(item => item.company === company.code);
  return <>
    <div className="research-grid">
      <Panel title="Market performance" icon="research" extra={<span className="mono label">REBASED TO 100</span>}>
        <PriceChart key={company.code} prices={state.prices} company={company.code} benchmark={benchmark} />
      </Panel>
      <Forecast run={run} horizon={state.manifest.event.horizonDays} />
    </div>
    <div className="research-grid lower">
      <Panel title="Research thesis" icon="evidence" extra={<button className="text-button" onClick={() => setTab('evidence')}>All evidence <Icon name="external" size={15} /></button>}>
        <div className="thesis-info">{run?.claims.length || 0} cited findings <span>·</span> {company.sector}</div>
        <ClaimList claims={run?.claims} onSource={onSource} />
        {run?.disagreement && <details className="run-details">
          <summary>What the agents disagreed on</summary>
          <div className="role bull">Bull</div><ClaimList claims={[run.disagreement.bull]} onSource={onSource} />
          <div className="role bear">Bear</div><ClaimList claims={[run.disagreement.bear]} onSource={onSource} />
        </details>}
      </Panel>
      <Panel title="Run history" icon="clock" extra={<a className="text-button" href="/api/exports/forecasts.json">JSON <Icon name="download" size={15} /></a>}>
        {archived.length ? <div className="history">{archived.slice(0, 5).map(entry =>
          <button key={entry.id} className={run?.id === entry.id ? 'selected-run' : ''}
            aria-pressed={run?.id === entry.id}
            onClick={() => viewRun(entry.id)}><span>{entry.cohort === 'shock' ? 'Market Shock' : 'Baseline'}<small>{runTime(entry.createdAt)}</small></span>
            <strong>{percentage(entry.probability)}</strong><Icon name="chevron" size={14} /></button>)}</div> :
          <div className="empty">Completed runs will appear here.</div>}
        {run?.commitment && <details className="run-details">
          <summary>Forecast receipt</summary>
          <dl><dt>Run ID</dt><dd>{run.id}</dd><dt>Frozen cutoff</dt><dd>{run.event.from}</dd>
            <dt>Evidence version</dt><dd>{run.evidenceVersion}</dd>
            <dt>Snapshot SHA-256</dt><dd>{run.commitment}</dd></dl>
        </details>}
      </Panel>
    </div>
    <Panel title="Agent debate" icon="research" extra={<div className="segmented" role="group" aria-label="Debate stage">
      <button className={debate === 'positions' ? 'selected' : ''} aria-pressed={debate === 'positions'} onClick={() => setDebate('positions')}>Positions</button>
      <button className={debate === 'rebuttals' ? 'selected' : ''} aria-pressed={debate === 'rebuttals'} onClick={() => setDebate('rebuttals')}>Rebuttals</button></div>}>
      {run?.[debate].length ? <div className="agents">{run[debate].map(({ role, claims }) =>
        <div key={role}><div className={'role ' + role.toLowerCase()}><i />{role}</div>
          <ClaimList claims={claims} onSource={onSource} /></div>)}</div> :
        <div className="empty">Run the desk to see the debate and rebuttals.</div>}
    </Panel>
  </>;
}

function Evidence({ run, onSource }) {
  return <div className="stack">
    <Panel title="Passages available to the desk" icon="evidence" extra={<span className="label mono">{run?.passages.length || 0} PASSAGES</span>}>
      {run?.passages.length ? <div className="source-list">{run.passages.map(passage => <button key={passage.id}
        onClick={() => onSource(passage.id)}><span><small>{passage.kind} · {dateLabel(passage.observedAt)}</small>
        <strong>{passage.title}</strong><span>{passage.text}</span></span><Icon name="external" /></button>)}</div> :
        <div className="empty">Run the desk to inspect the evidence used in its analysis.</div>}
    </Panel>
    {!!run?.corroborated?.length && <Panel title="Corroborated news and social reports">
      <ul className="claims">{run.corroborated.map(item => <li key={item.passageId}>
        <span>{item.title}<small>{item.reason}</small></span>
        {run.passages.some(passage => passage.id === item.sourcePassageId) &&
          <button className="source-tag" onClick={() => onSource(item.sourcePassageId)}>Open source</button>}
      </li>)}</ul>
    </Panel>}
    <Panel title="Excluded passages">
      {run?.held.length ? <ul className="claims">{run.held.map(item => <li key={item.passageId}>
        <span>{item.title}<small>{item.reason}</small></span><span className={'status ' + item.status}>{item.status}</span>
      </li>)}</ul> : <div className="empty">No exclusions recorded for this run.</div>}
    </Panel>
  </div>;
}

function Portfolio({ portfolio }) {
  return <div className="stack">
    <div className="stat-grid">
      <div><span>CASH WEIGHT</span><strong>{percentage(portfolio.cash)}</strong></div>
      <div><span>POSITION CAP</span><strong>{percentage(portfolio.limits.position)}</strong></div>
      <div><span>SECTOR CAP</span><strong>{percentage(portfolio.limits.sector)}</strong></div>
      <div><span>DRAWDOWN LIMIT</span><strong>{percentage(portfolio.limits.drawdown)}</strong></div>
    </div>
    <Panel title="Target holdings" icon="portfolio" extra={<a className="text-button" href="/api/exports/portfolio.json">Export JSON <Icon name="download" size={15} /></a>}>
      {portfolio.blocked && <div className="notice">The observed drawdown reached the limit. IRIS blocks new buys and keeps existing paper holdings within the position and sector caps.</div>}
      {portfolio.holdings.length ? <div className="table-wrap" role="region" aria-label="Target holdings table" tabIndex={0}>
        <table><thead><tr>
        <th scope="col">Company</th><th scope="col">Sector</th><th scope="col">Probability</th><th scope="col">Target weight</th></tr></thead><tbody>
          {portfolio.holdings.map(item => <tr key={item.company}><td>{item.company}</td><td>{item.sector}</td>
            <td>{percentage(item.probability)}</td><td>{percentage(item.weight)}</td></tr>)}
        </tbody></table></div> : <div className="empty">There are no eligible paper allocations in this snapshot.</div>}
      {Object.keys(portfolio.sectors).length > 0 && <div className="exposure-list">{Object.entries(portfolio.sectors).map(([sector, weight]) => <span key={sector}>{sector} <strong>{percentage(weight)}</strong></span>)}</div>}
    </Panel>
    <div className="research-grid">
      <Panel title="Stress tests" icon="shock"><ul className="claims">{portfolio.stress.map(scenario =>
        <li key={scenario.name}><span><strong>{scenario.name}</strong><small>{scenario.assumption}</small>
          <small>Projected drawdown {percentage(scenario.projectedDrawdown)} · {scenario.breachesLimit ? 'Limit reached' : 'Within limit'}</small></span>
          <strong className="loss">−{percentage(scenario.loss)}</strong></li>)}</ul></Panel>
      <Panel title="Portfolio metrics" icon="research">
        {(portfolio.observed || portfolio.replay) ? <div className="metrics">
          {[[portfolio.observed, 'Observed paper equity'], [portfolio.replay, 'Historical replay']].filter(([value]) => value).map(([value, name]) =>
            <div key={name}><strong>{name}</strong><dl>
              <dt>Total return</dt><dd>{percentage(value.totalReturn)}</dd>
              <dt>Maximum drawdown</dt><dd>{percentage(value.drawdown)}</dd>
              {name === 'Observed paper equity' && <><dt>Current drawdown</dt><dd>{percentage(value.currentDrawdown)}</dd></>}
              <dt>Sharpe ratio</dt><dd>{value.sharpe == null ? '—' : value.sharpe.toFixed(2)}</dd></dl></div>)}
        </div> : <div className="empty">Metrics appear when enough portfolio observations are available.</div>}
      </Panel>
    </div>
  </div>;
}

function Shock({ state, company, run, addItem, runDesk, busy, onSource }) {
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const [sourceId, setSourceId] = useState('');
  const [token, setToken] = useState('');
  const [scope, setScope] = useState('company');
  const [comparison, setComparison] = useState(null);
  const [comparisonError, setComparisonError] = useState('');
  const runId = run?.id;
  useEffect(() => {
    let current = true;
    setComparisonError('');
    if (runId) api('/runs/' + runId + '/impact')
      .then(result => { if (current) setComparison(result); })
      .catch(error => { if (current) setComparisonError(error.message); });
    return () => { current = false; };
  }, [runId]);
  const impact = comparison?.runId === runId ? comparison : null;
  const difference = run?.probability != null && impact?.previousProbability != null ?
    Number(((run.probability - impact.previousProbability) * 100).toFixed(2)) : null;
  const weightChange = pair => percentage(pair.before) + ' → ' + percentage(pair.after);
  return <div className="research-grid shock-grid">
    <div className="stack"><Panel title="Add a feed item" icon="shock">
      {!!state.scenarios.length && <div className="presets"><span className="label mono">DEMO SCENARIOS</span>
        {state.scenarios.map(scenario => <button className="secondary" key={scenario.id} disabled={busy}
          onClick={() => addItem({ scenario: scenario.id })}>{scenario.title} <Icon name="external" size={14} /></button>)}</div>}
      <form className="feed-form" onSubmit={async event => {
        event.preventDefault();
        if (await addItem({ title, text, company: scope === 'company' ? company.code : null, sourceId }, token)) {
          setTitle(''); setText(''); setSourceId(''); setToken('');
        }
      }}>
        <label>Headline<input value={title} onChange={event => setTitle(event.target.value)} required maxLength={140} /></label>
        <label>Source text<textarea value={text} onChange={event => setText(event.target.value)} required maxLength={3500} rows={4} /></label>
        <label>Scope<select value={scope} onChange={event => setScope(event.target.value)}><option value="company">{company.code}</option><option value="market">Whole market</option></select></label>
        <details><summary>Source verification</summary>
          <label>Existing primary source document ID<input value={sourceId} onChange={event => setSourceId(event.target.value)} /></label>
          <label>Organizer access token<input type="password" autoComplete="off" value={token} onChange={event => setToken(event.target.value)} /></label>
        </details>
        <button className="primary" disabled={busy}>Review item <Icon name="arrow" size={16} /></button>
      </form>
    </Panel></div>
    <div className="stack"><Panel title="Forecast comparison" icon="research">
      <div className="comparison"><div><span>PREVIOUS RUN</span><strong>{percentage(impact?.previousProbability)}</strong></div>
        <Icon name="arrow" /><div><span>SELECTED RUN</span><strong>{percentage(run?.probability)}</strong></div></div>
      <p className="muted">{difference === null ? (impact?.previousRunId ?
        'Both runs need a forecast probability to compare them.' : 'Two runs for this company are needed to compare forecasts.') :
        difference === 0 ? 'The forecast probability stayed the same.' :
          'The forecast moved ' + Math.abs(difference) + (Math.abs(difference) === 1 ? ' percentage point ' : ' percentage points ') +
          (difference > 0 ? 'higher.' : 'lower.')}</p>
      {!!impact?.newEvidence.length && <ul className="claims impact-evidence">{impact.newEvidence.map(id => <li key={id}>
        <span>{run.passages.find(passage => passage.id === id)?.title}<small>New verified evidence</small></span>
        <button className="source-tag" onClick={() => onSource(id)}>Open new evidence</button>
      </li>)}</ul>}
      <button className="secondary" onClick={runDesk} disabled={busy}><Icon name="play" size={15} /> Rerun analysis</button>
    </Panel><Panel title="Portfolio impact" icon="portfolio">
      {impact ? <>
        <dl className="impact-weights"><dt>Cash weight</dt><dd>{weightChange(impact.cash)}</dd>
          <dt>{company.code} target weight</dt><dd>{weightChange(impact.selectedWeight)}</dd>
          {impact.changedHoldings.filter(item => item.company !== company.code).map(item =>
            <React.Fragment key={item.company}><dt>{item.company} target weight</dt><dd>{weightChange(item)}</dd></React.Fragment>)}</dl>
        <p className="muted">{impact.drawdownBlocked ? 'New buys are blocked by the drawdown limit.' :
          impact.changedHoldings.length ? 'The paper portfolio changed its target allocations.' :
            'The paper portfolio kept the same target allocations.'}</p>
      </> : <p className="empty" role={comparisonError ? 'alert' : undefined}>
        {comparisonError || (runId ? 'Loading portfolio comparison…' : 'Run the desk to compare paper allocations.')}</p>}
    </Panel><Panel title="Feed decisions" icon="evidence">
      {state.feed.length ? <ul className="claims">{state.feed.map(item => <li key={item.id}><span><strong>{item.title}</strong>
        <small>{item.company || 'Whole market'} · {item.reason}</small>
        {run?.passages.some(passage => passage.id === item.sourcePassageId) &&
          <button className="text-button" onClick={() => onSource(item.sourcePassageId)}>Open verified passage</button>}</span>
        <span className={'status ' + item.status}>{item.status}</span></li>)}</ul> :
        <div className="empty">Reviewed items will appear here.</div>}
    </Panel></div>
  </div>;
}

function SourceDialog({ passage, close }) {
  useEffect(() => {
    const dialog = document.getElementById('source-dialog');
    if (passage && !dialog.open) dialog.showModal();
    else if (!passage && dialog.open) dialog.close();
  }, [passage]);
  return <dialog id="source-dialog" aria-labelledby="source-dialog-title" onClose={close} className="source-dialog">
    {passage && <><div className="panel-heading"><h2 id="source-dialog-title">Source passage</h2><button className="icon-button" onClick={close} aria-label="Close source"><Icon name="close" /></button></div>
      <p className="label mono">{passage.kind} · {dateLabel(passage.observedAt)}</p>
      <h3>{passage.title}</h3><blockquote>{passage.text}</blockquote>
      <p className="mono muted">Document {passage.documentId}<br />Passage {passage.id}</p></>}
  </dialog>;
}

function App() {
  const [tab, setTab] = useState('research');
  const [company, setCompany] = useState('');
  const [state, setState] = useState(null);
  const [selectedRun, setSelectedRun] = useState(null);
  const [source, setSource] = useState(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [refreshing, setRefreshing] = useState(true);
  const heading = useRef(null);
  const run = selectedRun?.company === company ? selectedRun : state?.runs.find(item => item.company === company);
  const entity = state?.companies.find(item => item.code === company);
  async function refresh(code = company) {
    const data = await api('/state?company=' + encodeURIComponent(code));
    setState(data);
    setCompany(data.company);
  }
  useEffect(() => { refresh().catch(err => setError(err.message)).finally(() => setRefreshing(false)); }, []);

  function navigate(page) {
    setTab(page);
    requestAnimationFrame(() => heading.current?.focus());
  }

  async function pickCompany(code) {
    setRefreshing(true); setError(''); setMessage('');
    try {
      await refresh(code);
      setSelectedRun(null);
    } catch (error) { setError(error.message); }
    finally { setRefreshing(false); }
  }

  async function runDesk() {
    setBusy(true); setError(''); setMessage('Research is running.');
    try {
      const job = await api('/runs', { company });
      let next;
      do {
        await new Promise(resolve => setTimeout(resolve, 650));
        next = await api('/runs/' + job.id);
        if (next.status === 'running') setMessage(runProgress[next.stage] || 'Research is running.');
      } while (next.status === 'running');
      if (next.status === 'failed') throw new Error(next.error);
      await refresh();
      setSelectedRun(null);
      setMessage(next.status === 'insufficient' ? 'Research finished with insufficient evidence.' : 'Research updated.');
    } catch (err) { setError(err.message); setMessage(''); }
    finally { setBusy(false); }
  }
  async function addItem(input, token) {
    setBusy(true); setError(''); setMessage('');
    try {
      const item = await api('/feed/items', input, token ? { 'x-organizer-token': token } : {});
      await refresh();
      setMessage(item.status !== 'verified' ? 'Feed item reviewed and excluded from analysis.' :
        item.document ? 'Organizer evidence verified. Rerun the desk to check its effect.' : item.reason);
      return true;
    } catch (err) { setError(err.message); return false; }
    finally { setBusy(false); }
  }
  async function viewRun(id) {
    try { setSelectedRun(await api('/runs/' + id)); } catch (err) { setError(err.message); }
  }
  const onSource = id => setSource(run?.passages.find(passage => passage.id === id));
  const title = { research: 'Research desk', evidence: 'Evidence', portfolio: 'Paper portfolio', shock: 'Market Shock' }[tab];
  return <div className="app">
    <a className="skip-link" href="#main-content">Skip to main content</a>
    <Sidebar {...{ tab, state, open, setOpen }} setTab={navigate} />
    <div className="workspace">
      <header className="topbar">
        <div><button className="icon-button mobile-menu" onClick={() => setOpen(!open)} aria-label="Toggle navigation"
          aria-expanded={open} aria-controls="workspace-navigation"><Icon name="menu" /></button>
          <span className="label mono">IRIS</span><span className="breadcrumb-divider">/</span><span>{title}</span></div>
        {state && <div className="top-status"><span className="dataset-tag"><i />{state.manifest.synthetic ? 'Synthetic market' : 'Anonymized market'}</span>
          <span className="model-tag">{state.mode === 'replay' ? 'Replay mode' : state.model}</span></div>}
      </header>
      <main id="main-content" tabIndex={-1}>
        <div className="intro">
          <div><h1 ref={heading} tabIndex={-1}>{title}<span>.</span></h1>
            <p>{{ research: 'Company research, probabilistic forecasts and cited evidence.',
              evidence: 'Trace findings back to the passages that support them.',
              portfolio: 'Simulated allocations, exposure limits and downside scenarios.',
              shock: 'Review new information and rerun the desk against the same frozen market.' }[tab]}</p></div>
          {state && <a href="/api/exports/forecasts.csv" className="secondary export"><Icon name="download" size={16} /> Export forecasts</a>}
        </div>
        {error && <div role="alert" className="notice error">{error}</div>}
        {refreshing && <div className="notice" role="status">Loading the research desk…</div>}
        {state && entity && <>
          {tab !== 'portfolio' && <div className="company-bar">
            <div className="company-mark" aria-hidden="true">{entity.code[0]}</div>
            <label className="company-picker"><span className="label mono">COMPANY</span>
              <select value={company} disabled={busy || refreshing} onChange={event => pickCompany(event.target.value)}>
                {state.companies.map(item => <option value={item.code} key={item.code}>{item.name}</option>)}
              </select><Icon name="chevron" size={15} /></label>
            <span className="sector-tag">{entity.sector}</span>
            <button onClick={runDesk} className="primary" disabled={busy || refreshing}><Icon name="play" size={16} />{busy ? 'Working…' : 'Run analysis'}</button>
          </div>}
          {message && <div role="status" className="notice">{message}</div>}
          {tab === 'research' && <Research {...{ state, company: entity, run, onSource, viewRun }} setTab={navigate} />}
          {tab === 'evidence' && <Evidence {...{ run, onSource }} />}
          {tab === 'portfolio' && <Portfolio portfolio={state.portfolio} />}
          {tab === 'shock' && <Shock {...{ state, company: entity, run, addItem, runDesk, onSource }} busy={busy || refreshing} />}
        </>}
        <footer className="footer"><span>IRIS</span> Educational research and paper trading only. Forecasts are uncertain, and losses are possible.</footer>
      </main>
    </div>
    <SourceDialog passage={source} close={() => setSource(null)} />
  </div>;
}

createRoot(document.getElementById('root')).render(<App />);
