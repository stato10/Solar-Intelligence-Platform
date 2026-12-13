/**
 * End-to-end tests: boot the real AppModule against a real Postgres
 * (DATABASE_URL, migrated with `prisma migrate deploy`).
 */
module.exports = {
  rootDir: "test",
  testRegex: ".*\\.e2e-spec\\.ts$",
  moduleFileExtensions: ["js", "json", "ts"],
  transform: {
    "^.+\\.ts$": ["ts-jest", { tsconfig: "<rootDir>/../tsconfig.spec.json" }],
    // @nestjs/schedule ships ESM only. Node loads it natively at runtime,
    // but Jest's module runtime needs it compiled to CommonJS.
    "^.+\\.js$": ["ts-jest", { tsconfig: { allowJs: true, module: "commonjs", target: "ES2022" } }]
  },
  transformIgnorePatterns: ["/node_modules/(?!@nestjs/schedule/)"],
  setupFiles: ["<rootDir>/setup-env.ts"],
  testEnvironment: "node",
  testTimeout: 30000
};
