const request = require("supertest");
const app = require("../src/app");

describe("Health and base routes", () => {
  test("GET / returns API metadata", async () => {
    const response = await request(app).get("/");
    expect(response.status).toBe(200);
    expect(response.body.success).toBe(true);
    expect(response.body.data.version).toBe("1.0.0");
  });

  test("GET /api/v1/health/live returns liveness", async () => {
    const response = await request(app).get("/api/v1/health/live");
    expect(response.status).toBe(200);
    expect(response.body.data.status).toBe("alive");
    expect(response.headers["x-request-id"]).toBeDefined();
  });

  test("unknown route returns standardized 404", async () => {
    const response = await request(app).get("/does-not-exist");
    expect(response.status).toBe(404);
    expect(response.body.success).toBe(false);
    expect(response.body.code).toBe("ROUTE_NOT_FOUND");
    expect(response.body.requestId).toBeDefined();
  });
});
