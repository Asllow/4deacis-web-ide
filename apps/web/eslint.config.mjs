import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import architecturalBoundaryRules from "../../packages/config/eslint.base.mjs";

const eslintConfig = defineConfig([
    ...nextVitals,
    ...nextTs,
    ...architecturalBoundaryRules,
    globalIgnores([".next/**", "out/**", "build/**", "next-env.d.ts"]),
]);

export default eslintConfig;
