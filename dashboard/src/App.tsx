import {
  Activity,
  Camera,
  Cpu,
  Factory,
  LayoutDashboard,
  Lock,
  Radio,
  RefreshCw,
  ScrollText,
  Search,
  ShieldAlert,
  Thermometer,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { API_URL, DashboardData, loadDashboardData } from "./api";

const ALERT_LIMIT = 8;
const EVENT_LIMIT = 10;

const EMPTY_DATA: DashboardData = {
  risks: [],
  alerts: [],
  actions: [],
  audit: [],
};

const timestampFormatter = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "UTC",
  timeZoneName: "short",
});

function levelClass(level?: string) {
  return `level ${level ?? "normal"}`;
}

function statusClass(status?: string) {
  return `status ${status ?? "unknown"}`;
}

function words(value: unknown): string {
  if (typeof value !== "string" || value.trim() === "") {
    return "";
  }
  return value.replace(/_/g, " ");
}

function titleCase(value: unknown, fallback = "Unknown"): string {
  const text = words(value);
  if (!text) {
    return fallback;
  }
  return text.replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function formatTimestamp(value: unknown): string {
  if (typeof value !== "string") {
    return "Time unavailable";
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return "Time unavailable";
  }
  return timestampFormatter.format(parsed);
}

function stringField(record: Record<string, unknown>, key: string, fallback = "Unknown"): string {
  const value = record[key];
  if (typeof value === "string" && value.trim()) {
    return value;
  }
  if (typeof value === "number") {
    return String(value);
  }
  return fallback;
}

function details(record: Record<string, unknown>): Record<string, unknown> {
  const value = record.details ?? record.result;
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function reasonText(record: Record<string, unknown>, fallback: string): string {
  const source = details(record);
  if (typeof source.rationale === "string" && source.rationale.trim()) {
    return source.rationale;
  }
  if (Array.isArray(source.actions) && source.actions.length > 0) {
    return `Action evidence: ${source.actions.map((action) => titleCase(action)).join(", ")}`;
  }
  if (typeof source.reason === "string" && source.reason.trim()) {
    return source.reason;
  }
  if (typeof source.expires_at === "string") {
    return `Quarantine expires ${formatTimestamp(source.expires_at)}`;
  }
  if (source.restored === true) {
    return "Device access restored by response action.";
  }
  if (typeof record.risk_score === "number") {
    return `Risk score reached ${record.risk_score}.`;
  }
  return fallback;
}

function actionTitle(action: Record<string, unknown>): string {
  const name = stringField(action, "action", "response action");
  if (name === "temporary_quarantine") {
    return "Quarantined access";
  }
  if (name === "restore_access") {
    return "Restored access";
  }
  return titleCase(name, "Response Action");
}

function auditTitle(item: Record<string, unknown>): string {
  return titleCase(item.event_type, "Audit Event");
}

function alertTitle(alert: Record<string, unknown>): string {
  const level = titleCase(alert.level, "Risk");
  return `${level} risk: score ${stringField(alert, "risk_score", "unknown")}`;
}

function deviceIcon(deviceType: string): LucideIcon {
  if (deviceType.includes("camera")) return Camera;
  if (deviceType.includes("lock")) return Lock;
  if (deviceType.includes("motion")) return Activity;
  if (deviceType.includes("temperature")) return Thermometer;
  if (deviceType.includes("industrial")) return Factory;
  return Cpu;
}

const SEGMENTS = 10;
const RADAR_RINGS = [0.25, 0.5, 0.75, 1];
const RADAR_RADIUS = 78;

type SignalDef = { key: string; label: string; max: number };

const SIGNALS: SignalDef[] = [
  { key: "ml_anomaly", label: "ML Anomaly", max: 35 },
  { key: "traffic_spike", label: "Traffic Spike", max: 20 },
  { key: "failed_auth", label: "Failed Auth", max: 15 },
  { key: "unknown_destination", label: "Unknown Dest.", max: 20 },
  { key: "unauthorized_topic", label: "Bad Topic", max: 15 },
  { key: "repeated_recent_anomalies", label: "Repeated", max: 15 },
];

const GAUGE_BANDS = [
  { from: 0, to: 30, className: "gauge-normal" },
  { from: 30, to: 60, className: "gauge-suspicious" },
  { from: 60, to: 80, className: "gauge-high" },
  { from: 80, to: 100, className: "gauge-critical" },
];

function polar(angle: number, radius: number): [number, number] {
  return [Math.cos(angle) * radius, Math.sin(angle) * radius];
}

function signalRows(reasons: { signal: string; contribution: number }[]) {
  const known = new Set(SIGNALS.map((item) => item.key));
  const extra = reasons
    .filter((reason) => !known.has(reason.signal))
    .map((reason) => ({ key: reason.signal, label: titleCase(reason.signal), max: Math.max(20, reason.contribution) }));
  return [...SIGNALS, ...extra].map((def) => {
    const value = reasons.find((reason) => reason.signal === def.key)?.contribution ?? 0;
    return { ...def, value, ratio: Math.min(Math.max(value / def.max, 0), 1) };
  });
}

function RiskGauge({ score, level }: { score: number; level: string }) {
  const clamped = Math.min(Math.max(score, 0), 100);
  const point = (value: number, radius: number): [number, number] => {
    const angle = Math.PI - (value / 100) * Math.PI;
    return [100 + Math.cos(angle) * radius, 100 - Math.sin(angle) * radius];
  };
  const [nx, ny] = point(clamped, 64);
  return (
    <svg className="gauge" viewBox="0 0 200 128" role="img" aria-label={`Risk score ${clamped} of 100`}>
      {GAUGE_BANDS.map((band) => {
        const [x0, y0] = point(band.from + 0.6, 78);
        const [x1, y1] = point(band.to - 0.6, 78);
        return (
          <path
            key={band.from}
            className={`gauge-band ${band.className}`}
            d={`M${x0.toFixed(2)} ${y0.toFixed(2)} A78 78 0 0 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`}
          />
        );
      })}
      <line className="gauge-needle" x1="100" y1="100" x2={nx} y2={ny} />
      <circle className="gauge-hub" cx="100" cy="100" r="6" />
      <text className="gauge-score" x="100" y="124" textAnchor="middle">{clamped}</text>
      <text className="gauge-scale" x="18" y="118" textAnchor="middle">0</text>
      <text className="gauge-scale" x="182" y="118" textAnchor="middle">100</text>
      <title>{`${titleCase(level)} zone`}</title>
    </svg>
  );
}

function RiskRadar({ reasons }: { reasons: { signal: string; contribution: number }[] }) {
  const rows = signalRows(reasons);
  const step = (Math.PI * 2) / rows.length;
  const angle = (index: number) => -Math.PI / 2 + index * step;
  const ring = (scale: number) =>
    rows
      .map((_, index) => polar(angle(index), RADAR_RADIUS * scale))
      .map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`)
      .join(" ");
  const shape = rows
    .map((row, index) => polar(angle(index), RADAR_RADIUS * Math.max(row.ratio, 0.02)))
    .map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`)
    .join(" ");
  return (
    <svg className="radar" viewBox="-130 -108 260 216" role="img" aria-label="Risk signal radar">
      {RADAR_RINGS.map((scale) => (
        <polygon key={scale} className="radar-ring" points={ring(scale)} />
      ))}
      {rows.map((row, index) => {
        const [ax, ay] = polar(angle(index), RADAR_RADIUS);
        const [lx, ly] = polar(angle(index), RADAR_RADIUS + 14);
        const anchor = Math.abs(lx) < 6 ? "middle" : lx > 0 ? "start" : "end";
        return (
          <g key={row.key}>
            <line className="radar-axis" x1="0" y1="0" x2={ax} y2={ay} />
            <text className="radar-label" x={lx} y={ly} textAnchor={anchor} dominantBaseline="middle">
              {row.label}
            </text>
          </g>
        );
      })}
      <polygon className="radar-shape" points={shape} />
      {rows.map((row, index) => {
        const [px, py] = polar(angle(index), RADAR_RADIUS * Math.max(row.ratio, 0.02));
        return row.value > 0 ? <circle key={row.key} className="radar-dot" cx={px} cy={py} r="3" /> : null;
      })}
    </svg>
  );
}

function SignalBars({ reasons }: { reasons: { signal: string; contribution: number }[] }) {
  return (
    <ul className="signal-bars" aria-label="Signal contributions">
      {signalRows(reasons).map((row) => (
        <li key={row.key} className={row.value > 0 ? "signal-row hit" : "signal-row"}>
          <span className="signal-name">{row.label}</span>
          <span className="signal-track">
            <i style={{ width: `${row.ratio * 100}%` }} />
          </span>
          <span className="signal-value">
            <b>{row.value}</b>/{row.max}
          </span>
        </li>
      ))}
    </ul>
  );
}

function SegmentBar({ score, level }: { score: number; level: string }) {
  const filled = Math.min(SEGMENTS, Math.ceil(Math.max(score, 0) / (100 / SEGMENTS)));
  return (
    <div className="segments" aria-hidden="true">
      {Array.from({ length: SEGMENTS }, (_, index) => (
        <span key={index} className={index < filled ? `segment on ${level}` : "segment"} />
      ))}
    </div>
  );
}

export function App() {
  const [data, setData] = useState<DashboardData>(EMPTY_DATA);
  const [error, setError] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string>("");

  async function load() {
    setLoading(true);
    try {
      setData(await loadDashboardData());
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unknown dashboard error");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), 10000);
    return () => window.clearInterval(timer);
  }, []);

  const active = data.risks.filter((item) => item.status === "active").length;
  const quarantined = data.risks.filter((item) => item.status === "quarantined").length;
  const high = data.risks.filter((item) => (item.risk?.risk_score ?? 0) >= 60).length;
  const other = Math.max(data.risks.length - active - quarantined, 0);
  const selected = useMemo(() => {
    const byId = data.risks.find((item) => item.device_id === selectedId);
    if (byId) {
      return byId;
    }
    return [...data.risks].sort((a, b) => (b.risk?.risk_score ?? 0) - (a.risk?.risk_score ?? 0))[0];
  }, [data.risks, selectedId]);
  const needle = query.trim().toLowerCase();
  const devices = data.risks.filter(
    (item) => !needle || item.device_id.toLowerCase().includes(needle) || item.device_type.toLowerCase().includes(needle),
  );
  const visibleAlerts = data.alerts.slice(0, ALERT_LIMIT);
  const visibleActions = data.actions.slice(0, EVENT_LIMIT);
  const visibleAudit = data.audit.slice(0, EVENT_LIMIT);
  const quarantines = data.actions.filter((item) => item.action === "temporary_quarantine").length;
  const restores = data.actions.filter((item) => item.action === "restore_access").length;
  const share = (count: number) => `${data.risks.length ? (count / data.risks.length) * 100 : 0}%`;
  const SelectedIcon = selected ? deviceIcon(selected.device_type) : Radio;
  const selectedScore = selected?.risk?.risk_score ?? 0;
  const selectedLevel = selected?.risk?.level ?? "normal";

  return (
    <div className="shell">
      <nav className="rail" aria-label="Dashboard sections">
        <span className="rail-logo" aria-hidden="true">
          <ShieldAlert size={22} />
        </span>
        <a href="#overview" aria-label="Overview" className="rail-link current">
          <LayoutDashboard size={18} />
        </a>
        <a href="#devices" aria-label="Devices" className="rail-link">
          <Radio size={18} />
        </a>
        <a href="#alerts" aria-label="Alerts" className="rail-link">
          <ShieldAlert size={18} />
        </a>
        <a href="#activity" aria-label="Activity" className="rail-link">
          <ScrollText size={18} />
        </a>
      </nav>

      <main id="overview">
        <header className="topbar">
          <div className="title">
            <h1>AI Adaptive IoT Defense Platform</h1>
            <p className="subtle">
              Hardware-free IoT defense dashboard. All telemetry, attacks, and responses are simulated.
            </p>
          </div>
          <label className="search">
            <Search size={16} aria-hidden="true" />
            <input
              type="search"
              placeholder="Search devices"
              aria-label="Search devices"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
          <button className="ghost" aria-label="Retry dashboard data load" onClick={() => void load()}>
            <RefreshCw size={16} /> Retry
          </button>
        </header>

        <section className="status-strip" aria-live="polite">
          <span>API: {API_URL}</span>
          <span>{loading ? "Loading simulated telemetry" : "Dashboard ready"}</span>
        </section>

        {error ? (
          <section className="error" role="alert">
            <strong>API unavailable or returned invalid data.</strong>
            <p>{error}</p>
          </section>
        ) : null}
        {loading ? <section className="empty panel">Loading simulated telemetry...</section> : null}

        <div className="columns">
          <div className="column">
            <section className="panel profile" aria-label="Selected device">
              {selected ? (
                <>
                  <div className="profile-head">
                    <span className={`avatar ${selectedLevel}`}>
                      <SelectedIcon size={30} />
                    </span>
                    <div>
                      <h2>{selected.device_id}</h2>
                      <p className="muted">{titleCase(selected.device_type)}</p>
                    </div>
                  </div>
                  <div className="chips">
                    <span className="chip">{words(selected.status) || "unknown"}</span>
                    <span className="chip">risk {selectedScore}/100</span>
                  </div>
                  <p className="muted small">Last scored {formatTimestamp(selected.risk?.created_at)}</p>
                </>
              ) : (
                <p className="empty">Select a device to see its risk profile.</p>
              )}
            </section>

            <section className="panel">
              <div className="section-heading">
                <h2>Fleet status</h2>
                <span>{data.risks.length} devices</span>
              </div>
              <div className="bar" aria-hidden="true">
                <span className="bar-active" style={{ width: share(active) }} />
                <span className="bar-quarantined" style={{ width: share(quarantined) }} />
                <span className="bar-other" style={{ width: share(other) }} />
              </div>
              <ul className="legend">
                <li><i className="dot active-dot" /> Active <strong>{active}</strong></li>
                <li><i className="dot quarantined-dot" /> Quarantined <strong>{quarantined}</strong></li>
                <li><i className="dot high-dot" /> High risk <strong>{high}</strong></li>
              </ul>
            </section>

            <section className="panel">
              <div className="section-heading">
                <h2>Response summary</h2>
                <span>latest {data.actions.length} actions</span>
              </div>
              <div className="stat-row">
                <div className="stat"><strong>{quarantines}</strong><span>Quarantines</span></div>
                <div className="stat"><strong>{restores}</strong><span>Restores</span></div>
                <div className="stat"><strong>{Math.max(data.actions.length - quarantines - restores, 0)}</strong><span>Other</span></div>
              </div>
            </section>
          </div>

          <div className="column column-main">
            <section className="panel">
              <div className="section-heading">
                <h2>Risk level</h2>
                <span>{selected ? selected.device_id : "no device"}</span>
              </div>
              <div className="path-labels"><span>Normal</span><span>Critical</span></div>
              <SegmentBar score={selectedScore} level={selectedLevel} />
              <p className="muted small">
                Current score <strong className="score">{selectedScore}</strong> of 100
              </p>
            </section>

            <section className="panel">
              <div className="section-heading">
                <h2>Risk Explanation</h2>
                <span>score and signals</span>
              </div>
              {selected ? (
                <>
                  <p className="event-meta">
                    Device: <strong>{selected.device_id}</strong> · Status: {titleCase(selected.status)}
                  </p>
                  <div className="viz">
                    <div className="viz-cell">
                      <RiskGauge score={selectedScore} level={selectedLevel} />
                      <p className="zone">{titleCase(selectedLevel)} zone</p>
                    </div>
                    {selected.risk?.reasons.length ? (
                      <div className="viz-cell">
                        <RiskRadar reasons={selected.risk.reasons} />
                      </div>
                    ) : null}
                  </div>
                  {selected.risk?.reasons.length ? (
                    <>
                      <SignalBars reasons={selected.risk.reasons} />
                      {selected.risk.reasons.map((reason) => (
                        <article className="explain" key={reason.signal}>
                          <strong>
                            {titleCase(reason.signal)}: +{reason.contribution}
                          </strong>
                          <p>{reason.explanation}</p>
                          <time>{formatTimestamp(selected.risk?.created_at)}</time>
                        </article>
                      ))}
                    </>
                  ) : (
                    <p className="empty">No risk breakdown is available yet.</p>
                  )}
                </>
              ) : (
                <p className="empty">No risk breakdown is available yet.</p>
              )}
            </section>

            <section className="panel" id="devices">
              <div className="section-heading">
                <h2>Device Inventory</h2>
                <span>{devices.length} shown</span>
              </div>
              {data.risks.length === 0 ? (
                <p className="empty">No simulated devices have reported yet.</p>
              ) : devices.length === 0 ? (
                <p className="empty">No devices match your search.</p>
              ) : (
                <div className="device-grid" role="list" aria-label="Device inventory">
                  {devices.map((item) => {
                    const Icon = deviceIcon(item.device_type);
                    return (
                      <div role="listitem" key={item.device_id}>
                        <button
                          type="button"
                          className={item.device_id === selected?.device_id ? "device selected" : "device"}
                          aria-pressed={item.device_id === selected?.device_id}
                          onClick={() => setSelectedId(item.device_id)}
                        >
                          <span className="device-top">
                            <Icon size={18} />
                            <span className={levelClass(item.risk?.level)}>{item.risk?.level ?? "normal"}</span>
                          </span>
                          <strong>{item.device_id}</strong>
                          <span className="muted">{item.device_type}</span>
                          <span className="device-bottom">
                            <strong className="score">{item.risk?.risk_score ?? 0}</strong>
                            <span className={statusClass(item.status)}>Status: {titleCase(item.status)}</span>
                          </span>
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>

          <div className="column">
            <section className="panel" id="alerts">
              <div className="section-heading">
                <h2>Alerts</h2>
                <span>Latest {visibleAlerts.length} of {data.alerts.length}</span>
              </div>
              {data.alerts.length === 0 ? (
                <p className="empty">No simulated alerts.</p>
              ) : (
                <div className="event-list compact" role="list" aria-label="Latest alerts">
                  {visibleAlerts.map((alert) => (
                    <article className={`timeline alert-${stringField(alert, "level", "normal")}`} key={String(alert.id)} role="listitem">
                      <strong>{alertTitle(alert)}</strong>
                      <span className="event-device">Device: {stringField(alert, "device_id")}</span>
                      <span className="event-reason">{reasonText(alert, "Risk threshold crossed.")}</span>
                      <time>{formatTimestamp(alert.created_at)}</time>
                    </article>
                  ))}
                </div>
              )}
            </section>

            <section className="panel">
              <div className="section-heading">
                <h2>Policy Actions</h2>
                <span>Latest {visibleActions.length} of {data.actions.length}</span>
              </div>
              {data.actions.length === 0 ? (
                <p className="empty">No policy actions yet.</p>
              ) : (
                <div className="event-list" role="list" aria-label="Latest policy actions">
                  {visibleActions.map((action) => (
                    <article className="timeline" key={String(action.id)} role="listitem">
                      <strong>{actionTitle(action)}</strong>
                      <span className="event-device">Device: {stringField(action, "device_id")}</span>
                      <span className="event-reason">{reasonText(action, "Policy selected an allow-listed response.")}</span>
                      <span className="status-text">Status: {titleCase(action.status, "Unknown")}</span>
                      <time>{formatTimestamp(action.created_at)}</time>
                    </article>
                  ))}
                </div>
              )}
            </section>

            <section className="panel" id="activity">
              <div className="section-heading">
                <h2>Audit Trail</h2>
                <span>Latest {visibleAudit.length} of {data.audit.length}</span>
              </div>
              {data.audit.length === 0 ? (
                <p className="empty">No audit events yet.</p>
              ) : (
                <div className="event-list audit-list" role="list" aria-label="Latest audit trail">
                  {visibleAudit.map((item) => (
                    <article className="timeline" key={String(item.id)} role="listitem">
                      <strong>{auditTitle(item)}</strong>
                      <span className="event-device">Device: {stringField(item, "device_id", "system")}</span>
                      <span className="event-reason">{reasonText(item, "Append-only audit evidence recorded.")}</span>
                      <time>{formatTimestamp(item.created_at)}</time>
                    </article>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>
      </main>
    </div>
  );
}
