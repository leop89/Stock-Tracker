import js from "@eslint/js";
import globals from "globals";

export default [
  { ignores: ["data/", "feeds/", "node_modules/"] },
  js.configs.recommended,
  { files: ["**/js/**/*.js"], languageOptions: { globals: globals.browser } },
  { files: ["**/*.mjs"], languageOptions: { globals: { ...globals.node, ...globals.browser } } },
  {
    rules: {
      // Selectors take a version number just to know when to recompute.
      "no-unused-vars": ["error", { args: "none" }],
      complexity: ["error", 30],
      eqeqeq: "error",
      "prefer-const": "error"
    }
  }
];
