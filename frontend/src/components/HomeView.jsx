import {
  ArrowRight,
  BarChart3,
  Building2,
  HeartHandshake,
  ShieldCheck,
  Snowflake,
  Truck,
} from 'lucide-react';

export default function HomeView({ city, stats, needs, donations, onNavigate }) {
  const openNeedsCount = needs.filter((n) => n.status === 'OPEN').length;
  const availableBundlesCount = donations.filter(
    (d) => d.status === 'AVAILABLE'
  ).length;

  return (
    <>
      <div
        className="card"
        style={{
          background: 'linear-gradient(160deg, #0c4a6e 0%, #0369a1 100%)',
          color: '#ffffff',
          border: 'none',
        }}
      >
        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            fontSize: 11,
            fontWeight: 700,
            textTransform: 'uppercase',
            letterSpacing: '0.05em',
            background: 'rgba(255,255,255,0.16)',
            padding: '4px 10px',
            borderRadius: 999,
            marginBottom: 10,
          }}
        >
          <Snowflake size={13} /> Live Winter Dispatch • {city}
        </div>

        <h2
          style={{
            margin: '0 0 8px',
            fontSize: 20,
            fontWeight: 800,
            lineHeight: 1.25,
          }}
        >
          Nobody’s blankets get double-booked or delivered to the wrong place.
        </h2>

        <p
          style={{
            margin: '0 0 14px',
            fontSize: 13,
            lineHeight: 1.45,
            color: '#e0f2fe',
          }}
        >
          Meera coordinates 30 volunteers who used to rely on messy WhatsApp
          groups—causing two drivers at the same pickup while a shelter 4 km
          away got nothing. Blanket Run locks every match atomically.
        </p>

        <button
          type="button"
          className="btn btn-warm"
          onClick={() => onNavigate('volunteer')}
        >
          Start Dispatching <ArrowRight size={16} />
        </button>
      </div>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(3, 1fr)',
          gap: 8,
        }}
      >
        <div className="stat-box" style={{ padding: '10px 8px', textAlign: 'center' }}>
          <div className="stat-num" style={{ fontSize: 22, color: '#ea580c' }}>
            {stats?.deliveredQty ?? 0}
          </div>
          <div className="stat-label" style={{ fontSize: 11 }}>
            Gear Delivered
          </div>
        </div>
        <div className="stat-box" style={{ padding: '10px 8px', textAlign: 'center' }}>
          <div className="stat-num" style={{ fontSize: 22, color: '#0284c7' }}>
            {stats?.conflictsPrevented ?? 0}
          </div>
          <div className="stat-label" style={{ fontSize: 11 }}>
            Conflicts Stopped
          </div>
        </div>
        <div className="stat-box" style={{ padding: '10px 8px', textAlign: 'center' }}>
          <div className="stat-num" style={{ fontSize: 22 }}>
            {openNeedsCount}
          </div>
          <div className="stat-label" style={{ fontSize: 11 }}>
            Open Needs
          </div>
        </div>
      </div>

      <div className="card">
        <h3 className="card-title" style={{ marginBottom: 4 }}>
          Choose a Role to Try
        </h3>
        <p className="muted" style={{ marginBottom: 10 }}>
          Switch roles anytime from the top bar—{availableBundlesCount} bundles
          are waiting in {city}.
        </p>

        <div className="row-2">
          <button
            type="button"
            className="role-card-btn"
            onClick={() => onNavigate('volunteer')}
          >
            <Truck size={18} color="#ea580c" />
            <strong>Volunteer</strong>
            <span>Claim nearest need &amp; Chaos Mode</span>
          </button>

          <button
            type="button"
            className="role-card-btn"
            onClick={() => onNavigate('shelter')}
          >
            <Building2 size={18} color="#0284c7" />
            <strong>Shelter</strong>
            <span>Post needs, edit qty &amp; confirm</span>
          </button>

          <button
            type="button"
            className="role-card-btn"
            onClick={() => onNavigate('donor')}
          >
            <HeartHandshake size={18} color="#0d9488" />
            <strong>Donor</strong>
            <span>Drop a pin &amp; post bundles</span>
          </button>

          <button
            type="button"
            className="role-card-btn"
            onClick={() => onNavigate('dashboard')}
          >
            <BarChart3 size={18} color="#0c4a6e" />
            <strong>Dashboard</strong>
            <span>Live impact counters by city</span>
          </button>
        </div>
      </div>

      <div className="card">
        <h3 className="card-title" style={{ marginBottom: 8 }}>
          How It Works
        </h3>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 13 }}>
          <div>
            <strong>1. Shelters &amp; Donors post:</strong> Needs and bundles go
            live with exact map pins and status tracking.
          </div>
          <div>
            <strong>2. Atomic 1-tap claim:</strong> DynamoDB conditional writes
            ensure 1 winner and 0 double bookings.
          </div>
          <div>
            <strong>3. Live mid-route reroute:</strong> If a shelter’s need
            changes while driving, volunteers are alerted and rerouted.
          </div>
        </div>

        <div
          style={{
            marginTop: 12,
            paddingTop: 10,
            borderTop: '1px solid #e2e8f0',
            display: 'flex',
            flexWrap: 'wrap',
            gap: 6,
            alignItems: 'center',
          }}
        >
          <ShieldCheck size={14} color="#0284c7" />
          <span className="badge status-PICKED_UP">AWS Amplify</span>
          <span className="badge status-PICKED_UP">AWS Lambda</span>
          <span className="badge status-PICKED_UP">DynamoDB</span>
          <span className="badge status-AVAILABLE">OpenStreetMap</span>
        </div>
      </div>
    </>
  );
}
