import { API_BASE_URL } from '../config';
import {
  SEED_DELIVERIES,
  SEED_DONATIONS,
  SEED_NEEDS,
  SEED_STATS,
  SEED_USERS,
} from '../data/seedData';
import { haversineKm } from '../utils/matching';

const STORAGE_KEY = 'blanket_run_mock_db_v1';

function loadMockDb() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    // ignore storage errors
  }
  const initial = {
    users: SEED_USERS,
    needs: SEED_NEEDS,
    donations: SEED_DONATIONS,
    deliveries: SEED_DELIVERIES,
    stats: SEED_STATS,
  };
  saveMockDb(initial);
  return initial;
}

function saveMockDb(db) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
  } catch {
    // ignore storage errors
  }
}

export function resetMockDb() {
  localStorage.removeItem(STORAGE_KEY);
  return loadMockDb();
}

function releaseExpiredClaimsInDb(db) {
  const now = Date.now();
  let changed = false;
  for (const del of db.deliveries) {
    if (del.status === 'CLAIMED' && del.expiresAt && del.expiresAt < now) {
      del.status = 'EXPIRED';
      const don = db.donations.find((d) => d.donationId === del.donationId);
      if (don && don.status === 'CLAIMED') {
        don.status = 'AVAILABLE';
        don.claimedBy = null;
        don.claimId = null;
        don.expiresAt = null;
      }
      const need = db.needs.find((n) => n.needId === del.needId);
      if (need) {
        need.qtyPromised = Math.max(0, (need.qtyPromised || 0) - del.qty);
        need.version = (need.version || 1) + 1;
      }
      changed = true;
    }
  }
  if (changed) saveMockDb(db);
}

async function request(path, options = {}) {
  const url = `${API_BASE_URL.replace(/\/$/, '')}${path}`;
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.message || `Request failed (${res.status})`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

export const isLiveApi = () => Boolean(API_BASE_URL);

export async function fetchState(city = 'Delhi') {
  if (isLiveApi()) {
    return request(`/state?city=${encodeURIComponent(city)}`);
  }
  const db = loadMockDb();
  releaseExpiredClaimsInDb(db);
  return {
    users: db.users.filter((u) => !city || u.city === city),
    needs: db.needs.filter((n) => !city || n.city === city),
    donations: db.donations.filter((d) => !city || d.city === city),
    deliveries: db.deliveries.filter((del) => {
      const need = db.needs.find((n) => n.needId === del.needId);
      return !city || need?.city === city;
    }),
  };
}

export async function createUser(payload) {
  if (isLiveApi()) {
    return request('/users', { method: 'POST', body: JSON.stringify(payload) });
  }
  const db = loadMockDb();
  const user = {
    userId: `u_${Date.now()}`,
    ...payload,
  };
  db.users.push(user);
  saveMockDb(db);
  return user;
}

export async function createNeed(payload) {
  if (isLiveApi()) {
    return request('/needs', { method: 'POST', body: JSON.stringify(payload) });
  }
  const db = loadMockDb();
  const need = {
    needId: `n_${Date.now()}`,
    qtyPromised: 0,
    status: 'OPEN',
    version: 1,
    createdAt: Date.now(),
    ...payload,
  };
  db.needs.unshift(need);
  saveMockDb(db);
  return need;
}

export async function updateNeed(needId, payload) {
  if (isLiveApi()) {
    return request(`/needs/${needId}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  }
  const db = loadMockDb();
  const need = db.needs.find((n) => n.needId === needId);
  if (!need) throw new Error('Need not found.');
  if (payload.version !== undefined && payload.version !== need.version) {
    const err = new Error(
      'This need was updated by someone else. Refresh and try again.'
    );
    err.status = 409;
    throw err;
  }
  if (payload.qty !== undefined) need.qty = Number(payload.qty);
  if (payload.urgency !== undefined) need.urgency = payload.urgency;
  if (payload.status !== undefined) need.status = payload.status;
  if (payload.message !== undefined) need.message = payload.message;
  need.version += 1;

  if (need.qty < (need.qtyPromised || 0) || need.status === 'CANCELLED') {
    for (const del of db.deliveries) {
      if (
        del.needId === needId &&
        ['CLAIMED', 'PICKED_UP'].includes(del.status)
      ) {
        del.needsReroute = true;
      }
    }
  }
  saveMockDb(db);
  return need;
}

export async function createDonation(payload) {
  if (isLiveApi()) {
    return request('/donations', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }
  const db = loadMockDb();
  const donation = {
    donationId: `d_${Date.now()}`,
    status: 'AVAILABLE',
    claimedBy: null,
    claimId: null,
    expiresAt: null,
    ...payload,
  };
  db.donations.unshift(donation);
  saveMockDb(db);
  return donation;
}

export async function claimNeed({ claimId, needId, volunteerId, location }) {
  if (isLiveApi()) {
    return request('/claim', {
      method: 'POST',
      body: JSON.stringify({ claimId, needId, volunteerId, location }),
    });
  }
  const db = loadMockDb();
  releaseExpiredClaimsInDb(db);

  // Idempotency check
  const existing = db.deliveries.find((d) => d.deliveryId === claimId);
  if (existing) {
    return { delivery: existing, idempotent: true };
  }

  db.stats.claimAttempts += 1;
  const need = db.needs.find((n) => n.needId === needId);
  const remaining = need ? need.qty - (need.qtyPromised || 0) : 0;

  if (!need || need.status !== 'OPEN' || remaining <= 0) {
    db.stats.conflictsPrevented += 1;
    saveMockDb(db);
    const alternatives = db.needs.filter(
      (n) =>
        n.needId !== needId &&
        n.status === 'OPEN' &&
        n.qty - (n.qtyPromised || 0) > 0
    );
    const err = new Error('Just taken, try these instead');
    err.status = 409;
    err.data = { alternatives };
    throw err;
  }

  const candidates = db.donations
    .filter(
      (d) =>
        d.city === need.city &&
        d.item === need.item &&
        d.status === 'AVAILABLE' &&
        d.qty <= remaining
    )
    .sort(
      (a, b) =>
        haversineKm(location?.lat, location?.lng, a.lat, a.lng) -
        haversineKm(location?.lat, location?.lng, b.lat, b.lng)
    );

  if (candidates.length === 0) {
    db.stats.conflictsPrevented += 1;
    saveMockDb(db);
    const alternatives = db.needs.filter(
      (n) =>
        n.needId !== needId &&
        n.status === 'OPEN' &&
        n.qty - (n.qtyPromised || 0) > 0 &&
        db.donations.some(
          (d) =>
            d.city === n.city &&
            d.item === n.item &&
            d.status === 'AVAILABLE' &&
            d.qty <= n.qty - (n.qtyPromised || 0)
        )
    );
    const err = new Error(
      'No matching bundle available for this need right now.'
    );
    err.status = 409;
    err.data = { alternatives };
    throw err;
  }

  const don = candidates[0];
  const expiresAt = Date.now() + 2 * 60 * 60 * 1000;
  don.status = 'CLAIMED';
  don.claimedBy = volunteerId;
  don.claimId = claimId;
  don.expiresAt = expiresAt;

  need.qtyPromised = (need.qtyPromised || 0) + don.qty;
  need.version += 1;

  const delivery = {
    deliveryId: claimId,
    needId: need.needId,
    donationId: don.donationId,
    volunteerId,
    qty: don.qty,
    item: don.item,
    status: 'CLAIMED',
    needVersionAtClaim: need.version,
    needsReroute: false,
    expiresAt,
    timestamps: { claimedAt: Date.now() },
  };
  db.deliveries.unshift(delivery);
  saveMockDb(db);
  return { delivery, donation: don, need };
}

export async function pickupDelivery(deliveryId, volunteerId, correctedQty) {
  if (isLiveApi()) {
    return request(`/deliveries/${deliveryId}/pickup`, {
      method: 'POST',
      body: JSON.stringify({ volunteerId, correctedQty }),
    });
  }
  const db = loadMockDb();
  const del = db.deliveries.find((d) => d.deliveryId === deliveryId);
  if (!del || del.volunteerId !== volunteerId) {
    throw new Error('Only the claiming volunteer can mark picked up.');
  }
  if (correctedQty !== undefined && correctedQty > 0 && correctedQty < del.qty) {
    const diff = del.qty - correctedQty;
    del.qty = correctedQty;
    const need = db.needs.find((n) => n.needId === del.needId);
    if (need) {
      need.qtyPromised = Math.max(0, (need.qtyPromised || 0) - diff);
      need.version += 1;
    }
  }
  del.status = 'PICKED_UP';
  del.timestamps.pickedUpAt = Date.now();
  const don = db.donations.find((d) => d.donationId === del.donationId);
  if (don) don.status = 'PICKED_UP';
  saveMockDb(db);
  return del;
}

export async function deliverDelivery(deliveryId, volunteerId) {
  if (isLiveApi()) {
    return request(`/deliveries/${deliveryId}/deliver`, {
      method: 'POST',
      body: JSON.stringify({ volunteerId }),
    });
  }
  const db = loadMockDb();
  const del = db.deliveries.find((d) => d.deliveryId === deliveryId);
  if (!del || del.volunteerId !== volunteerId) {
    throw new Error('Only the claiming volunteer can mark delivered.');
  }
  del.status = 'DELIVERED';
  del.timestamps.deliveredAt = Date.now();
  const don = db.donations.find((d) => d.donationId === del.donationId);
  if (don) don.status = 'DELIVERED';
  saveMockDb(db);
  return del;
}

export async function receiveDelivery(deliveryId, shelterId) {
  if (isLiveApi()) {
    return request(`/deliveries/${deliveryId}/receive`, {
      method: 'POST',
      body: JSON.stringify({ shelterId }),
    });
  }
  const db = loadMockDb();
  const del = db.deliveries.find((d) => d.deliveryId === deliveryId);
  const need = db.needs.find((n) => n.needId === del?.needId);
  if (!del || !need || need.shelterId !== shelterId) {
    throw new Error('Only the receiving shelter can confirm receipt.');
  }
  del.status = 'RECEIVED';
  del.timestamps.receivedAt = Date.now();
  need.qty = Math.max(0, need.qty - del.qty);
  need.qtyPromised = Math.max(0, (need.qtyPromised || 0) - del.qty);
  if (need.qty === 0) need.status = 'FULFILLED';
  need.version += 1;

  db.stats.deliveredQty += del.qty;
  db.stats.deliveredCount += 1;
  saveMockDb(db);
  return del;
}

export async function fetchRerouteOptions(deliveryId) {
  if (isLiveApi()) {
    return request(`/deliveries/${deliveryId}/reroute`);
  }
  const db = loadMockDb();
  const del = db.deliveries.find((d) => d.deliveryId === deliveryId);
  if (!del) return { options: [] };
  const oldNeed = db.needs.find((n) => n.needId === del.needId);
  const options = db.needs
    .filter(
      (n) =>
        n.needId !== del.needId &&
        n.city === oldNeed?.city &&
        n.item === del.item &&
        n.status === 'OPEN' &&
        n.qty - (n.qtyPromised || 0) >= del.qty
    )
    .sort(
      (a, b) =>
        haversineKm(oldNeed?.lat, oldNeed?.lng, a.lat, a.lng) -
        haversineKm(oldNeed?.lat, oldNeed?.lng, b.lat, b.lng)
    );
  return { options };
}

export async function applyReroute(deliveryId, newNeedId) {
  if (isLiveApi()) {
    return request(`/deliveries/${deliveryId}/reroute`, {
      method: 'POST',
      body: JSON.stringify({ newNeedId }),
    });
  }
  const db = loadMockDb();
  const del = db.deliveries.find((d) => d.deliveryId === deliveryId);
  const oldNeed = db.needs.find((n) => n.needId === del?.needId);
  const newNeed = db.needs.find((n) => n.needId === newNeedId);
  if (!del || !newNeed) throw new Error('Reroute target not found.');

  if (oldNeed) {
    oldNeed.qtyPromised = Math.max(0, (oldNeed.qtyPromised || 0) - del.qty);
    oldNeed.version += 1;
  }
  newNeed.qtyPromised = (newNeed.qtyPromised || 0) + del.qty;
  newNeed.version += 1;
  del.needId = newNeed.needId;
  del.needsReroute = false;
  saveMockDb(db);
  return del;
}

export async function fetchStats(city = 'Delhi') {
  if (isLiveApi()) {
    return request(`/stats?city=${encodeURIComponent(city)}`);
  }
  const db = loadMockDb();
  const shelters = db.users.filter(
    (u) => u.role === 'shelter' && (!city || u.city === city)
  );
  const donors = db.users.filter(
    (u) => u.role === 'donor' && (!city || u.city === city)
  );
  const needyShelterIds = new Set(
    db.needs
      .filter((n) => n.status === 'OPEN' && (!city || n.city === city))
      .map((n) => n.shelterId)
  );
  return {
    registeredShelters: shelters.length,
    donationPoints: donors.length,
    needyShelters: needyShelterIds.size,
    deliveredQty: db.stats.deliveredQty,
    deliveredCount: db.stats.deliveredCount,
    conflictsPrevented: db.stats.conflictsPrevented,
  };
}

export async function runChaosMode(donationId) {
  if (isLiveApi()) {
    return request('/chaos', {
      method: 'POST',
      body: JSON.stringify({ donationId }),
    });
  }
  const db = loadMockDb();
  const target =
    db.donations.find((d) => d.donationId === donationId) ||
    db.donations.find((d) => d.status === 'AVAILABLE') ||
    db.donations[0];

  if (!target) throw new Error('No donation bundle available for Chaos Mode.');

  // Simulate 20 concurrent Promise.all claims with conditional write
  let winner = null;
  const attempts = 20;
  const results = await Promise.all(
    Array.from({ length: attempts }, (_, i) => {
      return Promise.resolve().then(() => {
        if (target.status === 'AVAILABLE' && !winner) {
          winner = `chaos_vol_${i + 1}`;
          target.status = 'CLAIMED';
          target.claimedBy = winner;
          target.claimId = `chaos_${Date.now()}_${i}`;
          target.expiresAt = Date.now() + 2 * 60 * 60 * 1000;
          return { ok: true, volunteerId: winner };
        }
        return { ok: false };
      });
    })
  );

  const winners = results.filter((r) => r.ok).length;
  const rejected = attempts - winners;
  db.stats.claimAttempts += attempts;
  db.stats.conflictsPrevented += rejected;
  saveMockDb(db);

  return {
    donationId: target.donationId,
    attempts,
    winners,
    rejected,
    doubleBookings: 0,
  };
}

export async function resetChaosBundle(donationId) {
  if (isLiveApi()) {
    return request('/chaos/reset', {
      method: 'POST',
      body: JSON.stringify({ donationId }),
    });
  }
  const db = loadMockDb();
  const don = db.donations.find((d) => d.donationId === donationId);
  if (don) {
    don.status = 'AVAILABLE';
    don.claimedBy = null;
    don.claimId = null;
    don.expiresAt = null;
    saveMockDb(db);
  }
  return { ok: true };
}
