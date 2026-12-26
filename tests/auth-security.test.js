const { registerSchema, loginSchema } = require("../src/validation/auth.schemas");
const authorize = require("../src/middleware/authorize");
const authorizeSelfOrRole = require("../src/middleware/authorize-self-or-role");
const { createOpaqueToken, hashToken } = require("../src/utils/crypto");

describe("Authentication input validation", () => {
  test("normalizes email addresses", () => {
    const result = loginSchema.safeParse({ email: "  USER@Example.COM ", password: "CorrectHorseBatteryStaple!9" });
    expect(result.success).toBe(true);
    expect(result.data.email).toBe("user@example.com");
  });

  test("rejects weak passwords", () => {
    const result = registerSchema.safeParse({
      email: "user@example.com", password: "password", firstName: "A", lastName: "B"
    });
    expect(result.success).toBe(false);
  });

  test("rejects client-supplied roles to prevent self-escalation", () => {
    const result = registerSchema.safeParse({
      email: "user@example.com", password: "CorrectHorseBatteryStaple!9",
      firstName: "A", lastName: "B", role: "ADMIN"
    });
    expect(result.success).toBe(false);
  });
});

describe("Opaque refresh and verification tokens", () => {
  test("generates high-entropy opaque tokens and stores only a digest", () => {
    const token = createOpaqueToken();
    expect(token).toHaveLength(64);
    expect(hashToken(token)).toHaveLength(64);
    expect(hashToken(token)).not.toBe(token);
    expect(hashToken(token)).toBe(hashToken(token));
  });
});

describe("Role authorization", () => {
  test("allows a user with an allowed role", () => {
    const next = jest.fn();
    authorize("ADMIN")({ auth: { roles: ["ADMIN"] } }, {}, next);
    expect(next).toHaveBeenCalledWith();
  });

  test("rejects a user without an allowed role", () => {
    const next = jest.fn();
    authorize("ADMIN")({ auth: { roles: ["CUSTOMER"] } }, {}, next);
    expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 403, code: "FORBIDDEN" }));
  });

  test("rejects unauthenticated requests", () => {
    const next = jest.fn();
    authorize("ADMIN")({}, {}, next);
    expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 401 }));
  });
});


describe("Resource ownership authorization", () => {
  test("allows access to the authenticated user's own resource", () => {
    const next = jest.fn();
    authorizeSelfOrRole()({ auth: { userId: "user-1", roles: ["CUSTOMER"] }, params: { userId: "user-1" } }, {}, next);
    expect(next).toHaveBeenCalledWith();
  });

  test("blocks access to another user's resource", () => {
    const next = jest.fn();
    authorizeSelfOrRole()({ auth: { userId: "user-1", roles: ["CUSTOMER"] }, params: { userId: "user-2" } }, {}, next);
    expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 403, code: "FORBIDDEN" }));
  });

  test("allows an explicitly privileged role to access another user's resource", () => {
    const next = jest.fn();
    authorizeSelfOrRole({ roles: ["ADMIN"] })({ auth: { userId: "admin-1", roles: ["ADMIN"] }, params: { userId: "user-2" } }, {}, next);
    expect(next).toHaveBeenCalledWith();
  });
});
