const service = require('../services/finance.service');
async function balance(req,res,next){try{res.json({success:true,data:await service.getSellerBalance(req.auth.userId)});}catch(e){next(e);}}
async function createPayout(req,res,next){try{const payout=await service.requestPayout(req.auth.userId,req.validated.body);res.status(201).json({success:true,message:'Payout request reserved for review',data:{payout}});}catch(e){next(e);}}
async function sellerPayouts(req,res,next){try{const {page,limit}=req.validated.query;res.json({success:true,data:await service.listSellerPayouts(req.auth.userId,page,limit)});}catch(e){next(e);}}
async function createCommissionRule(req,res,next){try{const rule=await service.createCommissionRule(req.auth.userId,req.validated.body);res.status(201).json({success:true,message:'Commission rule created',data:{rule}});}catch(e){next(e);}}
async function commissionRules(req,res,next){try{res.json({success:true,data:{rules:await service.listCommissionRules()}});}catch(e){next(e);}}
async function adminPayouts(req,res,next){try{res.json({success:true,data:await service.listAdminPayouts(req.validated.query)});}catch(e){next(e);}}
async function reviewPayout(req,res,next){try{const payout=await service.reviewPayout(req.auth.userId,req.validated.params.payoutId,req.validated.body);res.json({success:true,message:'Payout request reviewed',data:{payout}});}catch(e){next(e);}}
module.exports={balance,createPayout,sellerPayouts,createCommissionRule,commissionRules,adminPayouts,reviewPayout};
