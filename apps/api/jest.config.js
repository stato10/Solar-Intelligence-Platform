/** Unit tests: fast, no database. Files live next to the code as *.spec.ts. */
module.exports = {
  rootDir: "src",
  testRegex: ".*\\.spec\\.ts$",
  moduleFileExtensions: ["js", "json", "ts"],
  transform: { "^.+\\.ts$": ["ts-jest", { tsconfig: "<rootDir>/../tsconfig.spec.json" }] },
  testEnvironment: "node",
  collectCoverageFrom: ["**/*.ts", "!**/*.spec.ts", "!main.ts"],
  coverageDirectory: "../coverage"
};
