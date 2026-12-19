import { RotateCcw, ShieldCheck } from 'lucide-react';
import { CITIES } from '../config';

export default function DashboardView({
  city,
  onChangeCity,
  stats,
  needs,
  donations,
  onResetDemo,
}) {
  const openNeeds = needs.filter((n) => n.status === 'OPEN');
  const availableDonations = donations.filter((d) => d.status === 'AVAILABLE');

  return (
    <>
      <div className="card">
        <div className="card-header" style={{ marginBottom: 0 }}>
          <div>
            <h2 className="card-title">Live Impact Dashboard</h2>
            <p className="muted">Updates automatically every 3 seconds</p>
          </div>
          <select
            value={city}
            onChange={(e) => onChangeCity(e.target.value)}
            style={{
              padding: '7px 10px',
              borderRadius: 9,
              border: '1px solid #cbd5e1',
              fontWeight: 700,
              fontSize: 13,
            }}
          >
            {Object.keys(CITIES).map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="stat-grid">
        <div className="stat-box">
          <div className="stat-num" style={{ color: '#ea580c' }}>
            {stats?.deliveredQty ?? 0}
          </div>
          <div className="stat-label">Winter Gear Delivered</div>
        </div>
        <div className="stat-box">
          <div className="stat-num" style={{ color: '#0284c7' }}>
            {stats?.conflictsPrevented ?? 0}
          </div>
          <div className="stat-label">Claim Conflicts Prevented</div>
        </div>
        <div className="stat-box">
          <div className="stat-num">{stats?.needyShelters ?? 0}</div>
          <div className="stat-label">Needy Shelters Right Now</div>
        </div>
        <div className="stat-box">
          <div className="stat-num">{stats?.registeredShelters ?? 0}</div>
          <div className="stat-label">Registered Shelters ({city})</div>
        </div>
        <div className="stat-box">
          <div className="stat-num">{stats?.donationPoints ?? 0}</div>
          <div className="stat-label">Donation Points ({city})</div>
        </div>
        <div className="stat-box">
          <div className="stat-num">{stats?.deliveredCount ?? 0}</div>
          <div className="stat-label">Completed Runs</div>
        </div>
      </div>

      <div className="card">
        <h3 className="card-title" style={{ marginBottom: 6 }}>
          Live Dispatch Snapshot ({city})
        </h3>
        <p className="muted">
          • <strong>{openNeeds.length}</strong> open shelter needs waiting
        </p>
        <p className="muted">
          • <strong>{availableDonations.length}</strong> donation bundles ready
          for pickup
        </p>
      </div>

      <div className="banner banner-info">
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <ShieldCheck size={16} />
          <span>
            Every claim uses atomic conditional writes + unique claim IDs so
            nobody’s blankets get double-booked.
          </span>
        </div>
      </div>

      {onResetDemo && (
        <button
          type="button"
          className="btn btn-outline btn-sm"
          onClick={onResetDemo}
        >
          <RotateCcw size={13} /> Reset Local Demo Data
        </button>
      )}
    </>
  );
}
