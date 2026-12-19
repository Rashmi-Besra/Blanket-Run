import { useState } from 'react';
import { CheckCircle2, Edit3, MapPin, Plus } from 'lucide-react';
import { CITIES, ITEMS } from '../config';
import LeafletMap from './LeafletMap';

export default function ShelterView({
  city,
  users,
  needs,
  deliveries,
  onCreateNeed,
  onUpdateNeed,
  onReceiveDelivery,
  onCreateUser,
}) {
  const shelters = users.filter((u) => u.role === 'shelter');
  const [selectedShelterId, setSelectedShelterId] = useState(
    shelters[0]?.userId || ''
  );
  const activeShelter =
    shelters.find((s) => s.userId === selectedShelterId) || shelters[0];

  const [item, setItem] = useState('blankets');
  const [qty, setQty] = useState(20);
  const [urgency, setUrgency] = useState('urgent');
  const [message, setMessage] = useState('');
  const [editingNeedId, setEditingNeedId] = useState(null);
  const [editQty, setEditQty] = useState('');
  const [showRegister, setShowRegister] = useState(false);
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newAddress, setNewAddress] = useState('');
  const [pin, setPin] = useState(CITIES[city].center);
  const [feedback, setFeedback] = useState('');

  const myNeeds = needs.filter((n) => n.shelterId === activeShelter?.userId);
  const incomingDeliveries = deliveries.filter((d) =>
    myNeeds.some((n) => n.needId === d.needId)
  );

  async function handlePostNeed(e) {
    e.preventDefault();
    if (!activeShelter) return;
    setFeedback('');
    try {
      await onCreateNeed({
        shelterId: activeShelter.userId,
        shelterName: activeShelter.name,
        city: activeShelter.city,
        item,
        qty: Number(qty),
        urgency,
        message: message.trim() || `${qty} ${item} needed tonight`,
        lat: activeShelter.lat,
        lng: activeShelter.lng,
      });
      setMessage('');
      setFeedback('Need posted! Volunteers can see it right away.');
    } catch (err) {
      setFeedback(err.message);
    }
  }

  async function handleSaveEdit(need) {
    setFeedback('');
    try {
      await onUpdateNeed(need.needId, {
        qty: Number(editQty),
        version: need.version,
      });
      setEditingNeedId(null);
      setFeedback(
        Number(editQty) < (need.qtyPromised || 0)
          ? 'Need updated. En-route volunteers have been flagged for reroute!'
          : 'Need quantity updated.'
      );
    } catch (err) {
      setFeedback(err.message);
    }
  }

  async function handleRegister(e) {
    e.preventDefault();
    if (!newName.trim()) return;
    const created = await onCreateUser({
      role: 'shelter',
      name: newName.trim(),
      phone: newPhone.trim() || '+91 98110 00000',
      city,
      address: newAddress.trim() || `${city} Shelter`,
      lat: pin[0],
      lng: pin[1],
    });
    setSelectedShelterId(created.userId);
    setShowRegister(false);
    setNewName('');
    setNewPhone('');
    setNewAddress('');
  }

  return (
    <>
      <div className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Acting as Shelter</h2>
            <p className="muted">Post needs or confirm received gear</p>
          </div>
          <button
            type="button"
            className="btn btn-outline btn-sm"
            style={{ width: 'auto' }}
            onClick={() => setShowRegister((v) => !v)}
          >
            <Plus size={14} /> New
          </button>
        </div>

        <div className="field" style={{ marginBottom: 0 }}>
          <select
            value={activeShelter?.userId || ''}
            onChange={(e) => setSelectedShelterId(e.target.value)}
          >
            {shelters.map((s) => (
              <option key={s.userId} value={s.userId}>
                {s.name} ({s.address})
              </option>
            ))}
          </select>
        </div>
      </div>

      {showRegister && (
        <form className="card" onSubmit={handleRegister}>
          <h3 className="card-title" style={{ marginBottom: 8 }}>
            Register Shelter ({city})
          </h3>
          <div className="field">
            <label>Shelter Name</label>
            <input
              required
              placeholder="e.g., Seelampur Night Shelter"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
            />
          </div>
          <div className="row-2">
            <div className="field">
              <label>Contact Phone</label>
              <input
                placeholder="+91 98..."
                value={newPhone}
                onChange={(e) => setNewPhone(e.target.value)}
              />
            </div>
            <div className="field">
              <label>Locality</label>
              <input
                placeholder="Street / Area"
                value={newAddress}
                onChange={(e) => setNewAddress(e.target.value)}
              />
            </div>
          </div>
          <p className="muted" style={{ marginBottom: 6 }}>
            <MapPin size={12} /> Tap map to drop shelter pin ({pin[0]}, {pin[1]})
          </p>
          <LeafletMap
            center={CITIES[city].center}
            markers={[{ lat: pin[0], lng: pin[1], label: 'Shelter', color: '#ea580c' }]}
            onPickLocation={(lat, lng) => setPin([lat, lng])}
            height={170}
          />
          <button
            type="submit"
            className="btn btn-primary"
            style={{ marginTop: 10 }}
          >
            Save Shelter
          </button>
        </form>
      )}

      {feedback && <div className="banner banner-info">{feedback}</div>}

      <form className="card" onSubmit={handlePostNeed}>
        <h3 className="card-title" style={{ marginBottom: 10 }}>
          Post a Winter Need
        </h3>
        <div className="row-2">
          <div className="field">
            <label>Item</label>
            <select value={item} onChange={(e) => setItem(e.target.value)}>
              {ITEMS.map((it) => (
                <option key={it} value={it}>
                  {it.charAt(0).toUpperCase() + it.slice(1)}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label>Quantity</label>
            <input
              type="number"
              min="1"
              required
              value={qty}
              onChange={(e) => setQty(e.target.value)}
            />
          </div>
        </div>
        <div className="field">
          <label>Urgency</label>
          <select value={urgency} onChange={(e) => setUrgency(e.target.value)}>
            <option value="urgent">Urgent (Tonight)</option>
            <option value="normal">Normal</option>
          </select>
        </div>
        <div className="field">
          <label>Note for Volunteers</label>
          <input
            placeholder="e.g., 40 people, nights are very cold"
            value={message}
            onChange={(e) => setMessage(e.target.value)}
          />
        </div>
        <button type="submit" className="btn btn-warm">
          Post Need
        </button>
      </form>

      {incomingDeliveries.length > 0 && (
        <div className="card">
          <h3 className="card-title" style={{ marginBottom: 8 }}>
            Incoming Deliveries
          </h3>
          {incomingDeliveries.map((del) => (
            <div
              key={del.deliveryId}
              style={{
                padding: '10px 0',
                borderTop: '1px solid #e2e8f0',
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
              }}
            >
              <div className="card-header" style={{ marginBottom: 0 }}>
                <strong>
                  {del.qty} {del.item}
                </strong>
                <span className={`badge status-${del.status}`}>
                  {del.status.replace('_', ' ')}
                </span>
              </div>
              {del.status === 'DELIVERED' && (
                <button
                  type="button"
                  className="btn btn-warm btn-sm"
                  onClick={() =>
                    onReceiveDelivery(del.deliveryId, activeShelter.userId)
                  }
                >
                  <CheckCircle2 size={15} /> Confirm Received
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      <div className="card">
        <h3 className="card-title" style={{ marginBottom: 8 }}>
          Your Posted Needs ({myNeeds.length})
        </h3>
        {myNeeds.length === 0 ? (
          <p className="muted">No needs posted yet for this shelter.</p>
        ) : (
          myNeeds.map((n) => (
            <div
              key={n.needId}
              style={{ padding: '10px 0', borderTop: '1px solid #e2e8f0' }}
            >
              <div className="card-header" style={{ marginBottom: 4 }}>
                <strong>
                  {n.qty} {n.item}
                </strong>
                <div style={{ display: 'flex', gap: 4 }}>
                  {n.urgency === 'urgent' && (
                    <span className="badge badge-urgent">Urgent</span>
                  )}
                  <span className={`badge status-${n.status}`}>{n.status}</span>
                </div>
              </div>
              <p className="muted">
                Promised: {n.qtyPromised || 0} • Remaining:{' '}
                {Math.max(0, n.qty - (n.qtyPromised || 0))} • v{n.version}
              </p>
              {editingNeedId === n.needId ? (
                <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
                  <input
                    type="number"
                    min="0"
                    value={editQty}
                    onChange={(e) => setEditQty(e.target.value)}
                    style={{
                      width: 90,
                      padding: '6px 8px',
                      borderRadius: 8,
                      border: '1px solid #cbd5e1',
                    }}
                  />
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => handleSaveEdit(n)}
                  >
                    Save
                  </button>
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    onClick={() => setEditingNeedId(null)}
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                n.status === 'OPEN' && (
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    style={{ marginTop: 6, width: 'auto' }}
                    onClick={() => {
                      setEditingNeedId(n.needId);
                      setEditQty(String(n.qty));
                    }}
                  >
                    <Edit3 size={13} /> Edit Quantity
                  </button>
                )
              )}
            </div>
          ))
        )}
      </div>
    </>
  );
}
