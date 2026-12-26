const s = require('../src/validation/shipping.schemas');
describe('shipping validation', () => {
 test('rejects unknown address fields', () => { expect(s.address.safeParse({ label:'Home', recipientName:'A User', phone:'+251911000000', addressLine1:'Main Road', city:'Addis', country:'Ethiopia', isAdmin:true }).success).toBe(false); });
 test('requires a valid address id when attaching', () => { expect(s.attachAddress.safeParse({ addressId:'not-a-uuid' }).success).toBe(false); });
 test('rejects unsupported shipment transitions', () => { expect(s.shipmentStatus.safeParse({ status:'PAID' }).success).toBe(false); });
 test('requires tracking number and carrier', () => { expect(s.createShipment.safeParse({ carrier:'', trackingNumber:'x' }).success).toBe(false); });
});
