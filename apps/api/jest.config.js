/** Unit tests: fast, no database. Files live next to the code as *.spec.ts. */
module.exports = {
  rootDir: "src",
  // Dev tools (scripts/dev) are tested too but are not part of the API build.
  roots: ["<rootDir>", "<rootDir>/../scripts"],
  testRegex: ".*\\.spec\\.ts$",
  moduleFileExtensions: ["js", "json", "ts"],
  transform: { "^.+\\.ts$": ["ts-jest", { tsconfig: "<rootDir>/../tsconfig.spec.json" }] },
  testEnvironment: "node",
  collectCoverageFrom: ["**/*.ts", "!**/*.spec.ts", "!main.ts"],
  coverageDirectory: "../coverage"
};
