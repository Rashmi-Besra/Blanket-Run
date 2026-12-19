# Blanket Run — Data Model & API Contract

> **One-line promise:** Nobody’s blankets get double-booked or delivered to the wrong place.

## Status Flows

| Record | Statuses in order |
| --- | --- |
| **Need** | `OPEN`, then `FULFILLED` (or back to `OPEN` if only partly filled) |
| **Donation** | `AVAILABLE`, `CLAIMED`, `PICKED_UP`, `DELIVERED` |
| **Delivery** | `CLAIMED`, `PICKED_UP`, `DELIVERED`, `RECEIVED` (or `EXPIRED`, `CANCELLED`) |

---

## DynamoDB Tables

| Table | Key | Main fields |
| --- | --- | --- |
| `Users` | `userId` | `role` (`shelter`, `donor`, `volunteer`), `name`, `phone`, `city`, `address`, `lat`, `lng` |
| `Needs` | `needId` | `shelterId`, `city`, `item`, `qty`, `qtyPromised`, `urgency` (`normal` \| `urgent`), `message`, `status`, `version`, `lat`, `lng`, `createdAt` |
| `Donations` | `donationId` | `donorId`, `city`, `item`, `qty`, `message`, `status`, `claimedBy`, `claimId`, `expiresAt`, `pickupWindow`, `lat`, `lng` |
| `Deliveries` | `deliveryId` (the `claimId` from the app) | `needId`, `donationId`, `volunteerId`, `qty`, `status`, `needVersionAtClaim`, `needsReroute`, `expiresAt`, `timestamps` |
| `Stats` | `statKey` | `conflictsPrevented`, `claimAttempts`, `deliveredQty`, `deliveredCount` |

---

## Example JSON

```json
// Need
{
  "needId": "n_101",
  "shelterId": "u_s2",
  "city": "Delhi",
  "item": "blankets",
  "qty": 30,
  "qtyPromised": 0,
  "urgency": "urgent",
  "status": "OPEN",
  "version": 1,
  "lat": 28.6129,
  "lng": 77.2578,
  "message": "40 people, very cold nights"
}

// Donation (a bundle)
{
  "donationId": "d_201",
  "donorId": "u_d1",
  "city": "Delhi",
  "item": "blankets",
  "qty": 25,
  "status": "AVAILABLE",
  "lat": 28.5677,
  "lng": 77.2433,
  "pickupWindow": "after 6 pm"
}
```

---

## Endpoints (One Lambda, routed by path)

| Method & Path | Caller | What it does |
| --- | --- | --- |
| `GET /state?city=Delhi` | Everyone (polled every 3s) | Returns `needs`, `donations`, `deliveries`, `users` (or shelters/donors) and releases expired claims first |
| `POST /users` | Shelter, Donor | Registers a user with a location pin |
| `POST /needs` | Shelter | Creates a need (`status: "OPEN"`, `qtyPromised: 0`, `version: 1`) |
| `PUT /needs/{id}` | Shelter | Updates a need; checks `version` the client last saw; sets `needsReroute = true` on active deliveries if `qty < qtyPromised` or cancelled |
| `POST /donations` | Donor | Creates a donation (`status: "AVAILABLE"`) |
| `POST /claim` | Volunteer | Body: `{ claimId, needId, volunteerId, location }`. Returns `200` with delivery or `409` with alternatives |
| `POST /deliveries/{id}/pickup` | Claiming volunteer | Marks `PICKED_UP`; accepts optional corrected `qty` |
| `POST /deliveries/{id}/deliver` | Claiming volunteer | Marks `DELIVERED` |
| `POST /deliveries/{id}/receive` | Shelter | Confirms receipt (`RECEIVED`); reduces need `qty` & `qtyPromised`; updates `Stats` |
| `GET /deliveries/{id}/reroute` | Volunteer | Returns other open needs in the same city for the same item, nearest first |
| `POST /deliveries/{id}/reroute` | Volunteer | Moves the delivery to a newly selected `needId` in a transaction |
| `GET /stats?city=Delhi` | Dashboard | Counts: `registeredShelters`, `donationPoints`, `needyShelters`, `deliveredQty`, `deliveredCount`, `conflictsPrevented` |
| `POST /chaos` | Demo button | Fires 20 simultaneous claims at one `donationId` and returns `{ attempts, winners, rejected, doubleBookings }` |
| `POST /parse-need` | Shelter (Sunday) | Sends pasted text to Bedrock and returns structured draft `{ items, urgency, deadline, notes }` |
