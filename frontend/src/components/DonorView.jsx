import { useState } from 'react';
import { MapPin, PackagePlus } from 'lucide-react';
import { CITIES, ITEMS } from '../config';
import LeafletMap from './LeafletMap';

export default function DonorView({
  city,
  users,
  donations,
  onCreateDonation,
}) {
  const donors = users.filter((u) => u.role === 'donor');
  const [selectedDonorId, setSelectedDonorId] = useState(
    donors[0]?.userId || ''
  );
  const activeDonor =
    donors.find((d) => d.userId === selectedDonorId) || donors[0];

  const [item, setItem] = useState('blankets');
  const [qty, setQty] = useState(25);
  const [pickupWindow, setPickupWindow] = useState('After 6 pm');
  const [message, setMessage] = useState('');
  const [pin, setPin] = useState(
    activeDonor ? [activeDonor.lat, activeDonor.lng] : CITIES[city].center
  );
  const [feedback, setFeedback] = useState('');

  const myDonations = donations.filter(
    (d) => d.donorId === activeDonor?.userId
  );

  async function handleSubmit(e) {
    e.preventDefault();
    if (!activeDonor) return;
    setFeedback('');
    try {
      await onCreateDonation({
        donorId: activeDonor.userId,
        donorName: activeDonor.name,
        donorPhone: activeDonor.phone,
        city: activeDonor.city,
        item,
        qty: Number(qty),
        pickupWindow: pickupWindow.trim() || 'Flexible',
        message: message.trim() || `${qty} ${item} packed for pickup`,
        lat: pin[0],
        lng: pin[1],
      });
      setMessage('');
      setFeedback('Donation bundle posted! Nearest volunteers can claim it now.');
    } catch (err) {
      setFeedback(err.message);
    }
  }

  return (
    <>
      <div className="card">
        <h2 className="card-title">Acting as Donor</h2>
        <p className="muted" style={{ marginBottom: 8 }}>
          Post winter gear ready for volunteer pickup
        </p>
        <div className="field" style={{ marginBottom: 0 }}>
          <select
            value={activeDonor?.userId || ''}
            onChange={(e) => {
              const found = donors.find((d) => d.userId === e.target.value);
              setSelectedDonorId(e.target.value);
              if (found) setPin([found.lat, found.lng]);
            }}
          >
            {donors.map((d) => (
              <option key={d.userId} value={d.userId}>
                {d.name} ({d.address})
              </option>
            ))}
          </select>
        </div>
      </div>

      {feedback && <div className="banner banner-success">{feedback}</div>}

      <form className="card" onSubmit={handleSubmit}>
        <h3 className="card-title" style={{ marginBottom: 10 }}>
          Post a Donation Bundle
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
          <label>Pickup Window</label>
          <input
            placeholder="e.g., After 6 pm"
            value={pickupWindow}
            onChange={(e) => setPickupWindow(e.target.value)}
          />
        </div>
        <div className="field">
          <label>Notes</label>
          <input
            placeholder="e.g., Packed in 2 sacks near main gate"
            value={message}
            onChange={(e) => setMessage(e.target.value)}
          />
        </div>
        <p className="muted" style={{ marginBottom: 6 }}>
          <MapPin size={12} /> Tap map to adjust pickup pin ({pin[0]}, {pin[1]})
        </p>
        <LeafletMap
          center={pin}
          markers={[{ lat: pin[0], lng: pin[1], label: 'Pickup', color: '#0284c7' }]}
          onPickLocation={(lat, lng) => setPin([lat, lng])}
          height={165}
        />
        <button type="submit" className="btn btn-warm" style={{ marginTop: 10 }}>
          <PackagePlus size={16} /> Post Donation
        </button>
      </form>

      <div className="card">
        <h3 className="card-title" style={{ marginBottom: 8 }}>
          Your Bundles ({myDonations.length})
        </h3>
        {myDonations.map((d) => (
          <div
            key={d.donationId}
            style={{ padding: '10px 0', borderTop: '1px solid #e2e8f0' }}
          >
            <div className="card-header" style={{ marginBottom: 2 }}>
              <strong>
                {d.qty} {d.item}
              </strong>
              <span className={`badge status-${d.status}`}>
                {d.status.replace('_', ' ')}
              </span>
            </div>
            <p className="muted">
              Window: {d.pickupWindow} {d.claimedBy ? `• Claimed by ${d.claimedBy}` : ''}
            </p>
          </div>
        ))}
      </div>
    </>
  );
}
