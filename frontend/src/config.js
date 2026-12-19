// Set VITE_API_BASE_URL in .env.local (or Amplify env vars) to your friend's Lambda Function URL.
// When empty or in mock mode, the app runs against realistic Delhi/Lucknow seed data in-memory.
export const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '';

export const POLL_INTERVAL_MS = 3000;

export const CITIES = {
  Delhi: {
    name: 'Delhi',
    center: [28.6139, 77.209],
    zoom: 12,
  },
  Lucknow: {
    name: 'Lucknow',
    center: [26.8467, 80.9462],
    zoom: 12,
  },
};

export const ITEMS = ['blankets', 'jackets', 'sweaters', 'other'];
