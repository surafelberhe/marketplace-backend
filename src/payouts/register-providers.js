// Register concrete, vetted payout adapters in this module when a provider is selected.
// This module intentionally registers none by default: approving a payout must not imply
// that money was transferred. The worker leaves approved requests untouched until an
// adapter is explicitly registered by the deployment.
module.exports = {};
