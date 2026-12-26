const authService = require("../services/auth.service");
const authConfig = require("../config/auth");

function setRefreshCookie(res, token) {
  res.cookie(authConfig.refreshCookieName, token, authConfig.refreshCookieOptions);
}
function clearRefreshCookie(res) {
  res.clearCookie(authConfig.refreshCookieName, {
    httpOnly: true,
    secure: authConfig.refreshCookieOptions.secure,
    sameSite: authConfig.refreshCookieOptions.sameSite,
    path: authConfig.refreshCookieOptions.path
  });
}

async function register(req, res, next) {
  try {
    const result = await authService.register(req.validated.body);
    res.status(201).json({ success: true, message: "Account created. Verify your email to sign in.", data: result });
  } catch (error) { next(error); }
}
async function verifyEmail(req, res, next) {
  try {
    const user = await authService.verifyEmail(req.validated.body.token);
    res.status(200).json({ success: true, message: "Email verified successfully", data: { user } });
  } catch (error) { next(error); }
}
async function login(req, res, next) {
  try {
    const result = await authService.login(req.validated.body);
    setRefreshCookie(res, result.refreshToken);
    res.status(200).json({ success: true, message: "Signed in successfully", data: { user: result.user, accessToken: result.accessToken } });
  } catch (error) { next(error); }
}
async function refresh(req, res, next) {
  try {
    const result = await authService.refresh(req.cookies?.[authConfig.refreshCookieName]);
    setRefreshCookie(res, result.refreshToken);
    res.status(200).json({ success: true, data: { user: result.user, accessToken: result.accessToken } });
  } catch (error) {
    clearRefreshCookie(res);
    next(error);
  }
}
async function logout(req, res, next) {
  try {
    await authService.logout(req.cookies?.[authConfig.refreshCookieName]);
    clearRefreshCookie(res);
    res.status(200).json({ success: true, message: "Signed out successfully" });
  } catch (error) { next(error); }
}
async function logoutAll(req, res, next) {
  try {
    await authService.logoutAll(req.auth.userId);
    clearRefreshCookie(res);
    res.status(200).json({ success: true, message: "All sessions revoked" });
  } catch (error) { next(error); }
}
async function me(req, res, next) {
  try {
    const user = await authService.getCurrentUser(req.auth.userId);
    res.status(200).json({ success: true, data: { user } });
  } catch (error) { next(error); }
}
async function requestPasswordReset(req, res, next) {
  try {
    const developmentToken = await authService.requestPasswordReset(req.validated.body.email);
    res.status(200).json({
      success: true,
      message: "If an eligible account exists, password reset instructions will be sent.",
      ...(developmentToken ? { developmentResetToken: developmentToken } : {})
    });
  } catch (error) { next(error); }
}
async function resetPassword(req, res, next) {
  try {
    await authService.resetPassword(req.validated.body.token, req.validated.body.password);
    res.status(200).json({ success: true, message: "Password updated. Sign in again." });
  } catch (error) { next(error); }
}

module.exports = { register, verifyEmail, login, refresh, logout, logoutAll, me, requestPasswordReset, resetPassword };
