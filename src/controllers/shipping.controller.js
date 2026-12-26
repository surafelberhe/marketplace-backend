const service = require('../services/shipping.service');
const wrap = (fn, status=200) => async (req,res,next) => { try { const data = await fn(req); res.status(status).json({ success:true, data }); } catch(e) { next(e); } };
module.exports = {
 listCarriers: wrap(() => service.listAvailableCarriers()),
 listAddresses: wrap(req => service.listAddresses(req.auth.userId)),
 createAddress: wrap(req => service.createAddress(req.auth.userId, req.validated.body), 201),
 updateAddress: wrap(req => service.updateAddress(req.auth.userId, req.validated.params.addressId, req.validated.body)),
 deleteAddress: wrap(req => service.deleteAddress(req.auth.userId, req.validated.params.addressId)),
 attachAddress: wrap(req => service.attachShippingAddress(req.auth.userId, req.validated.params.orderId, req.validated.body.addressId)),
 customerShipments: wrap(req => service.listCustomerShipments(req.auth.userId, req.validated.params.orderId)),
 bookCarrierShipment: wrap(req => service.bookCarrierShipment(req.auth.userId, req.validated.params.sellerOrderId, req.validated.body), 201),
 reconcileCarrierBooking: wrap(req => service.reconcileCarrierBooking(req.auth.userId, req.validated.params.shipmentId)),
 syncCarrierTracking: wrap(req => service.syncCarrierTracking(req.auth.userId, req.validated.params.shipmentId)),
 createShipment: wrap(req => service.createShipment(req.auth.userId, req.validated.params.sellerOrderId, req.validated.body), 201),
 updateShipment: wrap(req => service.updateShipmentStatus(req.auth.userId, req.validated.params.shipmentId, req.validated.body)),
 sellerShipments: wrap(req => service.listSellerShipments(req.auth.userId, req.validated.params.sellerOrderId))
};
