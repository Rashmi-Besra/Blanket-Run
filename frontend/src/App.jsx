import { useCallback, useEffect, useState } from 'react';
import {
  BarChart3,
  Building2,
  HeartHandshake,
  Home,
  Snowflake,
  Truck,
} from 'lucide-react';
import {
  applyReroute,
  claimNeed,
  createDonation,
  createNeed,
  createUser,
  deliverDelivery,
  fetchRerouteOptions,
  fetchState,
  fetchStats,
  isLiveApi,
  pickupDelivery,
  receiveDelivery,
  resetChaosBundle,
  resetMockDb,
  runChaosMode,
  updateNeed,
} from './api/client';
import { POLL_INTERVAL_MS } from './config';
import DashboardView from './components/DashboardView';
import DonorView from './components/DonorView';
import HomeView from './components/HomeView';
import ShelterView from './components/ShelterView';
import VolunteerView from './components/VolunteerView';

const ROLES = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'volunteer', label: 'Volunteer', icon: Truck },
  { id: 'shelter', label: 'Shelter', icon: Building2 },
  { id: 'donor', label: 'Donor', icon: HeartHandshake },
  { id: 'dashboard', label: 'Impact', icon: BarChart3 },
];

export default function App() {
  const [role, setRole] = useState('home');
  const [city, setCity] = useState('Delhi');
  const [stateData, setStateData] = useState({
    users: [],
    needs: [],
    donations: [],
    deliveries: [],
  });
  const [stats, setStats] = useState(null);

  const refresh = useCallback(async () => {
    try {
      const [s, st] = await Promise.all([fetchState(city), fetchStats(city)]);
      setStateData(s);
      setStats(st);
    } catch (err) {
      console.error('Polling failed:', err);
    }
  }, [city]);

  useEffect(() => {
    refresh();
    const id = setInterval(refresh, POLL_INTERVAL_MS);
    return () => clearInterval(id);
  }, [refresh]);

  return (
    <div className="app-shell">
      <header className="top-header">
        <div className="brand-row">
          <h1 className="brand-title">
            <Snowflake size={18} /> Blanket Run
          </h1>
          <span className="mode-pill">
            {isLiveApi() ? 'AWS Live' : 'Demo Mode'} • {city}
          </span>
        </div>
        <p className="brand-sub">
          Zero double-booked pickups. Real-time winter gear dispatch.
        </p>

        <nav className="role-switcher" aria-label="Role switcher">
          {ROLES.map((r) => {
            const Icon = r.icon;
            return (
              <button
                key={r.id}
                type="button"
                className={`role-btn ${role === r.id ? 'active' : ''}`}
                onClick={() => setRole(r.id)}
              >
                <Icon size={15} />
                <span>{r.label}</span>
              </button>
            );
          })}
        </nav>
      </header>

      <main className="main-content">
        {role === 'home' && (
          <HomeView
            city={city}
            stats={stats}
            needs={stateData.needs}
            donations={stateData.donations}
            onNavigate={setRole}
          />
        )}

        {role === 'volunteer' && (
          <VolunteerView
            city={city}
            users={stateData.users}
            needs={stateData.needs}
            donations={stateData.donations}
            deliveries={stateData.deliveries}
            onClaim={async (payload) => {
              const res = await claimNeed(payload);
              await refresh();
              return res;
            }}
            onPickup={async (deliveryId, volunteerId, correctedQty) => {
              await pickupDelivery(deliveryId, volunteerId, correctedQty);
              await refresh();
            }}
            onDeliver={async (deliveryId, volunteerId) => {
              await deliverDelivery(deliveryId, volunteerId);
              await refresh();
            }}
            onFetchReroute={fetchRerouteOptions}
            onApplyReroute={async (deliveryId, newNeedId) => {
              await applyReroute(deliveryId, newNeedId);
              await refresh();
            }}
            onRunChaos={async (donationId) => {
              const res = await runChaosMode(donationId);
              await refresh();
              return res;
            }}
            onResetChaos={async (donationId) => {
              await resetChaosBundle(donationId);
              await refresh();
            }}
          />
        )}

        {role === 'shelter' && (
          <ShelterView
            city={city}
            users={stateData.users}
            needs={stateData.needs}
            deliveries={stateData.deliveries}
            onCreateNeed={async (payload) => {
              await createNeed(payload);
              await refresh();
            }}
            onUpdateNeed={async (needId, payload) => {
              await updateNeed(needId, payload);
              await refresh();
            }}
            onReceiveDelivery={async (deliveryId, shelterId) => {
              await receiveDelivery(deliveryId, shelterId);
              await refresh();
            }}
            onCreateUser={async (payload) => {
              const u = await createUser(payload);
              await refresh();
              return u;
            }}
          />
        )}

        {role === 'donor' && (
          <DonorView
            city={city}
            users={stateData.users}
            donations={stateData.donations}
            onCreateDonation={async (payload) => {
              await createDonation(payload);
              await refresh();
            }}
          />
        )}

        {role === 'dashboard' && (
          <DashboardView
            city={city}
            onChangeCity={setCity}
            stats={stats}
            needs={stateData.needs}
            donations={stateData.donations}
            onResetDemo={
              !isLiveApi()
                ? () => {
                    resetMockDb();
                    refresh();
                  }
                : null
            }
          />
        )}
      </main>
    </div>
  );
}
