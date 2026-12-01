/**
 * Configuração global do Prettier para o monorepo 4diac Web IDE.
 * Garante consistência de formatação em apps e pacotes.
 *
 * @type {import("prettier").Config}
 */
const prettierConfig = {
    semi: true,
    singleQuote: false,
    tabWidth: 4,
    trailingComma: "es5",
    printWidth: 100,
    endOfLine: "lf",
};

export default prettierConfig;
