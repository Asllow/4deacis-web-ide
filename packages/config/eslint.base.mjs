/**
 * Regras globais de ESLint e imposição de fronteiras arquiteturais (Architectural Boundaries)
 * para o monorepo 4diac Web IDE.
 *
 * - Impede que camadas internas da Clean Architecture (`domain/`, `application/`) importem `infrastructure/`.
 * - Impede que camadas inferiores do FSD (`shared/`, `entities/`) importem `features/` ou `app/`.
 * - Impede que `features/` importem arquivos internos de outras features sem passar pelo `index.ts` público.
 */
export const architecturalBoundaryRules = [
    {
        files: ["**/modules/*/domain/**/*.ts"],
        rules: {
            "no-restricted-imports": [
                "error",
                {
                    patterns: [
                        {
                            group: ["**/application/**", "**/infrastructure/**", "mongodb", "bonjour-service"],
                            message:
                                "Violação de Clean Architecture: A camada 'domain' deve ser pura e não pode depender de 'application', 'infrastructure' ou bibliotecas externas de I/O.",
                        },
                    ],
                },
            ],
        },
    },
    {
        files: ["**/modules/*/application/**/*.ts"],
        rules: {
            "no-restricted-imports": [
                "error",
                {
                    patterns: [
                        {
                            group: ["**/infrastructure/**"],
                            message:
                                "Violação de Clean Architecture: A camada 'application' (Use Cases) não pode importar implementações concretas da camada 'infrastructure'. Dependa apenas de interfaces do 'domain'.",
                        },
                    ],
                },
            ],
        },
    },
    {
        files: ["**/src/shared/**/*.ts", "**/src/shared/**/*.tsx"],
        rules: {
            "no-restricted-imports": [
                "error",
                {
                    patterns: [
                        {
                            group: ["@/entities/**", "@/features/**", "@/app/**"],
                            message:
                                "Violação de FSD: A camada 'shared' não pode importar de 'entities', 'features' ou 'app'.",
                        },
                    ],
                },
            ],
        },
    },
    {
        files: ["**/src/entities/**/*.ts", "**/src/entities/**/*.tsx"],
        rules: {
            "no-restricted-imports": [
                "error",
                {
                    patterns: [
                        {
                            group: ["@/features/**", "@/app/**"],
                            message:
                                "Violação de FSD: A camada 'entities' não pode importar de 'features' ou 'app'.",
                        },
                    ],
                },
            ],
        },
    },
    {
        files: ["**/src/features/**/*.ts", "**/src/features/**/*.tsx"],
        rules: {
            "no-restricted-imports": [
                "error",
                {
                    patterns: [
                        {
                            group: [
                                "@/features/*/ui/**",
                                "@/features/*/model/**",
                                "@/features/*/api/**",
                                "@/features/*/lib/**",
                            ],
                            message:
                                "Violação de Encapsulamento FSD: Importe outros módulos de 'features' exclusivamente através de sua API pública ('@/features/<dominio>').",
                        },
                    ],
                },
            ],
        },
    },
];

export default architecturalBoundaryRules;
