// @ts-check
import js from "@eslint/js";
import globals from "globals";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: ["dist/**", "coverage/**", "node_modules/**", "*.js", "eslint.config.mjs"]
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["**/*.ts"],
    languageOptions: {
      globals: { ...globals.node }
    },
    rules: {
      // Existing code still has `any` at a few integration edges; new code
      // should not add more. Tracked as a warning until they are typed.
      "@typescript-eslint/no-explicit-any": "warn",
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
      eqeqeq: ["error", "always", { null: "ignore" }],
      "no-console": ["error", { allow: ["warn", "error"] }]
    }
  },
  {
    // Command-line scripts (seed, smoke checks) report progress on stdout.
    files: ["prisma/**/*.ts", "scripts/**/*.ts", "tests/**/*.{ts,mjs,cjs}"],
    languageOptions: { globals: { ...globals.node } },
    rules: { "no-console": "off" }
  },
  {
    files: ["**/*.cjs"],
    languageOptions: { sourceType: "commonjs" },
    rules: { "@typescript-eslint/no-require-imports": "off" }
  },
  {
    files: ["**/*.spec.ts", "test/**/*.ts"],
    languageOptions: { globals: { ...globals.node, ...globals.jest } }
  }
);
