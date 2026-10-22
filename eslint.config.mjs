import { defineConfig, globalIgnores } from "eslint/config";
import js from "@eslint/js";
import tseslint from "typescript-eslint";
import reactHooks from "eslint-plugin-react-hooks";
import next from "@next/eslint-plugin-next";
import globals from "globals";

// Use ESLint 10-compatible plugins directly: the bundled Next config still
// includes React/import/accessibility plugins whose peer range stops at ESLint 9.
// React Compiler is not enabled in this application. Gate runtime hook rules
// (including stale dependencies) without imposing a compiler migration on checkout.
export default defineConfig([
  globalIgnores([".next/**", "out/**", "build/**", "coverage/**", "next-env.d.ts"]),
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
    rules: {
      "@typescript-eslint/no-unused-vars": ["error", {
        argsIgnorePattern: "^_", varsIgnorePattern: "^_",
        destructuredArrayIgnorePattern: "^_", caughtErrors: "none",
      }],
    },
  },
  {
    files: ["src/**/*.{ts,tsx}"],
    plugins: { "react-hooks": reactHooks, "@next/next": next },
    rules: {
      ...next.configs.recommended.rules,
      ...next.configs["core-web-vitals"].rules,
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "error",
    },
  },
  {
    files: ["public/*-sw.js"],
    languageOptions: { globals: { ...globals.serviceworker, firebase: "readonly" } },
  },
  {
    files: ["**/__tests__/**"],
    // Some SDK doubles intentionally model only the methods used by a test.
    rules: { "@typescript-eslint/no-explicit-any": "off" },
  },
]);
