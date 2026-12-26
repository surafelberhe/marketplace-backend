const { randomUUID } = require("node:crypto");

function requestId(req, res, next) {
  const supplied = req.get("x-request-id");
  const id = supplied && /^[a-zA-Z0-9._-]{1,100}$/.test(supplied)
    ? supplied
    : randomUUID();

  req.id = id;
  res.setHeader("x-request-id", id);
  next();
}

module.exports = requestId;
