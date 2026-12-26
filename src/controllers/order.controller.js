const service = require("../services/order.service");

async function getCart(req,res,next){try{res.json({success:true,data:{cart:await service.getCart(req.auth.userId)}})}catch(e){next(e)}}
async function addItem(req,res,next){try{res.status(201).json({success:true,message:"Item added to cart",data:{cart:await service.addCartItem(req.auth.userId,req.validated.params.productId,req.validated.body.quantity)}})}catch(e){next(e)}}
async function updateItem(req,res,next){try{res.json({success:true,message:"Cart item updated",data:{cart:await service.updateCartItem(req.auth.userId,req.validated.params.productId,req.validated.body.quantity)}})}catch(e){next(e)}}
async function removeItem(req,res,next){try{res.json({success:true,message:"Cart item removed",data:{cart:await service.removeCartItem(req.auth.userId,req.validated.params.productId)}})}catch(e){next(e)}}
async function checkout(req,res,next){try{res.status(201).json({success:true,message:"Order created; payment is pending",data:{order:await service.checkout(req.auth.userId)}})}catch(e){next(e)}}
async function listOrders(req,res,next){try{res.json({success:true,data:await service.listCustomerOrders(req.auth.userId,req.validated.query.page,req.validated.query.limit)})}catch(e){next(e)}}
async function getOrder(req,res,next){try{res.json({success:true,data:{order:await service.getCustomerOrder(req.auth.userId,req.validated.params.orderId)}})}catch(e){next(e)}}
async function cancelOrder(req,res,next){try{res.json({success:true,message:"Order cancelled and inventory reservations released",data:{order:await service.cancelCustomerOrder(req.auth.userId,req.validated.params.orderId)}})}catch(e){next(e)}}
async function listSellerOrders(req,res,next){try{res.json({success:true,data:await service.listSellerOrders(req.auth.userId,req.validated.query.page,req.validated.query.limit)})}catch(e){next(e)}}
module.exports={getCart,addItem,updateItem,removeItem,checkout,listOrders,getOrder,cancelOrder,listSellerOrders};
