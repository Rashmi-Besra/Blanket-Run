import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ExternalLink,
  Flame,
  MapPin,
  Navigation,
  RotateCcw,
  Truck,
} from 'lucide-react';
import { CITIES } from '../config';
import { formatDistance, haversineKm, scoreNeed } from '../utils/matching';
import LeafletMap from './LeafletMap';

function makeClaimId() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return `claim_${crypto.randomUUID().slice(0, 8)}`;
  }
  return `claim_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
}

export default function VolunteerView({
  city,
  users,
  needs,
  donations,
  deliveries,
  onClaim,
  onPickup,
  onDeliver,
  onFetchReroute,
  onApplyReroute,
  onRunChaos,
  onResetChaos,
}) {
  const volunteers = users.filter((u) => u.role === 'volunteer');
  const [volunteerId, setVolunteerId] = useState(
    volunteers[0]?.userId || 'u_v1'
  );
  const activeVolunteer =
    volunteers.find((v) => v.userId === volunteerId) || volunteers[0];

  const [location, setLocation] = useState(
    activeVolunteer
      ? { lat: activeVolunteer.lat, lng: activeVolunteer.lng }
      : { lat: CITIES[city].center[0], lng: CITIES[city].center[1] }
  );
  const [locStatus, setLocStatus] = useState('Using Delhi center pin');
  const [showPinPicker, setShowPinPicker] = useState(false);
  const [tab, setTab] = useState('needs');
  const [conflictState, setConflictState] = useState(null);
  const [busyNeedId, setBusyNeedId] = useState(null);
  const [correctedQtyMap, setCorrectedQtyMap] = useState({});
  const [rerouteOptionsMap, setRerouteOptionsMap] = useState({});
  const [chaosResult, setChaosResult] = useState(null);
  const [chaosBusy, setChaosBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const sortedNeeds = useMemo(() => {
    return needs
      .map((n) => ({
        ...n,
        unmet: Math.max(0, n.qty - (n.qtyPromised || 0)),
        distKm: haversineKm(location.lat, location.lng, n.lat, n.lng),
        score: scoreNeed(n, location),
        hasMatch: donations.some(
          (d) =>
            d.city === n.city &&
            d.item === n.item &&
            d.status === 'AVAILABLE' &&
            d.qty <= Math.max(0, n.qty - (n.qtyPromised || 0))
        ),
      }))
      .filter((n) => n.status === 'OPEN' && n.unmet > 0)
      .sort((a, b) => b.score - a.score);
  }, [needs, donations, location]);

  const myDeliveries = deliveries.filter(
    (d) => d.volunteerId === activeVolunteer?.userId
  );

  function handleUseGps() {
    if (!navigator.geolocation) {
      setLocStatus('Geolocation unavailable — tap map to drop your pin.');
      setShowPinPicker(true);
      return;
    }
    setLocStatus('Getting your location...');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocation({
          lat: Number(pos.coords.latitude.toFixed(5)),
          lng: Number(pos.coords.longitude.toFixed(5)),
        });
        setLocStatus('Using live phone GPS');
      },
      () => {
        setLocStatus('Location permission denied — drop a pin on the map.');
        setShowPinPicker(true);
      },
      { timeout: 6000 }
    );
  }

  async function handleClaimClick(needId) {
    setErrorMsg('');
    setConflictState(null);
    setBusyNeedId(needId);
    try {
      await onClaim({
        claimId: makeClaimId(),
        needId,
        volunteerId: activeVolunteer?.userId || 'u_v1',
        location,
      });
      setTab('deliveries');
    } catch (err) {
      if (err.status === 409) {
        setConflictState({
          message: err.message || 'Just taken, try these instead',
          alternatives: err.data?.alternatives || [],
        });
      } else {
        setErrorMsg(err.message || 'Could not claim right now.');
      }
    } finally {
      setBusyNeedId(null);
    }
  }

  async function handleLoadReroute(deliveryId) {
    const res = await onFetchReroute(deliveryId);
    setRerouteOptionsMap((prev) => ({
      ...prev,
      [deliveryId]: res.options || [],
    }));
  }

  async function handleChaos() {
    setChaosBusy(true);
    setErrorMsg('');
    try {
      const target =
        donations.find((d) => d.status === 'AVAILABLE') || donations[0];
      const res = await onRunChaos(target?.donationId);
      setChaosResult(res);
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setChaosBusy(false);
    }
  }

  async function handleResetChaos() {
    if (!chaosResult?.donationId) return;
    await onResetChaos(chaosResult.donationId);
    setChaosResult(null);
  }

  return (
    <>
      <div className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Volunteer Dispatch</h2>
            <p className="muted">{locStatus}</p>
          </div>
          <select
            value={activeVolunteer?.userId || ''}
            onChange={(e) => setVolunteerId(e.target.value)}
            style={{
              padding: '6px 8px',
              borderRadius: 8,
              border: '1px solid #cbd5e1',
              fontSize: 12,
              fontWeight: 600,
            }}
          >
            {volunteers.map((v) => (
              <option key={v.userId} value={v.userId}>
                {v.name}
              </option>
            ))}
          </select>
        </div>

        <div className="row-2">
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={handleUseGps}
          >
            <Navigation size={14} /> Use GPS
          </button>
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={() => setShowPinPicker((v) => !v)}
          >
            <MapPin size={14} /> {showPinPicker ? 'Hide Map' : 'Drop Pin'}
          </button>
        </div>

        {showPinPicker && (
          <div style={{ marginTop: 10 }}>
            <p className="muted" style={{ marginBottom: 6 }}>
              Tap map to move your volunteer pin ({location.lat}, {location.lng})
            </p>
            <LeafletMap
              center={[location.lat, location.lng]}
              markers={[
                {
                  lat: location.lat,
                  lng: location.lng,
                  label: 'You',
                  color: '#0f172a',
                },
              ]}
              onPickLocation={(lat, lng) => {
                setLocation({ lat, lng });
                setLocStatus('Using manual map pin');
              }}
              height={175}
            />
          </div>
        )}
      </div>

      <div className="pill-tabs">
        <button
          type="button"
          className={`pill-tab ${tab === 'needs' ? 'active' : ''}`}
          onClick={() => setTab('needs')}
        >
          Open Needs ({sortedNeeds.length})
        </button>
        <button
          type="button"
          className={`pill-tab ${tab === 'deliveries' ? 'active' : ''}`}
          onClick={() => setTab('deliveries')}
        >
          My Deliveries ({myDeliveries.length})
        </button>
      </div>

      {errorMsg && <div className="banner banner-warn">{errorMsg}</div>}

      {conflictState && (
        <div className="banner banner-warn">
          <div>
            <strong>{conflictState.message}</strong>
          </div>
          {conflictState.alternatives.length > 0 ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {conflictState.alternatives.slice(0, 2).map((alt) => (
                <button
                  key={alt.needId}
                  type="button"
                  className="btn btn-outline btn-sm"
                  onClick={() => handleClaimClick(alt.needId)}
                >
                  Try {alt.shelterName || alt.needId}: {alt.qty - (alt.qtyPromised || 0)}{' '}
                  {alt.item}
                </button>
              ))}
            </div>
          ) : (
            <span>No other matching bundles in {city} right now.</span>
          )}
        </div>
      )}

      {tab === 'needs' && (
        <>
          {sortedNeeds.length === 0 ? (
            <div className="card">
              <p className="muted">All needs in {city} are fulfilled or claimed!</p>
            </div>
          ) : (
            sortedNeeds.map((n) => (
              <div
                key={n.needId}
                className={`card ${n.urgency === 'urgent' ? 'card-urgent' : ''}`}
              >
                <div className="card-header">
                  <div>
                    <h3 className="card-title">{n.shelterName || n.shelterId}</h3>
                    <p className="muted">
                      {formatDistance(n.distKm)} away • Needs{' '}
                      <strong>
                        {n.unmet} {n.item}
                      </strong>
                    </p>
                  </div>
                  {n.urgency === 'urgent' ? (
                    <span className="badge badge-urgent">Urgent</span>
                  ) : (
                    <span className="badge status-OPEN">Normal</span>
                  )}
                </div>

                {n.message && (
                  <p className="muted" style={{ marginBottom: 10 }}>
                    “{n.message}”
                  </p>
                )}

                <button
                  type="button"
                  className={`btn ${n.hasMatch ? 'btn-warm' : 'btn-outline'}`}
                  disabled={busyNeedId === n.needId}
                  onClick={() => handleClaimClick(n.needId)}
                >
                  {busyNeedId === n.needId
                    ? 'Claiming...'
                    : n.hasMatch
                      ? `Claim Match (${n.item})`
                      : `No ${n.item} bundle available yet`}
                </button>
              </div>
            ))
          )}
        </>
      )}

      {tab === 'deliveries' && (
        <>
          {myDeliveries.length === 0 ? (
            <div className="card">
              <p className="muted">
                No active deliveries yet. Claim an open need to start!
              </p>
            </div>
          ) : (
            myDeliveries.map((del) => {
              const need = needs.find((n) => n.needId === del.needId);
              const don = donations.find((d) => d.donationId === del.donationId);
              const nextStop =
                del.status === 'CLAIMED'
                  ? { lat: don?.lat, lng: don?.lng, label: 'Pickup' }
                  : { lat: need?.lat, lng: need?.lng, label: 'Shelter' };

              const markers = [
                {
                  lat: location.lat,
                  lng: location.lng,
                  label: 'You',
                  color: '#0f172a',
                },
                don && {
                  lat: don.lat,
                  lng: don.lng,
                  label: del.status === 'CLAIMED' ? 'NEXT: Pickup' : 'Pickup',
                  color: del.status === 'CLAIMED' ? '#ea580c' : '#0284c7',
                },
                need && {
                  lat: need.lat,
                  lng: need.lng,
                  label:
                    del.status === 'PICKED_UP' ? 'NEXT: Shelter' : 'Shelter',
                  color: del.status === 'PICKED_UP' ? '#ea580c' : '#16a34a',
                },
              ].filter(Boolean);

              const mapsUrl =
                nextStop.lat != null
                  ? `https://www.google.com/maps/dir/?api=1&destination=${nextStop.lat},${nextStop.lng}`
                  : null;

              const rerouteOpts = rerouteOptionsMap[del.deliveryId];

              return (
                <div key={del.deliveryId} className="card">
                  <div className="card-header">
                    <div>
                      <h3 className="card-title">
                        {del.qty} {del.item} → {need?.shelterName || 'Shelter'}
                      </h3>
                      <p className="muted">
                        Pickup: {don?.donorName || 'Donor'} ({don?.pickupWindow || 'Now'})
                      </p>
                    </div>
                    <span className={`badge status-${del.status}`}>
                      {del.status.replace('_', ' ')}
                    </span>
                  </div>

                  {del.needsReroute && (
                    <div className="banner banner-warn" style={{ marginBottom: 10 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <AlertTriangle size={16} />
                        <span>
                          Update: this shelter no longer needs all of this.
                        </span>
                      </div>
                      {!rerouteOpts ? (
                        <button
                          type="button"
                          className="btn btn-warm btn-sm"
                          onClick={() => handleLoadReroute(del.deliveryId)}
                        >
                          Find Nearest Shelter
                        </button>
                      ) : rerouteOpts.length > 0 ? (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                          {rerouteOpts.map((opt) => (
                            <button
                              key={opt.needId}
                              type="button"
                              className="btn btn-primary btn-sm"
                              onClick={() =>
                                onApplyReroute(del.deliveryId, opt.needId)
                              }
                            >
                              Reroute to {opt.shelterName} (needs{' '}
                              {opt.qty - (opt.qtyPromised || 0)})
                            </button>
                          ))}
                        </div>
                      ) : (
                        <span>No other open needs for {del.item} in {city}.</span>
                      )}
                    </div>
                  )}

                  {['CLAIMED', 'PICKED_UP'].includes(del.status) && (
                    <div style={{ marginBottom: 10 }}>
                      <LeafletMap markers={markers} height={190} />
                      {mapsUrl && (
                        <a
                          href={mapsUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="btn btn-outline btn-sm"
                          style={{ marginTop: 8 }}
                        >
                          <ExternalLink size={14} /> Open in Google Maps (
                          {nextStop.label})
                        </a>
                      )}
                    </div>
                  )}

                  {del.status === 'CLAIMED' && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      <div className="row-2" style={{ alignItems: 'center' }}>
                        <span className="muted">Actual stock count:</span>
                        <input
                          type="number"
                          min="1"
                          max={del.qty}
                          value={correctedQtyMap[del.deliveryId] ?? del.qty}
                          onChange={(e) =>
                            setCorrectedQtyMap((prev) => ({
                              ...prev,
                              [del.deliveryId]: Number(e.target.value),
                            }))
                          }
                          style={{
                            padding: '6px 8px',
                            borderRadius: 8,
                            border: '1px solid #cbd5e1',
                          }}
                        />
                      </div>
                      <button
                        type="button"
                        className="btn btn-primary"
                        onClick={() =>
                          onPickup(
                            del.deliveryId,
                            activeVolunteer.userId,
                            correctedQtyMap[del.deliveryId]
                          )
                        }
                      >
                        <Truck size={16} /> Mark Picked Up
                      </button>
                    </div>
                  )}

                  {del.status === 'PICKED_UP' && (
                    <button
                      type="button"
                      className="btn btn-warm"
                      onClick={() =>
                        onDeliver(del.deliveryId, activeVolunteer.userId)
                      }
                    >
                      Mark Delivered at Shelter
                    </button>
                  )}

                  {del.status === 'DELIVERED' && (
                    <div className="banner banner-info">
                      Waiting for shelter to tap “Confirm Received”.
                    </div>
                  )}

                  {del.status === 'RECEIVED' && (
                    <div className="banner banner-success">
                      Delivery confirmed & counted on the Impact Dashboard!
                    </div>
                  )}
                </div>
              );
            })
          )}
        </>
      )}

      {/* Chaos Mode Demo Card */}
      <div className="chaos-box">
        <div className="card-header" style={{ marginBottom: 6 }}>
          <div>
            <h3 className="card-title" style={{ color: '#fff', display: 'flex', alignItems: 'center', gap: 6 }}>
              <Flame size={17} color="#fb923c" /> Chaos Mode Demo
            </h3>
            <p className="muted" style={{ color: '#94a3b8' }}>
              Fire 20 simultaneous claims at 1 bundle to prove 0 double bookings.
            </p>
          </div>
        </div>

        <button
          type="button"
          className="btn btn-warm"
          disabled={chaosBusy}
          onClick={handleChaos}
        >
          {chaosBusy ? 'Firing 20 Claims...' : 'Fire 20 Simultaneous Claims'}
        </button>

        {chaosResult && (
          <>
            <div className="chaos-grid">
              <div className="chaos-metric">
                <strong>{chaosResult.attempts}</strong>
                <span>Attempts</span>
              </div>
              <div className="chaos-metric">
                <strong style={{ color: '#4ade80' }}>{chaosResult.winners}</strong>
                <span>Winner</span>
              </div>
              <div className="chaos-metric">
                <strong style={{ color: '#38bdf8' }}>
                  {chaosResult.doubleBookings}
                </strong>
                <span>Double Bookings</span>
              </div>
            </div>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              style={{ marginTop: 10, background: 'transparent', color: '#cbd5e1', borderColor: '#334155' }}
              onClick={handleResetChaos}
            >
              <RotateCcw size={13} /> Reset Bundle for Next Run
            </button>
          </>
        )}
      </div>
    </>
  );
}
