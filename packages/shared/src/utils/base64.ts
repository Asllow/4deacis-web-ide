/**
 * @module @4diac/shared/utils/base64
 * @description Utilitários puros e isomórficos para codificação e decodificação de strings UTF-8 em Base64.
 * Utilizados na serialização segura de algoritmos Lua embarcados nos Function Blocks do tipo `Sandbox`.
 */

/**
 * Codifica uma string UTF-8 arbitrária para sua representação em Base64.
 * Compatível com ambientes navegador (DOM) e Node.js moderno.
 *
 * @param str - Texto de entrada codificado em UTF-8 (ex.: código-fonte Lua com acentuação).
 * @returns String codificada em formato Base64 padrão (RFC 4648).
 */
export function encodeUtf8Base64(str: string): string {
    const bytes = new TextEncoder().encode(str);
    let binary = "";
    bytes.forEach((b) => {
        binary += String.fromCharCode(b);
    });
    return btoa(binary);
}

/**
 * Decodifica uma string em formato Base64 de volta para texto UTF-8.
 *
 * @param b64 - String em formato Base64 previamente codificada.
 * @returns Texto original restaurado em UTF-8.
 * @throws {DOMException | Error} Caso a string Base64 fornecida seja malformada.
 */
export function decodeUtf8Base64(b64: string): string {
    const binary = atob(b64);
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
    return new TextDecoder().decode(bytes);
}
