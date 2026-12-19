import eslint from "@eslint/js";
import ts from "typescript-eslint";
import hooks from "eslint-plugin-react-hooks";

export default [
  {
    ignores: [
      "**/dist/**",
      "**/.next/**",
      "**/next-env.d.ts",
      "**/node_modules/**",
      "**/.turbo/**",
      "test-results/**",
    ],
  },
  eslint.configs.recommended,
  ...ts.configs.recommended,
  {
    files: ["**/*.tsx", "apps/web/**/*.ts"],
    plugins: { "react-hooks": hooks },
    rules: { "react-hooks/rules-of-hooks": "error", "react-hooks/exhaustive-deps": "error" },
  },
];
