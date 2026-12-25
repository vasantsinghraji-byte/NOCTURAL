/**
 * What the customer sees of the rider's position (pharmacyService.riderLocationFor):
 * only while the order is out for delivery, only from a recent heartbeat.
 */
const { riderLocationFor } = require('../../../services/pharmacyService');

const NOW = Date.parse('2026-12-25T12:00:00Z');
const home = { coordinates: [75.80, 26.90] }; // [lng, lat], Jaipur
const rider = (ageMs, coords = [75.80, 26.92]) => ({ currentLocation: { type: 'Point', coordinates: coords, updatedAt: new Date(NOW - ageMs) } });

describe('rider location for the customer', () => {
  it('is shown while out for delivery, with distance and minutes away', () => {
    const loc = riderLocationFor({ status: 'OUT_FOR_DELIVERY', deliveryLocation: home }, rider(30 * 1000), NOW);
    expect(loc).toMatchObject({ lat: 26.92, lng: 75.80 });
    // ~2.2 km straight line x 1.3 road factor ≈ 2.9 km; at 18 km/h ≈ 10 min.
    expect(loc.distanceKm).toBeCloseTo(2.9, 1);
    expect(loc.minutesAway).toBe(10);
  });

  it('is hidden before pickup and after delivery', () => {
    for (const status of ['ACCEPTED', 'PREPARING', 'READY_FOR_PICKUP', 'DELIVERED', 'CANCELLED']) {
      expect(riderLocationFor({ status, deliveryLocation: home }, rider(1000), NOW)).toBeNull();
    }
  });

  it('is hidden when the last position is older than 3 minutes or missing', () => {
    expect(riderLocationFor({ status: 'OUT_FOR_DELIVERY', deliveryLocation: home }, rider(4 * 60 * 1000), NOW)).toBeNull();
    expect(riderLocationFor({ status: 'OUT_FOR_DELIVERY', deliveryLocation: home }, {}, NOW)).toBeNull();
  });

  it('still shows the dot when the delivery point has no coordinates', () => {
    const loc = riderLocationFor({ status: 'OUT_FOR_DELIVERY' }, rider(1000), NOW);
    expect(loc).toMatchObject({ distanceKm: null, minutesAway: null });
  });
});
