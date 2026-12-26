
module.exports = {
  testEnvironment: "node",
  testMatch: ["<rootDir>/tests/**/*.test.js"],
  testPathIgnorePatterns: [
    "/node_modules/",
    "<rootDir>/marketplace-backend-foundation-backup/"
  ],
  clearMocks: true,
  collectCoverageFrom: [
    "src/**/*.js",
    "!src/server.js",
    "!src/config/**"
  ],
  coverageDirectory: "coverage"
};
